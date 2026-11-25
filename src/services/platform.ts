import { TradosUnavailableError, type TradosEvent, type TradosHostApi } from './trados/types';
import { base64ToBytes, bytesToBase64, printReport } from '../lib/printToPdf';
import type { HostInfo, PlatformService } from './types';
import { createBrowserLog } from './diagnostics/browserLog';
import { logWarning, rememberReference } from './diagnostics/logger';

/** The host's answer, unless the signal aborts first: then the host is told to stop the request too. */
function abortable<T>(pending: Promise<T>, signal: AbortSignal | undefined, cancel: () => Promise<unknown> | undefined): Promise<T> {
  if (!signal) return pending;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      void cancel()?.catch(() => undefined);
      reject(new DOMException('The AI request was cancelled.', 'AbortError'));
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** An error reported by the Trados plug-in; reference is its entry in the diagnostic log. */
export class HostError extends Error {
  constructor(
    message: string,
    readonly reference?: string,
  ) {
    super(message);
    this.name = 'HostError';
  }
}

/** WebView2 messaging when running inside Trados Studio (plugin/Studio2024/Martell.TradosPlugin/HostBridge.cs). */
export interface WebView2Bridge {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebView2Bridge };
  }
}

type BridgeCall = <T>(method: string, params?: Record<string, unknown>) => Promise<T>;

interface TradosClient {
  call: BridgeCall;
  onEvent(listener: (event: TradosEvent) => void): () => void;
}

/** A request taking this long is noted in the diagnostic log. */
const SLOW_REQUEST_MS = 10_000;

/** Requests that read or hash whole files, or load a project or document, may take longer. */
const SLOW_METHODS = new Set(['logRead', 'diagnosticInfo', 'readFile', 'fingerprint', 'listFolder', 'getProject', 'listProjects', 'getDocumentSegments', 'saveDocument', 'openInEditor', 'getFileSegments', 'editFile', 'searchTerms', 'searchTm', 'listTermbases', 'listTms', 'searchTmEntries', 'getTmEntry', 'saveTmEntry', 'browseTm', 'getTermbaseEntries', 'getTermbaseEntry', 'editTermbaseEntry', 'deleteTermbaseEntry', 'printToPdf', 'saveReport', 'aiDisconnectAccount']);

/**
 * Termbase and TM searches: each text is a request to the termbase or TM server (GroupShare can take seconds per
 * text), so their time limit follows the number of texts, and running out of it means a slow server, not Trados.
 */
const SEARCH_METHODS = new Set(['searchTerms', 'searchTm']);

/** A whole termbase exported, read or synchronized: minutes for a large termbase or a GroupShare server. */
const LONG_METHODS = new Set(['indexTermbase', 'dumpTermbase', 'applyTermbaseSync', 'readTermbaseFile', 'convertWorkbook', 'convertExternalWorkbook', 'copyTermbaseFile']);

/**
 * Client for the Trados host: requests { id, method, params } -> replies { id, result, error };
 * notifications from Trados arrive as { event, ... }. A request without a reply in time fails
 * with TradosUnavailableError (a search with an error that names the slow server).
 */
export function createTradosClient(webview: WebView2Bridge, timeouts: { normalMs: number; slowMs: number; perSearchTextMs?: number } = { normalMs: 20_000, slowMs: 120_000, perSearchTextMs: 15_000 }): TradosClient {
  let counter = 0;
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const listeners = new Set<(event: TradosEvent) => void>();
  webview.addEventListener('message', (event) => {
    const message = event.data as ({ id?: unknown; result?: unknown; error?: string | null; ref?: string | null } & Partial<TradosEvent>) | null;
    if (!message) return;
    if (typeof message.event === 'string') {
      for (const listener of listeners) listener(message as TradosEvent);
      return;
    }
    if (typeof message.id !== 'string') return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) {
      if (message.ref) rememberReference(message.error, message.ref);
      request.reject(new HostError(message.error, message.ref ?? undefined));
    } else request.resolve(message.result);
    return;
  });
  return {
    call: <T,>(method: string, params: Record<string, unknown> = {}) =>
      new Promise<T>((resolve, reject) => {
        const id = `req-${++counter}`;
        // The folder dialog and the ChatGPT sign-in (5 minutes in the browser) wait for the user.
        const search = SEARCH_METHODS.has(method);
        const texts = Array.isArray(params.texts) ? params.texts.length : 1;
        const ms =
          method === 'pickFolder' || method === 'addInTrados' || method === 'editInTrados' ? 30 * 60_000
          // A large TM's export takes hours on a busy server; its progress events show it is running, and it can be cancelled.
          : method === 'exportTm' || method === 'deleteTmEntries' || method === 'findTmDuplicates' ? 6 * 60 * 60_000
          : method === 'backupTmEntries' ? 30 * 60_000
          : LONG_METHODS.has(method) ? 15 * 60_000
          : method === 'aiConnectAccount' ? 6 * 60_000
          : method === 'aiRequest' ? (Number(params.timeoutMs) || 5 * 60_000) + 30_000
          : search ? Math.max(timeouts.slowMs, texts * (timeouts.perSearchTextMs ?? 15_000))
          : SLOW_METHODS.has(method) ? timeouts.slowMs
          : timeouts.normalMs;
        const timer = setTimeout(() => {
          pending.delete(id);
          const seconds = Math.round(ms / 1000);
          reject(
            search
              ? new Error(`The ${method === 'searchTm' ? 'translation memory' : 'termbase'} search did not finish within ${seconds} s (${texts} text${texts === 1 ? '' : 's'}): the server answers slowly. Try again later.`)
              : new TradosUnavailableError(`Trados Studio did not answer within ${seconds} s (${method}).`),
          );
        }, ms);
        const started = performance.now();
        pending.set(id, {
          resolve: (value) => {
            // For the log: what takes long, by request and never with its content.
            const took = Math.round(performance.now() - started);
            if (took >= SLOW_REQUEST_MS) logWarning('bridge', `Slow request: ${method} took ${took} ms`, { context: { method, ms: took, texts: Array.isArray(params.texts) ? params.texts.length : undefined } });
            resolve(value as T);
          },
          reject,
          timer,
        });
        try {
          webview.postMessage({ id, method, params });
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(new TradosUnavailableError(`The Fidelis plug-in bridge is not available: ${error instanceof Error ? error.message : String(error)}`));
        }
      }),
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function tradosHostApi(client: TradosClient): TradosHostApi {
  const { call } = client;
  return {
    listProjects: () => call('listProjects'),
    getProject: (projectId) => call('getProject', { projectId }),
    getRoots: (projectId) => call('getRoots', { projectId }),
    listFolder: (root, projectId) => call('listFolder', { root, projectId }),
    readFile: (path, projectId) => call('readFile', { path, projectId }),
    fingerprint: (paths, projectId) => call('fingerprint', { paths, projectId }),
    getDocumentSegments: (projectId, fileId) => call('getDocumentSegments', { projectId, fileId }),
    updateSegment: (request) => call('updateSegment', { ...request }),
    reviewChanges: (request) => call('reviewChanges', { ...request }),
    saveDocument: (projectId, fileId) => call('saveDocument', { projectId, fileId }),
    getFileSegments: (projectId, fileId) => call('getFileSegments', { projectId, fileId }),
    editFile: (request) => call('editFile', { ...request }),
    searchTerms: (request) => call('searchTerms', { ...request }),
    searchTm: (request) => call('searchTm', { ...request }),
    listTms: (projectId) => call('listTms', { projectId }),
    searchTmEntries: (request) => call('searchTmEntries', { ...request }),
    getTmEntry: (request) => call('getTmEntry', { ...request }),
    saveTmEntry: (request) => call('saveTmEntry', { ...request }),
    checkTmExport: (request) => call('checkTmExport', { ...request }),
    exportTm: (request) => call('exportTm', { ...request }),
    cancelTmExport: (exportId) => call('cancelTmExport', { exportId }),
    browseTm: (request) => call('browseTm', { ...request }),
    deleteTmEntries: (request) => call('deleteTmEntries', { ...request }),
    findTmDuplicates: (request) => call('findTmDuplicates', { ...request }),
    backupTmEntries: (request) => call('backupTmEntries', { ...request }),
    listTermbases: (projectId) => call('listTermbases', { projectId }),
    indexTermbase: (request) => call('indexTermbase', { ...request }),
    getTermbaseEntries: (request) => call('getTermbaseEntries', { ...request }),
    getTermbaseEntry: (request) => call('getTermbaseEntry', { ...request }),
    editTermbaseEntry: (request) => call('editTermbaseEntry', { ...request }),
    deleteTermbaseEntry: (request) => call('deleteTermbaseEntry', { ...request }),
    addInTrados: (request) => call('addInTrados', { ...request }),
    editInTrados: (request) => call('editInTrados', { ...request }),
    openInMultiTerm: (projectId, termbase) => call('openInMultiTerm', { projectId, termbase }),
    dumpTermbase: (request) => call('dumpTermbase', { ...request }),
    copyTermbaseFile: (request) => call('copyTermbaseFile', { ...request }),
    applyTermbaseSync: (request) => call('applyTermbaseSync', { ...request }),
    readTermbaseFile: (base64) => call('readTermbaseFile', { base64 }),
    convertWorkbook: (base64) => call('convertWorkbook', { base64 }),
    convertExternalWorkbook: (request) => call('convertExternalWorkbook', { ...request }),
    runBatchTasks: (projectId, tasks, fileIds) => call('runBatchTasks', { projectId, tasks, fileIds }),
    checkTargets: (request) => call('checkTargets', { ...request }),
    printToPdf: () => call('printToPdf'),
    saveReport: (folder, fileName, base64) => call('saveReport', { folder, fileName, base64 }),
    openInEditor: (projectId, fileId, paragraphUnitId, segmentId) => call('openInEditor', { projectId, fileId, paragraphUnitId, segmentId }),
    onEvent: (listener) => client.onEvent(listener),
  };
}

async function copyWithFallback(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fall back to a hidden textarea (clipboard API can be unavailable).
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

function downloadFile(fileName: string, content: string | Uint8Array, mimeType: string): void {
  const blob = new Blob([content as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Chooses the platform integration: Trados Studio plugin or plain browser (preview). */
export function createPlatformService(): PlatformService {
  const webview = typeof window !== 'undefined' ? window.chrome?.webview : undefined;
  if (webview) {
    const client = createTradosClient(webview);
    const { call } = client;
    return {
      host: 'trados',
      isDesktop: true,
      trados: tradosHostApi(client),
      async getHostInfo(): Promise<HostInfo> {
        try {
          const info = await call<{ hostVersion?: string; pluginVersion?: string }>('getHostInfo');
          return { host: 'trados', label: 'Trados Studio plugin', version: info.pluginVersion, details: `Trados Studio ${info.hostVersion ?? ''}`.trim() };
        } catch {
          return { host: 'trados', label: 'Trados Studio plugin' };
        }
      },
      // Inside Trados the project to check is the one open in Trados Studio: no file dialog.
      pickProjectFile: async () => null,
      revealInFolder: (path: string) => call<void>('revealInFolder', { path }),
      copyText: copyWithFallback,
      downloadFile,
      printToPdf: (html) => printReport(html, async () => base64ToBytes(await call<string>('printToPdf'))),
      pickFolder: (initialFolder) => call<string | null>('pickFolder', { initialFolder }),
      saveReportFile: async (folder, fileName, data) => (await call<{ path: string }>('saveReport', { folder, fileName, base64: bytesToBase64(data) })).path,
      // The plug-in holds the key (AiGateway.cs).
      ai: {
        keyStatus: (provider) => call('aiKeyStatus', { provider }),
        storeKey: (provider, key, endpoint) => call('aiStoreKey', { provider, key, endpoint }),
        request: (provider, request, signal) => {
          const requestId = crypto.randomUUID();
          return abortable(call('aiRequest', { provider, ...request, requestId }), signal, () => call('aiCancel', { requestId }));
        },
        // Sign in with ChatGPT (ChatGptAccount.cs): the tokens stay in the plug-in.
        accountStatus: (provider) => call('aiAccountStatus', { provider }),
        connectAccount: (provider) => call('aiConnectAccount', { provider }),
        cancelConnectAccount: (provider) => call<void>('aiCancelConnect', { provider }),
        disconnectAccount: (provider) => call('aiDisconnectAccount', { provider }),
      },
      // MartellLog.cs, through the bridge.
      diagnostics: {
        storage: 'disk',
        write: async (entries) => {
          await call('logWrite', { entries });
        },
        read: (range) => call('logRead', { ...range }),
        status: () => call('logStatus'),
        clear: async () => (await call<{ deleted: number }>('logClear')).deleted,
        saveSettings: (settings) => call('logSettings', { ...settings }),
        openFolder: () => call<void>('logOpenFolder'),
        info: () => call('diagnosticInfo'),
        testError: () => call<void>('logTestError'),
      },
    };
  }

  return {
    host: 'browser',
    isDesktop: false,
    async getHostInfo(): Promise<HostInfo> {
      return { host: 'browser', label: 'Browser preview' };
    },
    async pickProjectFile() {
      return null;
    },
    async revealInFolder() {
      // Not available in a browser.
    },
    copyText: copyWithFallback,
    downloadFile,
    diagnostics: createBrowserLog(),
  };
}
