// npm run perf:live -- --out <file> [--steps reload,screens,modal,bridge,lookups,project,qa,cleanup,leak] [--projects "A|B"] [--qa "A|B"] [--run-ids a,b]
// Times the Fidelis view inside a running Trados (npm run trados:debug) over the DevTools protocol: page load, screens,
// the project dialog, bridge calls, termbase and TM searches, project switches, QA runs, memory after repeated navigation.
// Project files are only read. Step qa adds runs to the QA history; step cleanup removes exactly those runs by id.
// The report holds numbers and hashes only.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at < 0 ? fallback : args[at + 1];
};
const PORT = Number(process.env.MARTELL_DEVTOOLS_PORT ?? 9333);
const out = value('--out', 'perf-live.json');
const steps = new Set(value('--steps', 'reload,screens,modal,bridge,lookups,leak').split(','));
const rounds = Number(value('--rounds', 5));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && t.url.startsWith('https://martell.local/') && !t.url.includes('pane=sidebar'));
if (!page) throw new Error('The Fidelis view is not open.');
const sidebar = list.find((t) => t.type === 'page' && t.url.includes('pane=sidebar'));

function connect(url) {
  const ws = new WebSocket(url);
  let next = 0;
  const pending = new Map();
  ws.onmessage = (message) => {
    const msg = JSON.parse(message.data);
    const call = msg.id !== undefined && pending.get(msg.id);
    if (!call) return;
    pending.delete(msg.id);
    if (msg.error) call.reject(new Error(msg.error.message));
    else call.resolve(msg.result);
  };
  const opened = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Could not connect to the view.'));
  });
  return {
    opened,
    close: () => ws.close(),
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++next;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

const cdp = connect(page.webSocketDebuggerUrl);
await cdp.opened;
await cdp.send('Runtime.enable');
await cdp.send('Page.enable');
await cdp.send('Performance.enable', { timeDomain: 'timeTicks' });

async function evaluate(expression) {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

async function metrics() {
  const { metrics: list } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}

/** Script, layout and style work of the page while `work` runs, in ms. */
async function measured(work) {
  const before = await metrics();
  const started = performance.now();
  const value = await work();
  const wallMs = Math.round(performance.now() - started);
  const after = await metrics();
  const delta = (name) => Math.round((after[name] - before[name]) * 1000);
  return { wallMs, taskMs: delta('TaskDuration'), scriptMs: delta('ScriptDuration'), layoutMs: delta('LayoutDuration'), styleMs: delta('RecalcStyleDuration'), value };
}

async function heap() {
  await cdp.send('HeapProfiler.collectGarbage');
  const m = await metrics();
  return { heapMB: Math.round(m.JSHeapUsedSize / 104857.6) / 10, nodes: m.Nodes, listeners: m.JSEventListeners };
}

/** Waits until the page shows no loader and has painted twice, up to a limit. */
const settle = `(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  const until = performance.now() + 120000;
  await frame(); await frame();
  let quiet = 0;
  while (performance.now() < until && quiet < 3) {
    const busy = document.querySelector('.content > :not([hidden]) .loading-cat, .content > :not([hidden]) .spin, .topbar .loading-cat, .topbar .spin, .splash');
    quiet = busy ? 0 : quiet + 1;
    await new Promise((r) => setTimeout(r, busy ? 50 : 16));
    await frame();
  }
  return !document.querySelector('.content > :not([hidden]) .loading-cat, .content > :not([hidden]) .spin, .topbar .loading-cat, .topbar .spin, .splash');
})()`;

async function key(code, keyCode, modifiers = 0, text) {
  const base = { modifiers, windowsVirtualKeyCode: keyCode, key: text ?? code, code };
  await cdp.send('Input.dispatchKeyEvent', { ...base, type: modifiers & 2 || !text ? 'rawKeyDown' : 'keyDown', text: modifiers & 2 ? undefined : text });
  await cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
}
const ctrl = (digit) => key(`Digit${digit}`, 48 + digit, 2, String(digit));

const SCREENS = [['Dashboard', 1], ['Projects', 2], ['Translation', 3], ['Termbases', 4], ['QA Configuration', 5], ['QA Results', 6], ['Reports', 7], ['AI Settings', 8], ['Settings', 9]];

// Screens without a shortcut go through the sidebar pane's channel, as the Trados navigation pane does.
const navigateByChannel = (view) => evaluate(`(() => { const c = new BroadcastChannel('martell-sidebar'); c.postMessage({ type: 'navigate', view: ${JSON.stringify(view)} }); c.close(); })()`);

// A bridge call from the page, with the plug-in's own message format (read methods only).
const CALL = `window.__perfCall ??= (() => { let n = 0; return (method, params) => new Promise((resolve, reject) => {
  const id = 'perf-' + (++n);
  const on = (e) => { if (e.data?.id !== id) return; chrome.webview.removeEventListener('message', on); e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.result); };
  chrome.webview.addEventListener('message', on);
  chrome.webview.postMessage({ id, method, params: params ?? {} });
}); })();`;
const call = async (method, params) => {
  const expression = `(async () => { ${CALL} const t = performance.now(); const r = await window.__perfCall(${JSON.stringify(method)}, ${JSON.stringify(params ?? {})}); return { ms: Math.round(performance.now() - t), r }; })()`;
  return evaluate(expression);
};

const report = { at: new Date().toISOString(), title: page.title };
const log = (label, value) => console.log(label.padEnd(34), typeof value === 'object' ? JSON.stringify(value) : value);

if (steps.has('reload')) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    await cdp.send('Page.reload', { ignoreCache: false });
    await sleep(100);
    for (;;) {
      const ready = await evaluate(`document.readyState === 'complete' && !!document.querySelector('.app')`).catch(() => false);
      if (ready) break;
      await sleep(20);
    }
    const shellMs = Math.round(performance.now() - started);
    await evaluate(settle).catch(() => undefined);
    const timing = await evaluate(`(() => { const n = performance.getEntriesByType('navigation')[0]; const p = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)])); const js = performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).map((r) => [r.name.split('/').pop(), Math.round(r.duration), r.decodedBodySize]); return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), ...p, js }; })()`);
    runs.push({ shellMs, settledMs: Math.round(performance.now() - started), ...timing });
  }
  report.reload = runs;
  log('page reload (x3)', runs.map((r) => [r.shellMs, r.settledMs]));
  log('paint', runs[2]);
  report.afterReload = await heap();
  log('heap after reload', report.afterReload);
  if (sidebar) {
    const side = connect(sidebar.webSocketDebuggerUrl);
    await side.opened;
    await side.send('Performance.enable');
    await side.send('HeapProfiler.collectGarbage');
    const m = Object.fromEntries((await side.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    report.sidebar = { heapMB: Math.round(m.JSHeapUsedSize / 104857.6) / 10, nodes: m.Nodes, taskMs: Math.round(m.TaskDuration * 1000) };
    log('sidebar pane', report.sidebar);
    side.close();
  }
}

if (steps.has('screens')) {
  report.screens = {};
  for (let pass = 1; pass <= 2; pass++) {
    for (const [name, digit] of SCREENS) {
      const r = await measured(async () => {
        await ctrl(digit);
        return evaluate(settle);
      });
      (report.screens[name] ??= []).push({ wallMs: r.wallMs, taskMs: r.taskMs, scriptMs: r.scriptMs, layoutMs: r.layoutMs, styleMs: r.styleMs, settled: r.value });
      log(`screen ${name} #${pass}`, { wall: r.wallMs, task: r.taskMs, script: r.scriptMs, layout: r.layoutMs, style: r.styleMs });
    }
    for (const view of ['history', 'analytics']) {
      const r = await measured(async () => {
        await navigateByChannel(view);
        return evaluate(settle);
      });
      (report.screens[view] ??= []).push({ wallMs: r.wallMs, taskMs: r.taskMs, scriptMs: r.scriptMs, layoutMs: r.layoutMs, styleMs: r.styleMs, settled: r.value });
      log(`screen ${view} #${pass}`, { wall: r.wallMs, task: r.taskMs, script: r.scriptMs, layout: r.layoutMs, style: r.styleMs });
    }
  }
  report.afterScreens = await heap();
  log('heap after screens', report.afterScreens);
}

if (steps.has('modal')) {
  report.modal = [];
  for (let i = 0; i < 3; i++) {
    const open = await measured(async () => {
      await key('KeyO', 79, 2, 'o');
      return evaluate(`(async () => { for (;;) { if (document.querySelector('.modal .project-option, .modal .empty-inline')) break; await new Promise((r) => requestAnimationFrame(r)); } await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return document.querySelectorAll('.modal .project-option').length; })()`);
    });
    const close = await measured(async () => {
      await key('Escape', 27);
      return evaluate(settle);
    });
    report.modal.push({ options: open.value, openWall: open.wallMs, openTask: open.taskMs, closeWall: close.wallMs, closeTask: close.taskMs });
    await sleep(100);
  }
  log('project dialog', report.modal);
}

if (steps.has('bridge')) {
  const list = await call('listProjects');
  const projects = list.r.projects.filter((p) => p.id);
  const current = projects.find((p) => p.id === list.r.currentProjectId) ?? projects[0];
  report.bridge = { projects: projects.length, listProjectsMs: list.ms, listProjectsKB: Math.round(JSON.stringify(list.r).length / 1024) };
  const times = async (method, params, n = 3) => {
    const all = [];
    let last;
    for (let i = 0; i < n; i++) {
      last = await call(method, params);
      all.push(last.ms);
    }
    return { ms: all, last: last.r };
  };
  const host = await times('getHostInfo');
  report.bridge.getHostInfo = host.ms;
  const project = await times('getProject', { projectId: current.id });
  report.bridge.getProject = project.ms;
  report.bridge.projectFiles = project.last.files.length;
  const roots = await times('getRoots', { projectId: current.id });
  report.bridge.getRoots = roots.ms;
  const folder = await times('listFolder', { root: 'reference', projectId: current.id });
  report.bridge.listFolder = folder.ms;
  report.bridge.folderEntries = folder.last.length;
  const biggest = [...folder.last].filter((e) => e.name.endsWith('.sdlxliff')).sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
  if (biggest) {
    report.bridge.biggestFileKB = Math.round(biggest.sizeBytes / 1024);
    report.bridge.readFile = (await times('readFile', { path: biggest.path, projectId: current.id })).ms;
    report.bridge.fingerprint = (await times('fingerprint', { paths: [biggest.path], projectId: current.id })).ms;
  }
  log('bridge', report.bridge);
}

if (steps.has('lookups')) {
  // The source texts of the open project's files, as the QA run searches them; only counts leave the page.
  const list = await call('listProjects');
  const projectName = value('--lookup-project');
  const current = (projectName && list.r.projects.find((p) => p.name === projectName)) || list.r.projects.find((p) => p.id === list.r.currentProjectId) || list.r.projects.find((p) => p.id);
  const detail = await call('getProject', { projectId: current.id });
  const language = detail.r.targetLanguages[0];
  const files = detail.r.files.filter((f) => !language || f.language === language || f.targetLanguage === language);
  const expression = `(async () => {
    ${CALL}
    const texts = new Set();
    for (const file of ${JSON.stringify(files.map((f) => f.id))}) {
      const r = await window.__perfCall('getFileSegments', { projectId: ${JSON.stringify(current.id)}, fileId: file }).catch(() => null);
      for (const s of r?.segments ?? []) {
        const t = (s.source ?? []).filter((x) => x.t === 'text').map((x) => x.v).join('').trim();
        if (t) texts.add(t);
      }
      if (texts.size >= 800) break;
    }
    window.__perfTexts = [...texts];
    return window.__perfTexts.length;
  })()`;
  const count = await evaluate(expression);
  report.lookups = { project: 'open', language: Boolean(language), texts: count };
  log('lookup texts', count);
  // Each measured search gets texts of its own: the server and the plug-in remember what they were just asked.
  let window_ = 0;
  const search = (method, take, batch, parallel, extra = {}) =>
    evaluate(`(async () => {
      ${CALL}
      const start = ${take ? window_++ : 0} * ${take};
      const all = window.__perfTexts.slice(start, start + ${take});
      const batches = [];
      for (let i = 0; i < all.length; i += ${batch}) batches.push(all.slice(i, i + ${batch}));
      if (batches.length === 0) batches.push([]);
      let next = 0; let hits = 0;
      const worker = async () => { while (next < batches.length) { const b = batches[next++];
        const r = await window.__perfCall(${JSON.stringify(method)}, { projectId: ${JSON.stringify(current.id)}, sourceLanguage: ${JSON.stringify(detail.r.sourceLanguage)}, targetLanguage: ${JSON.stringify(language)}, texts: b, ...${JSON.stringify(extra)} });
        hits += (r.hits ?? r.matches ?? []).reduce((n, h) => n + h.length, 0); } };
      const t = performance.now();
      await Promise.all(Array.from({ length: ${parallel} }, worker));
      return { ms: Math.round(performance.now() - t), hits };
    })()`);
  report.lookups.termPrepareMs = [];
  report.lookups.tmPrepareMs = [];
  for (let i = 0; i < 4; i++) {
    report.lookups.termPrepareMs.push((await search('searchTerms', 0, 1, 1)).ms);
    report.lookups.tmPrepareMs.push((await search('searchTm', 0, 1, 1, { minScore: 70, maxResults: 5 })).ms);
  }
  log('prepare only (no text)', { term: report.lookups.termPrepareMs, tm: report.lookups.tmPrepareMs });
  const take = Math.min(Math.floor(count / 8), Number(value('--take', 120)));
  report.lookups.take = take;
  for (const parallel of [1, 3, 6]) {
    const r = await search('searchTerms', take, 20, parallel);
    report.lookups[`term x${parallel}`] = r;
    log(`termbase ${take} texts x${parallel}`, r);
  }
  for (const parallel of [1, 3]) {
    const r = await search('searchTm', take, 20, parallel, { minScore: 70, maxResults: 5 });
    report.lookups[`tm x${parallel}`] = r;
    log(`TM ${take} texts x${parallel}`, r);
  }
  const big = await search('searchTm', take, take, 1, { minScore: 70, maxResults: 5 });
  report.lookups.tmOneBatch = big;
  log(`TM ${take} texts in one request`, big);
  const bothStart = window_++ * take;
  const both = await evaluate(`(async () => {
    ${CALL}
    const all = window.__perfTexts.slice(${bothStart}, ${bothStart + take});
    const batches = []; for (let i = 0; i < all.length; i += 20) batches.push(all.slice(i, i + 20));
    const base = { projectId: ${JSON.stringify(current.id)}, sourceLanguage: ${JSON.stringify(detail.r.sourceLanguage)}, targetLanguage: ${JSON.stringify(language)} };
    const t = performance.now();
    let nextTerm = 0;
    const term = async () => { while (nextTerm < batches.length) await window.__perfCall('searchTerms', { ...base, texts: batches[nextTerm++] }); };
    const tm = async () => { for (const b of batches) await window.__perfCall('searchTm', { ...base, texts: b, minScore: 70, maxResults: 5 }); };
    await Promise.all([term(), term(), term(), tm()]);
    return Math.round(performance.now() - t);
  })()`);
  report.lookups.bothAtOnceMs = both;
  log('termbase x3 + TM at once', both);
}

// Opens a project through the Select project dialog, as a user does.
async function openProject(name) {
  if (await evaluate(`!!document.querySelector('.modal')`)) {
    await key('Escape', 27);
    await sleep(200);
  }
  await key('KeyO', 79, 2, 'o');
  await evaluate(`(async () => { while (!document.querySelector('.modal .project-picker-search input')) await new Promise((r) => requestAnimationFrame(r)); await new Promise((r) => setTimeout(r, 100)); document.querySelector('.modal .project-picker-search input').focus(); })()`);
  await cdp.send('Input.insertText', { text: name });
  await evaluate(`new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100)))`);
  const options = await evaluate(`document.querySelectorAll('.modal .project-option').length`);
  if (options === 0) throw new Error(`Project not listed: ${name}`);
  const started = performance.now();
  const before = await metrics();
  await key('Enter', 13, 0, '\r');
  const closed = await evaluate(`(async () => { const name = ${JSON.stringify(name)}; const until = performance.now() + 240000; while (performance.now() < until && !(document.title.includes(name) && !document.querySelector('.modal'))) await new Promise((r) => setTimeout(r, 25)); return !document.querySelector('.modal'); })()`);
  if (!closed) throw new Error(`The dialog stayed open for ${name}`);
  const shownMs = Math.round(performance.now() - started);
  await evaluate(settle);
  const after = await metrics();
  return { shownMs, settledMs: Math.round(performance.now() - started), taskMs: Math.round((after.TaskDuration - before.TaskDuration) * 1000) };
}

/** CPU seconds and memory of Trados and of Fidelis's WebView2 processes. */
function osSample() {
  const script = `$t = Get-Process SDLTradosStudio -ErrorAction SilentlyContinue | Select -First 1; $w = Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'" | ? { $_.CommandLine -match 'Martell.TradosPlugin' }; $wp = $w | % { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }; @{ tradosCpu = [math]::Round($t.CPU, 1); tradosMB = [math]::Round($t.WorkingSet64 / 1MB); webviewCpu = [math]::Round(($wp | Measure CPU -Sum).Sum, 1); webviewMB = [math]::Round(($wp | Measure WorkingSet64 -Sum).Sum / 1MB); webviewProcesses = @($wp).Count } | ConvertTo-Json -Compress`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
  try {
    return JSON.parse(result.stdout);
  } catch {
    return { error: result.stderr?.slice(0, 200) };
  }
}

if (steps.has('project')) {
  report.project = {};
  for (const name of value('--projects', '').split('|').filter(Boolean)) {
    const runs = [];
    for (let i = 0; i < Number(value('--open-times', 2)); i++) {
      runs.push(await openProject(name));
      await sleep(300);
    }
    report.project[name] = runs;
    log(`open ${name}`, runs);
  }
  report.afterProjects = await heap();
  log('heap after projects', report.afterProjects);
  report.os = osSample();
  log('processes', report.os);
}

if (steps.has('qa')) {
  report.qa = [];
  for (const name of value('--qa', '').split('|').filter(Boolean)) {
    await openProject(name);
    await sleep(500);
    await evaluate(`(() => { window.__long = { n: 0, ms: 0, max: 0 }; window.__longObserver?.disconnect(); window.__longObserver = new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__long.n++; window.__long.ms += e.duration; window.__long.max = Math.max(window.__long.max, e.duration); } }); window.__longObserver.observe({ entryTypes: ['longtask'] }); })()`);
    const before = await metrics();
    const osBefore = osSample();
    const runsBefore = await evaluate(`JSON.parse(localStorage.getItem('martell.local.v1.runs') || '[]').map((r) => r.id)`);
    const started = performance.now();
    await key('F5', 116);
    // Done: a new run is stored (the results are saved when it finishes).
    const newId = await evaluate(`(async () => { const known = new Set(${JSON.stringify(runsBefore)}); const until = performance.now() + 900000; for (;;) { const fresh = JSON.parse(localStorage.getItem('martell.local.v1.runs') || '[]').find((r) => !known.has(r.id)); if (fresh) return fresh.id; if (performance.now() > until) return null; await new Promise((r) => setTimeout(r, 100)); } })()`);
    const wallMs = Math.round(performance.now() - started);
    await evaluate(settle);
    const after = await metrics();
    const osAfter = osSample();
    // The findings as stored, without what differs from run to run: the same input must give the same list.
    const result = await evaluate(`(async () => {
      const run = JSON.parse(localStorage.getItem('martell.local.v1.runs') || '[]').find((r) => r.id === ${JSON.stringify(newId)});
      const db = await new Promise((res) => { const q = indexedDB.open('martell-local', 1); q.onsuccess = () => res(q.result); });
      const issues = (await new Promise((res) => { const q = db.transaction('issues').objectStore('issues').get(${JSON.stringify(newId)}); q.onsuccess = () => res(q.result); })) ?? [];
      db.close();
      const lines = issues.map(({ id, runId, createdAt, statusChangedAt, ...rest }) => JSON.stringify(rest));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines.join('\\n')));
      return { segments: run?.summary?.segmentsChecked, files: run?.summary?.filesChecked, issues: issues.length, durationMs: run?.durationMs, hash: [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join(''), long: window.__long };
    })()`);
    const row = { name, runId: newId, wallMs, taskMs: Math.round((after.TaskDuration - before.TaskDuration) * 1000), scriptMs: Math.round((after.ScriptDuration - before.ScriptDuration) * 1000), layoutMs: Math.round((after.LayoutDuration - before.LayoutDuration) * 1000), ...result, tradosCpuS: Math.round((osAfter.tradosCpu - osBefore.tradosCpu) * 10) / 10, webviewCpuS: Math.round((osAfter.webviewCpu - osBefore.webviewCpu) * 10) / 10, tradosMB: osAfter.tradosMB, webviewMB: osAfter.webviewMB, heap: await heap() };
    report.qa.push(row);
    log(`QA ${name}`, row);
  }
}

// Removes the runs a measurement added (only those ids), so the QA history is as it was.
if (steps.has('cleanup')) {
  const ids = value('--run-ids', '').split(',').filter(Boolean);
  const done = await evaluate(`(async () => {
    const ids = new Set(${JSON.stringify(ids)});
    const key = 'martell.local.v1.runs';
    const runs = JSON.parse(localStorage.getItem(key) || '[]');
    const kept = runs.filter((r) => !ids.has(r.id));
    localStorage.setItem(key, JSON.stringify(kept));
    const db = await new Promise((res) => { const q = indexedDB.open('martell-local', 1); q.onsuccess = () => res(q.result); });
    for (const id of ids) await new Promise((res) => { const t = db.transaction('issues', 'readwrite'); t.objectStore('issues').delete(id); t.oncomplete = res; });
    db.close();
    const sessionKey = 'martell.local.v1.session';
    const session = JSON.parse(localStorage.getItem(sessionKey) || '{}');
    for (const [project, run] of Object.entries(session.lastRunByProject ?? {})) if (ids.has(run)) delete session.lastRunByProject[project];
    localStorage.setItem(sessionKey, JSON.stringify(session));
    // Opening the project keeps a risk and a readiness assessment for its latest run: those of the test runs go with them.
    const riskKey = 'martell.local.v1.riskAssessments';
    const risk = JSON.parse(localStorage.getItem(riskKey) || '[]');
    const riskKept = risk.filter((r) => !ids.has(r.latestRunId));
    localStorage.setItem(riskKey, JSON.stringify(riskKept));
    const readyKey = 'martell.local.v1.readinessAssessments';
    const ready = JSON.parse(localStorage.getItem(readyKey) || '[]');
    const readyKept = ready.filter((r) => ![...ids].some((id) => String(r.evidence).includes(id)));
    localStorage.setItem(readyKey, JSON.stringify(readyKept));
    return { runs: [runs.length, kept.length], risk: [risk.length, riskKept.length], readiness: [ready.length, readyKept.length] };
  })()`);
  log('removed test runs', done);
  await cdp.send('Page.reload');
}

if (steps.has('leak')) {
  const samples = [await heap()];
  const started = performance.now();
  for (let round = 0; round < rounds; round++) {
    for (const [, digit] of SCREENS) {
      await ctrl(digit);
      await evaluate(settle);
    }
    await navigateByChannel('history');
    await evaluate(settle);
    await navigateByChannel('analytics');
    await evaluate(settle);
    samples.push(await heap());
  }
  await ctrl(1);
  report.leak = { rounds, seconds: Math.round((performance.now() - started) / 1000), samples };
  log('navigation rounds', samples.map((s) => `${s.heapMB}MB/${s.nodes}n/${s.listeners}l`).join(' '));
}

writeFileSync(out, JSON.stringify(report, null, 1));
cdp.close();
console.log('report:', out);
