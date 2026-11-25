// npm run guide:capture [-- name …]: the screenshots and GIF demos of the user guide (user-guide/media/).
//
// Captured from the real Fidelis UI in the browser preview, in demo mode (fictional projects: nothing is read
// from Trados or from disk, so no client data can appear). Start `npm run dev` first.
// Needs Microsoft Edge (as npm run docs:pdf) and, for GIFs, Python 3 with Pillow (`py -m pip install pillow`).
//
// PNG screenshots are taken at 2x pixel density for sharp text; the guide shows them at half their pixel size.
// GIF frames are 1x. The shots themselves are in shots.mjs; name some to capture only those.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOTS } from './shots.mjs';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const mediaDir = path.join(toolsDir, '..', 'media');
const APP = process.env.GUIDE_APP_URL ?? 'http://127.0.0.1:5173/';
const EDGE = process.env.GUIDE_EDGE ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const DEFAULT_VIEWPORT = { width: 1280, height: 800 };
let VIEWPORT = DEFAULT_VIEWPORT;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const wanted = process.argv.slice(2);
const shots = wanted.length ? SHOTS.filter((shot) => wanted.includes(shot.name)) : SHOTS;
if (wanted.length && shots.length !== wanted.length) {
  console.error(`Unknown shot: ${wanted.filter((name) => !SHOTS.some((shot) => shot.name === name)).join(', ')}`);
  process.exit(1);
}
try {
  await fetch(APP);
} catch {
  console.error(`The browser preview is not running at ${APP}: start it with npm run dev.`);
  process.exit(1);
}

// ---------- Edge over the DevTools protocol ----------

const profile = mkdtempSync(path.join(os.tmpdir(), 'fidelis-guide-edge-'));
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--lang=en-US', 'about:blank'], { stdio: 'ignore' });
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  target = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).then((list) => list.find((t) => t.type === 'page')).catch(() => undefined);
}
if (!target) throw new Error('Edge did not start (set GUIDE_EDGE to msedge.exe).');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let nextId = 0;
const pending = new Map();
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  const call = pending.get(message.id);
  if (!call) return;
  pending.delete(message.id);
  if (message.error) call.reject(new Error(`${call.method}: ${message.error.message}`));
  else call.resolve(message.result);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  pending.set(id, { resolve, reject, method });
  socket.send(JSON.stringify({ id, method, params }));
});

// In-page helpers: find an element by its visible text (or a selector), draw annotations.
const PAGE_HELPERS = `
window.__kb = {
  norm: (s) => (s || '').replace(/\\s+/g, ' ').trim(),
  find(q) {
    if (typeof q === 'string') q = { text: q };
    const root = q.within ? this.find(q.within) : document;
    if (!root) return null;
    const selector = q.selector || 'button, a, [role=tab], [role=radio], [role=option], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=switch], [role=checkbox], label, summary, input, h1, h2, h3, h4';
    const els = [...root.querySelectorAll(selector)].filter((e) => e.checkVisibility() && !e.closest('#__kb_ann'));
    if (!q.text) return els[q.nth || 0] || null;
    const name = (e) => [this.norm(e.textContent), e.getAttribute('aria-label') || '', e.title || '', e.placeholder || ''];
    const exact = els.filter((e) => name(e).includes(q.text));
    const starts = exact.length ? exact : els.filter((e) => name(e).some((n) => n.startsWith(q.text)));
    const list = starts.length ? starts : els.filter((e) => this.norm(e.textContent).includes(q.text));
    return list[q.nth || 0] || null;
  },
  /** Scrolls only the element's nearest scrolling container, so the rest of the window stays where it is. */
  reveal(el, top = false) {
    let box = el.parentElement;
    while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
    if (!box) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (top) box.scrollTop += r.top - b.top - 8;
    else if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  },
  scrollTo(q) {
    const el = this.find(q);
    if (!el) throw new Error('Not found: ' + JSON.stringify(q));
    this.reveal(el, true);
  },
  rect(q) {
    const el = this.find(q);
    if (!el) return null;
    this.reveal(el);
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  },
  clear() { document.getElementById('__kb_ann')?.remove(); },
  annotate(items) {
    this.clear();
    const layer = document.createElement('div');
    layer.id = '__kb_ann';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    for (const item of items) {
      const el = this.find(item.target);
      if (!el) throw new Error('Annotation target not found: ' + JSON.stringify(item.target));
      const r = el.getBoundingClientRect();
      const pad = item.pad ?? 4;
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;border:3px solid #ff9f1a;border-radius:8px;box-shadow:0 0 0 4px rgba(255,159,26,.22)';
      Object.assign(box.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
      layer.append(box);
      if (item.n) {
        const badge = document.createElement('div');
        badge.textContent = item.n;
        badge.style.cssText = 'position:fixed;width:26px;height:26px;border-radius:50%;background:#ff9f1a;color:#131518;font:700 14px/26px Segoe UI,system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.45)';
        const left = item.side === 'right' ? r.right + pad - 13 : r.left - pad - 13;
        badge.style.left = Math.min(Math.max(left, 2), innerWidth - 28) + 'px';
        badge.style.top = Math.min(Math.max(r.top - pad - 13, 2), innerHeight - 28) + 'px';
        layer.append(badge);
      }
    }
    document.body.append(layer);
  },
  pointer(x, y) {
    this.clear();
    const layer = document.createElement('div');
    layer.id = '__kb_ann';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid #ff9f1a;background:rgba(255,159,26,.25);box-shadow:0 0 0 6px rgba(255,159,26,.15)';
    Object.assign(ring.style, { left: x + 'px', top: y + 'px' });
    layer.append(ring);
    document.body.append(layer);
  },
};`;

const KEYS = {
  Enter: 13, Escape: 27, F5: 116, ArrowDown: 40, ArrowUp: 38, Tab: 9, Space: 32, Backspace: 8,
};

/** The page API used by shots.mjs. */
const page = {
  async eval(fn, ...args) {
    const result = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  },
  wait: sleep,
  /** Window size for this shot (1280 × 800 unless a shot needs another). */
  async viewport(width, height) {
    VIEWPORT = { width, height };
    await send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
    await sleep(600);
  },
  async waitFor(q, timeout = 10000) {
    for (let waited = 0; waited < timeout; waited += 150) {
      // A page still loading cannot be evaluated yet: try again.
      if (await page.eval((query) => !!window.__kb?.find(query), q).catch(() => false)) return;
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${JSON.stringify(q)}`);
  },
  /** A fresh app: demo data, nothing kept from the previous shot (settings, runs, review statuses). */
  async reset() {
    await send('Storage.clearDataForOrigin', { origin: new URL(APP).origin, storageTypes: 'all' });
    await send('Page.navigate', { url: APP });
    await page.waitFor({ selector: 'body' }, 20000);
    await page.eval(() => localStorage.setItem('martell.demoMode', '1'));
    await send('Page.reload', {});
    await sleep(300);
    await page.waitFor({ selector: 'nav[aria-label="Main"] button' }, 30000);
    await sleep(900);
  },
  scrollTo: (q) => page.eval((query) => window.__kb.scrollTo(query), q).then(() => sleep(500)),
  async center(q) {
    const r = await page.eval((query) => window.__kb.rect(query), q);
    if (!r) throw new Error(`Not found: ${JSON.stringify(q)}`);
    await sleep(120);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  },
  async click(q, { pause = 500, double = false } = {}) {
    const { x, y } = await page.center(q);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let count = 1; count <= (double ? 2 : 1); count++) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: count });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: count });
    }
    await sleep(pause);
  },
  async hover(q) {
    const { x, y } = await page.center(q);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(300);
  },
  /** Main sidebar item. */
  async nav(label) {
    await page.click({ selector: 'nav[aria-label="Main"] button', text: label }, { pause: 1200 });
  },
  async key(key, { ctrl = false, shift = false, alt = false, pause = 500 } = {}) {
    const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (shift ? 8 : 0);
    const code = KEYS[key] ?? key.toUpperCase().charCodeAt(0);
    const text = !ctrl && !alt && key.length === 1 ? key : undefined;
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers, text });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code, modifiers });
    await sleep(pause);
  },
  async type(text) {
    await send('Input.insertText', { text });
    await sleep(400);
  },
  async scroll(q, deltaY) {
    const { x, y } = await page.center(q);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
    await sleep(500);
  },
  annotate: (items) => page.eval((list) => window.__kb.annotate(list), items),
  clear: () => page.eval(() => window.__kb.clear()),
  async pointer(q) {
    const { x, y } = await page.center(q);
    await page.eval((px, py) => window.__kb.pointer(px, py), x, y);
  },
  /** Clip: a target (text or selector query) with padding, or a rectangle; the whole window by default. */
  async clipFor(clip, pad = 0) {
    if (!clip) return { x: 0, y: 0, ...VIEWPORT };
    const r = clip.width ? clip : await page.eval((query) => { const el = window.__kb.find(query); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; }, clip);
    if (!r) throw new Error(`Clip target not found: ${JSON.stringify(clip)}`);
    const x = Math.max(0, Math.floor(r.x - pad));
    const y = Math.max(0, Math.floor(r.y - pad));
    return { x, y, width: Math.min(VIEWPORT.width - x, Math.ceil(r.width + pad * 2)), height: Math.min(VIEWPORT.height - y, Math.ceil(r.height + pad * 2)) };
  },
  async shot(name, { clip, pad = 0 } = {}) {
    const area = await page.clipFor(clip, pad);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...area, scale: 1 } });
    writeFileSync(path.join(mediaDir, `${name}.png`), Buffer.from(data, 'base64'));
    await page.clear();
    console.log(`  ${name}.png`);
  },
  gif: null,
  async gifStart(name, { clip, pad = 0 } = {}) {
    page.gif = { name, area: await page.clipFor(clip, pad), dir: mkdtempSync(path.join(os.tmpdir(), 'fidelis-guide-gif-')), frames: [] };
  },
  /** One frame of the GIF, shown for ms. */
  async frame(ms = 900) {
    const { gif } = page;
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...gif.area, scale: 0.5 } });
    const file = path.join(gif.dir, `frame-${String(gif.frames.length).padStart(3, '0')}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    gif.frames.push({ file, ms });
  },
  /** Point at a target (ring), hold, then click it: what the user does, frame by frame. */
  async clickShown(q, { hold = 700, after = 1000, pause = 600 } = {}) {
    await page.pointer(q);
    await page.frame(hold);
    await page.clear();
    await page.click(q, { pause });
    await page.frame(after);
  },
  async gifEnd() {
    const { gif } = page;
    const spec = path.join(gif.dir, 'gif.json');
    writeFileSync(spec, JSON.stringify({ output: path.join(mediaDir, `${gif.name}.gif`), frames: gif.frames }));
    const python = process.env.GUIDE_PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3');
    const result = spawnSync(python, ['-I', path.join(toolsDir, 'make-gif.py'), spec], { stdio: 'inherit' });
    rmSync(gif.dir, { recursive: true, force: true });
    page.gif = null;
    if (result.status !== 0) throw new Error(`make-gif.py failed for ${gif.name} (Python 3 with Pillow is needed).`);
    console.log(`  ${gif.name}.gif (${gif.frames.length} frames)`);
  },
};

// ---------- Run ----------

mkdirSync(mediaDir, { recursive: true });
let failed = 0;
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS });
  for (const shot of shots) {
    console.log(shot.name);
    try {
      if (VIEWPORT !== DEFAULT_VIEWPORT) await page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height);
      VIEWPORT = DEFAULT_VIEWPORT;
      await page.reset();
      await shot.run(page);
    } catch (error) {
      failed++;
      console.error(`  FAILED: ${error.message}`);
      page.gif = null;
      const failure = path.join(os.tmpdir(), `fidelis-guide-failed-${shot.name}.png`);
      await send('Page.captureScreenshot', { format: 'png' })
        .then(({ data }) => { writeFileSync(failure, Buffer.from(data, 'base64')); console.error(`  The window at the failure: ${failure}`); })
        .catch(() => undefined);
    }
  }
} finally {
  socket.close();
  edge.kill();
  await sleep(500);
  // Edge can hold its profile for a moment after it exits; a leftover temp folder is harmless.
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
}
if (failed) {
  console.error(`\n${failed} shot(s) failed.`);
  process.exit(1);
}
