// Printing part of npm run docs:pdf: each documentation HTML file is printed to PDF by the Microsoft Edge (or Google
// Chrome) installed on this computer, driven headless through the DevTools protocol.
// Pass 1 prints with a document outline; pdf.js reads the page of every heading from it, the page numbers are
// written into the table of contents, and pass 2 prints the final PDF (repeated until the numbers are stable).
// Before printing, the page is checked for missing images, diagrams that did not render and content wider
// than the page.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PRINT = { printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true, generateTaggedPDF: true };
const BROWSERS = [
  process.env.MARTELL_PDF_BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

class PrintError extends Error {}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts the browser headless and connects to it over the DevTools protocol (Node's built-in WebSocket). */
async function launch() {
  const executable = BROWSERS.find((file) => existsSync(file));
  if (!executable) throw new PrintError('Microsoft Edge or Google Chrome was not found. Set MARTELL_PDF_BROWSER to a Chromium browser.');
  const profile = mkdtempSync(path.join(tmpdir(), 'martell-docs-pdf-'));
  // A document must render like a visible page (Mermaid draws on animation frames): no background throttling,
  // and no first-run or sync pages that would take the foreground.
  const flags = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-features=msEdgeSyncConsentAndFRE,msImplicitSignin,EdgeShoppingAssistant',
  ];
  const child = spawn(executable, [...flags, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  if (!existsSync(portFile)) throw new PrintError(`${path.basename(executable)} did not start its DevTools endpoint.`);
  await sleep(100);
  const [port, browserPath] = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  const ws = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new PrintError('Could not connect to the browser.'));
  });
  let next = 0;
  const pending = new Map();
  const waiters = [];
  ws.onmessage = (message) => {
    const msg = JSON.parse(message.data);
    if (msg.id !== undefined) {
      const call = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
      else call.resolve(msg.result);
      return;
    }
    for (const waiter of [...waiters]) {
      if (waiter.method === msg.method && waiter.sessionId === msg.sessionId) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(msg.params);
      }
    }
  };
  // Every call has a time limit: a lost answer must end the build with a message, not hang it.
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new PrintError(`${method}: no answer from the browser in 5 minutes.`));
      }, 300_000);
      timer.unref();
      pending.set(id, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)), method });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const once = (method, sessionId) => new Promise((resolve) => waiters.push({ method, sessionId, resolve }));
  const close = async () => {
    try {
      await send('Browser.close');
    } catch {
      // already gone
    }
    ws.close();
    for (let i = 0; i < 50 && child.exitCode === null; i++) await sleep(100);
    if (child.exitCode === null) child.kill();
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      // Edge's helper processes can hold the temporary profile a little longer; it is only a %TEMP% folder.
    }
  };
  return { send, once, close };
}

/** The PDF as a stream, read in 1 MB parts: a large PDF in a single DevTools message never arrives. */
async function printPdf(page) {
  const { stream } = await page('Page.printToPDF', { ...PRINT, transferMode: 'ReturnAsStream' });
  const parts = [];
  for (;;) {
    const { data, base64Encoded, eof } = await page('IO.read', { handle: stream, size: 1 << 20 });
    parts.push(Buffer.from(data, base64Encoded ? 'base64' : 'latin1'));
    if (eof) break;
  }
  await page('IO.close', { handle: stream });
  return Buffer.concat(parts);
}

/** Every outline entry (one per heading, in document order): its title and page number; and the page count. */
async function headingPages(pdfjs, data) {
  const task = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  const doc = await task.promise;
  const entries = [];
  const walk = async (items) => {
    for (const item of items ?? []) {
      let dest = item.dest;
      if (typeof dest === 'string') dest = await doc.getDestination(dest);
      const page = Array.isArray(dest) && dest[0] != null ? (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0])) + 1 : 0;
      entries.push({ title: item.title.replace(/\s+/g, ' ').trim(), page });
      await walk(item.items);
    }
  };
  await walk(await doc.getOutline());
  const count = doc.numPages;
  await task.destroy();
  return { entries, count };
}

/**
 * Writes the page numbers into the table of contents. The outline has one entry per heading element in document
 * order, so entry i belongs to the i-th heading. Chromium repeats text runs in some outline titles ("3.43.4 Scope
 * Scope"), so titles are only used as a check: the entry must start with the heading's number.
 */
const fillToc = (entries) => {
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')];
  if (headings.length !== entries.length) return [`${headings.length} headings but ${entries.length} outline entries`];
  const missing = [];
  for (const el of document.querySelectorAll('.toc-page')) {
    const id = el.closest('a').getAttribute('href').slice(1);
    const entry = entries[headings.findIndex((h) => h.id === id)];
    if (entry && entry.page > 0 && entry.title.startsWith(el.dataset.num)) el.textContent = String(entry.page);
    else missing.push(`${el.dataset.num} ${el.dataset.text}`);
  }
  return missing;
};

const layoutCheck = () => {
  const limit = document.documentElement.getBoundingClientRect().right + 1;
  const wide = [];
  for (const el of document.querySelectorAll('.doc table, .doc pre, .doc figure, .doc img, .doc svg, .doc p, .doc li')) {
    const right = el.getBoundingClientRect().right;
    if (right > limit || el.scrollWidth > el.clientWidth + 2) {
      const section = el.closest('section.doc')?.dataset.source ?? '';
      wide.push(`${section}: <${el.tagName.toLowerCase()}> ${(el.textContent || el.getAttribute('alt') || '').trim().slice(0, 60)}`);
    }
  }
  const text = document.body.innerText;
  const leftovers = (text.match(/\b(TODO|TBD|FIXME|lorem ipsum)\b/gi) ?? []).length;
  return { wide, leftovers };
};

/** Prints the jobs ({ html, pdf, title }); throws with the reason when a document fails a check. */
export async function printDocuments(jobs, root) {
  const pdfjs = await import(pathToFileURL(path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs')).href;
  const browser = await launch();
  try {
    for (const job of jobs) {
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const page = (method, params) => browser.send(method, params, sessionId);
      const evaluate = async (expression) => {
        const answer = page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        const timeout = new Promise((_, reject) => setTimeout(() => reject(new PrintError(`${job.title}: the page did not finish rendering in 3 minutes.`)), 180_000).unref());
        const { result, exceptionDetails } = await Promise.race([answer, timeout]);
        if (exceptionDetails) throw new PrintError(`${job.title}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
        return result.value;
      };
      await page('Page.enable');
      await page('Page.bringToFront');
      await page('Emulation.setFocusEmulationEnabled', { enabled: true });
      await page('Emulation.setDeviceMetricsOverride', { width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false });
      const loaded = browser.once('Page.loadEventFired', sessionId);
      await page('Page.navigate', { url: pathToFileURL(job.html).href });
      await loaded;
      const ready = await evaluate('window.__ready');
      if (ready.images.length > 0) throw new PrintError(`${job.title}: images not loaded:\n${ready.images.join('\n')}`);
      if (ready.diagramErrors.length > 0) throw new PrintError(`${job.title}: Mermaid diagram(s) did not render:\n${ready.diagramErrors.join('\n')}`);
      const layout = await evaluate(`(${layoutCheck})()`);
      if (layout.wide.length > 0) throw new PrintError(`${job.title}: content wider than the page:\n${layout.wide.join('\n')}`);
      if (layout.leftovers > 0) throw new PrintError(`${job.title}: ${layout.leftovers} placeholder word(s) (TODO, TBD, FIXME, lorem ipsum).`);

      let previous = '';
      let pdf;
      let result;
      for (let pass = 1; pass <= 4; pass++) {
        pdf = await printPdf(page);
        result = await headingPages(pdfjs, pdf);
        const signature = JSON.stringify(result.entries);
        if (signature === previous) break;
        previous = signature;
        const missing = await evaluate(`(${fillToc})(${signature})`);
        if (missing.length > 0) throw new PrintError(`${job.title}: no page found for ${missing.length} contents entr${missing.length === 1 ? 'y' : 'ies'}:\n${missing.slice(0, 10).join('\n')}`);
      }
      writeFileSync(job.pdf, pdf);
      console.log(`> ${path.relative(root, job.pdf)}: ${result.count} pages, ${ready.diagrams} diagrams, ${result.entries.length} headings`);
      await browser.send('Target.closeTarget', { targetId });
    }
  } finally {
    await browser.close();
  }
}
