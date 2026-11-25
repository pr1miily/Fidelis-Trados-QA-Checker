// Fidelis test MCP server (stdio). Drives the Fidelis plug-in view inside a running Trados Studio over the DevTools
// protocol of its WebView2: Trados must be started with npm run trados:debug (MARTELL_DEVTOOLS_PORT, default 9333).
// Registered for Claude Code in .mcp.json. Connects to 127.0.0.1 only. The bridge tool runs read-only plug-in methods
// only; changes (edits, status, batch tasks) happen through the interface, as a user would make them.
// No dependencies: JSON-RPC over stdin/stdout, Node's built-in fetch and WebSocket.
import { createInterface } from 'node:readline';

const PORT = Number(process.env.MARTELL_DEVTOOLS_PORT ?? 9333);
// The plug-in's virtual host; MARTELL_MCP_ORIGIN points it at another page (the browser preview, for testing this server).
const ORIGIN = process.env.MARTELL_MCP_ORIGIN ?? 'https://martell.local/';
const READ_ONLY_BRIDGE = new Set(['getHostInfo', 'listProjects', 'getProject', 'getRoots', 'listFolder', 'fingerprint', 'getDocumentSegments', 'getFileSegments', 'searchTerms', 'searchTm', 'logRead', 'logStatus', 'diagnosticInfo', 'aiKeyStatus', 'aiAccountStatus']);
const KEYS = {
  Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], Tab: [9, 'Tab'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], Space: [32, 'Space', ' '],
  ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], Home: [36, 'Home'], End: [35, 'End'],
  F1: [112, 'F1'], F5: [116, 'F5'],
};
const MODIFIERS = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
// Sidebar order = shortcuts Ctrl+1 … Ctrl+8 (src/ui/navigation.ts).
const SCREENS = ['Dashboard', 'Projects', 'Translation', 'Termbases', 'QA Configuration', 'QA Results', 'Reports', 'AI Settings', 'Settings'];

class ToolError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ DevTools connection

let connection = null;
const consoleLog = [];

async function targets() {
  let list;
  try {
    list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
  } catch {
    throw new ToolError(`Fidelis is not reachable on 127.0.0.1:${PORT}. Close Trados, start it with "npm run trados:debug" (plug-in 0.19.7 or later) and open the Fidelis view.`);
  }
  return list.filter((t) => t.type === 'page' && t.url.startsWith(ORIGIN)).map((t) => ({ ...t, kind: t.url.includes('pane=sidebar') ? 'sidebar' : 'view' }));
}

/** The Fidelis view (main page), connected once and reused; reconnects after Trados or the view restarts. */
async function view() {
  if (connection?.open) return connection;
  const page = (await targets()).find((t) => t.kind === 'view');
  if (!page) throw new ToolError('Trados is running with the DevTools port, but the Fidelis view is not open. Open it from the Fidelis ribbon tab.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new ToolError('Could not connect to the Fidelis view.'));
  });
  let next = 0;
  const pending = new Map();
  const waiters = [];
  const conn = {
    open: true,
    send(method, params = {}, timeoutMs = 60_000) {
      return new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new ToolError(`${method}: no answer in ${timeoutMs / 1000} s.`));
        }, timeoutMs);
        pending.set(id, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)) });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    once(method) {
      return new Promise((resolve) => waiters.push({ method, resolve }));
    },
  };
  ws.onmessage = (message) => {
    const msg = JSON.parse(message.data);
    if (msg.id !== undefined) {
      const call = pending.get(msg.id);
      pending.delete(msg.id);
      if (!call) return;
      if (msg.error) call.reject(new ToolError(msg.error.message));
      else call.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ');
      consoleLog.push(`${new Date(msg.params.timestamp).toISOString()} ${msg.params.type}: ${text}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      consoleLog.push(`${new Date().toISOString()} exception: ${d.exception?.description ?? d.text}`);
    }
    if (consoleLog.length > 300) consoleLog.splice(0, consoleLog.length - 300);
    for (const w of [...waiters]) if (w.method === msg.method) waiters.splice(waiters.indexOf(w), 1) && w.resolve(msg.params);
  };
  ws.onclose = () => {
    conn.open = false;
    for (const call of pending.values()) call.reject(new ToolError('The connection to the Fidelis view closed (Trados closed or the view reloaded).'));
    pending.clear();
  };
  await conn.send('Runtime.enable');
  await conn.send('Page.enable');
  connection = conn;
  return conn;
}

async function evaluate(expression, timeoutMs = 60_000) {
  const conn = await view();
  const { result, exceptionDetails } = await conn.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeoutMs);
  if (exceptionDetails) throw new ToolError(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

/** Finds a visible element by CSS selector and/or text (buttons, links, tabs, menu items first); returns its centre. */
function locate({ selector, text, index = 0 }) {
  return evaluate(`(() => {
    const sel = ${JSON.stringify(selector ?? null)}, text = ${JSON.stringify(text ?? null)}, index = ${Number(index) || 0};
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
    let found = [...document.querySelectorAll(sel || 'button, a, [role=button], [role=tab], [role=menuitem], [role=option], [role=row], [role=switch], [role=checkbox], label, input, select, textarea, summary')].filter(visible);
    if (text) {
      const exact = found.filter((el) => norm(el.textContent) === text || el.getAttribute('aria-label') === text);
      found = exact.length ? exact : found.filter((el) => norm(el.textContent).includes(text) || (el.getAttribute('aria-label') || '').includes(text));
      if (!found.length && !sel) found = [...document.querySelectorAll('body *')].filter((el) => visible(el) && el.children.length === 0 && norm(el.textContent).includes(text));
    }
    const el = found[index];
    if (!el) return { count: found.length };
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { count: found.length, x: r.left + r.width / 2, y: r.top + r.height / 2, tag: el.tagName.toLowerCase(), label: norm(el.getAttribute('aria-label') || el.textContent).slice(0, 80) };
  })()`);
}

async function key(name, modifiers = []) {
  const conn = await view();
  const mask = modifiers.reduce((m, k) => m | (MODIFIERS[k] ?? 0), 0);
  const known = KEYS[name];
  const single = !known && name.length === 1 ? name : null;
  if (!known && !single) throw new ToolError(`Unknown key "${name}". Use one character or ${Object.keys(KEYS).join(', ')}.`);
  const [keyCode, code, insert] = known ?? [single.toUpperCase().charCodeAt(0), /\d/.test(single) ? `Digit${single}` : `Key${single.toUpperCase()}`, single];
  const base = { modifiers: mask, windowsVirtualKeyCode: keyCode, key: known ? name : single, code };
  await conn.send('Input.dispatchKeyEvent', { ...base, type: mask & 2 || !insert ? 'rawKeyDown' : 'keyDown', text: mask & 2 ? undefined : insert });
  await conn.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
}

// ------------------------------------------------------------------ tools

const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });

const TOOLS = {
  martell_status: {
    description: 'Is the Fidelis view reachable inside Trados? Lists the Fidelis pages (view, sidebar), the plug-in and Trados versions, the open screen and project.',
    inputSchema: { type: 'object', properties: {} },
    async run() {
      const pages = (await targets()).map((t) => ({ kind: t.kind, title: t.title, url: t.url }));
      if (!pages.some((p) => p.kind === 'view')) return text({ port: PORT, pages, note: 'The Fidelis view is not open in Trados.' });
      const state = await evaluate(`(async () => ({ title: document.title, theme: document.documentElement.dataset.theme, screen: document.querySelector('h1')?.textContent?.trim(), topbar: document.querySelector('.topbar')?.innerText.replace(/\\s+/g, ' ').slice(0, 160), dialogs: document.querySelectorAll('[role=dialog]').length }))()`);
      let host = null;
      try {
        host = await bridge('getHostInfo', {});
      } catch (error) {
        host = { error: error.message };
      }
      return text({ port: PORT, pages, host, state });
    },
  },
  martell_screenshot: {
    description: 'PNG screenshot of the Fidelis view (or of one element, by CSS selector).',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'CSS selector of the element to capture (optional)' } } },
    async run({ selector }) {
      const conn = await view();
      let clip;
      if (selector) {
        const r = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`);
        if (!r) throw new ToolError(`No element matches ${selector}.`);
        clip = { ...r, scale: 1 };
      }
      const { data } = await conn.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
      return { content: [{ type: 'image', data, mimeType: 'image/png' }] };
    },
  },
  martell_text: {
    description: 'Visible text of the Fidelis view, or of the elements matching a CSS selector.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, max: { type: 'number', description: 'Maximum characters (default 6000)' } } },
    async run({ selector, max = 6000 }) {
      return text(await evaluate(`[...document.querySelectorAll(${JSON.stringify(selector || 'body')})].map((el) => el.innerText).join('\\n---\\n').slice(0, ${Number(max) || 6000})`));
    },
  },
  martell_click: {
    description: 'Clicks an element like a user (real mouse events): by visible text (buttons, tabs, links, rows first) and/or CSS selector; index picks among several matches.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, selector: { type: 'string' }, index: { type: 'number' }, double: { type: 'boolean' } } },
    async run(args) {
      if (!args.text && !args.selector) throw new ToolError('Give text or selector.');
      const hit = await locate(args);
      if (hit.x === undefined) throw new ToolError(`Nothing visible matches (${hit.count} found).`);
      const conn = await view();
      const at = { x: hit.x, y: hit.y, button: 'left' };
      await conn.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hit.x, y: hit.y });
      for (let n = 1; n <= (args.double ? 2 : 1); n++) {
        await conn.send('Input.dispatchMouseEvent', { ...at, type: 'mousePressed', clickCount: n });
        await conn.send('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased', clickCount: n });
      }
      await sleep(300);
      return text(`Clicked <${hit.tag}> "${hit.label}"${hit.count > 1 ? ` (${hit.count} matches, took #${args.index ?? 0})` : ''}.`);
    },
  },
  martell_type: {
    description: 'Types text into the focused field, or first clicks the field matching selector; optionally presses a key afterwards (e.g. Enter).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, selector: { type: 'string' }, clear: { type: 'boolean', description: 'Select the field content first, so the text replaces it' }, then: { type: 'string', description: 'Key to press after typing' } }, required: ['text'] },
    async run({ text: value, selector, clear, then }) {
      const conn = await view();
      if (selector) {
        const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); ${clear ? 'el.select?.();' : ''} return true; })()`);
        if (!ok) throw new ToolError(`No element matches ${selector}.`);
      }
      await conn.send('Input.insertText', { text: value });
      if (then) await key(then);
      return text(`Typed ${value.length} characters${then ? `, then ${then}` : ''}.`);
    },
  },
  martell_key: {
    description: 'Presses a key with optional modifiers (ctrl, shift, alt), e.g. F5 (run QA), Escape, ArrowDown, or "k" with ctrl.',
    inputSchema: { type: 'object', properties: { key: { type: 'string' }, modifiers: { type: 'array', items: { type: 'string', enum: ['ctrl', 'shift', 'alt', 'meta'] } } }, required: ['key'] },
    async run({ key: name, modifiers = [] }) {
      await key(name, modifiers);
      await sleep(200);
      return text(`Pressed ${[...modifiers, name].join('+')}.`);
    },
  },
  martell_open_screen: {
    description: 'Opens a Fidelis screen with its shortcut (Ctrl+1 … Ctrl+8). Inside Trados the sidebar is a separate pane, so screens are not clickable in the view.',
    inputSchema: { type: 'object', properties: { screen: { type: 'string', enum: SCREENS } }, required: ['screen'] },
    async run({ screen }) {
      const n = SCREENS.indexOf(screen);
      if (n < 0) throw new ToolError(`Unknown screen. Use one of: ${SCREENS.join(', ')}.`);
      await evaluate("document.activeElement?.blur(), document.body.focus(), true");
      await key(String(n + 1), ['ctrl']);
      await sleep(600);
      return text(`Opened ${screen}: ${await evaluate("document.querySelector('h1')?.textContent ?? ''")}`);
    },
  },
  martell_wait: {
    description: 'Waits until text appears in the view (or a CSS selector matches), up to timeoutMs (default 60000).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, selector: { type: 'string' }, timeoutMs: { type: 'number' } } },
    async run({ text: wanted, selector, timeoutMs = 60_000 }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const found = await evaluate(`(() => ${selector ? `Boolean(document.querySelector(${JSON.stringify(selector)}))` : 'false'} || ${wanted ? `document.body.innerText.includes(${JSON.stringify(wanted)})` : 'false'})()`);
        if (found) return text('Found.');
        if (Date.now() > end) throw new ToolError(`Not found within ${timeoutMs} ms.`);
        await sleep(500);
      }
    },
  },
  martell_eval: {
    description: 'Runs JavaScript in the Fidelis page and returns the JSON value (promises are awaited). For reading state; make changes through the interface tools.',
    inputSchema: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
    async run({ expression }) {
      return text((await evaluate(expression)) ?? null);
    },
  },
  martell_bridge: {
    description: `Calls a read-only method of the Fidelis plug-in bridge (HostBridge.cs) and returns its answer. Allowed: ${[...READ_ONLY_BRIDGE].join(', ')}.`,
    inputSchema: { type: 'object', properties: { method: { type: 'string' }, params: { type: 'object' } }, required: ['method'] },
    async run({ method, params = {} }) {
      return text(await bridge(method, params));
    },
  },
  martell_logs: {
    description: "The newest entries of Fidelis's diagnostic log (plug-in and page), optionally only errors and warnings.",
    inputSchema: { type: 'object', properties: { max: { type: 'number', description: 'default 40' }, problemsOnly: { type: 'boolean' } } },
    async run({ max = 40, problemsOnly = false }) {
      const { entries = [] } = await bridge('logRead', { max: 2000 });
      const shown = entries.filter((e) => !problemsOnly || /ERROR|FATAL|WARN/i.test(e.level)).slice(-max);
      return text(shown.map((e) => `${e.time} ${e.level} ${e.source}/${e.component}${e.correlationId ? ` [${e.correlationId}]` : ''}: ${e.message}${e.exception ? ` — ${e.exception.type}: ${e.exception.message}` : ''}`).join('\n') || 'No entries.');
    },
  },
  martell_console: {
    description: 'Console messages and uncaught exceptions of the Fidelis page since this server connected.',
    inputSchema: { type: 'object', properties: { clear: { type: 'boolean' } } },
    async run({ clear }) {
      await view();
      const out = consoleLog.join('\n') || 'No console output.';
      if (clear) consoleLog.length = 0;
      return text(out);
    },
  },
  martell_reload: {
    description: 'Reloads the Fidelis view (the plug-in keeps running).',
    inputSchema: { type: 'object', properties: {} },
    async run() {
      const conn = await view();
      const loaded = conn.once('Page.loadEventFired');
      await conn.send('Page.reload', { ignoreCache: true });
      await Promise.race([loaded, sleep(20_000)]);
      return text('Reloaded.');
    },
  },
};

async function bridge(method, params) {
  if (!READ_ONLY_BRIDGE.has(method)) throw new ToolError(`${method} is not a read-only bridge method. Make changes through the interface.`);
  const reply = await evaluate(`new Promise((resolve) => {
    const wv = window.chrome && window.chrome.webview;
    if (!wv) return resolve({ error: 'The page is not running inside Trados.' });
    const id = 'mcp-' + crypto.randomUUID();
    const timer = setTimeout(() => { wv.removeEventListener('message', on); resolve({ error: 'The plug-in did not answer in 120 s.' }); }, 120000);
    function on(event) { const m = event.data; if (m && m.id === id) { clearTimeout(timer); wv.removeEventListener('message', on); resolve(m); } }
    wv.addEventListener('message', on);
    wv.postMessage({ id, method: ${JSON.stringify(method)}, params: ${JSON.stringify(params)} });
  })`, 125_000);
  if (reply.error) throw new ToolError(`${method}: ${reply.error}${reply.ref ? ` (reference ${reply.ref})` : ''}`);
  return reply.result;
}

// ------------------------------------------------------------------ MCP over stdio

const write = (message) => process.stdout.write(JSON.stringify(message) + '\n');

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications (initialized, cancelled)
  try {
    if (method === 'initialize') {
      return write({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'martell-trados', version: '1.0.0' } } });
    }
    if (method === 'ping') return write({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') {
      return write({ jsonrpc: '2.0', id, result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) } });
    }
    if (method === 'tools/call') {
      const tool = TOOLS[params?.name];
      if (!tool) return write({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params?.name}` } });
      try {
        return write({ jsonrpc: '2.0', id, result: await tool.run(params.arguments ?? {}) });
      } catch (error) {
        if (!(error instanceof ToolError)) connection = null;
        return write({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: error.message }], isError: true } });
      }
    }
    write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (error) {
    write({ jsonrpc: '2.0', id, error: { code: -32603, message: error.message } });
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  void handle(msg);
});
