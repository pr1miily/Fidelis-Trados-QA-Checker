/**
 * Diagnostic log of the Fidelis page. Entries are redacted here, kept in memory and sent in batches to the
 * host, which stores them with its own entries:
 * - Trados plug-in: bridge methods log* (plugin/Studio2024/Martell.TradosPlugin/MartellLog.cs), %LOCALAPPDATA%\Martell.TradosPlugin\logs
 * - browser preview: localStorage (browserLog.ts)
 * When the host cannot be reached the entries stay in memory and are sent again later, so nothing is lost
 * while Trados is busy. Messages must never carry translation text: log ids, counts, check ids and file names.
 */

export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'FATAL';
export const LOG_LEVELS: LogLevel[] = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'FATAL'];

export interface LogException {
  type: string;
  message: string;
  stack: string;
}

export interface LogEntry {
  /** Local time with the UTC offset, e.g. 2026-10-18T09:15:02.120+08:00. */
  time: string;
  level: LogLevel;
  component: string;
  source: 'plugin' | 'ui';
  message: string;
  /** Error reference shown to the user; shared by the entries of one operation. */
  correlationId: string;
  exception?: LogException;
  context?: Record<string, string>;
}

/** An entry as the page sends it to the host. */
export interface LogWrite {
  level: LogLevel;
  component: string;
  message: string;
  correlationId: string;
  time: string;
  exceptionType?: string;
  exceptionMessage?: string;
  stack?: string;
  context?: Record<string, string>;
}

export interface LogSettings {
  retentionDays: number;
  maxFileMegabytes: number;
  minimumLevel: 'Debug' | 'Info' | 'Warning';
}

export interface LogStatus extends LogSettings {
  /** Folder of the log files (user profile shown as %USERPROFILE%); null in the browser preview. */
  folder: string | null;
  usingFallback: boolean;
  /** False while no folder can be written: entries are then kept in memory only. */
  writable: boolean;
  lastError: string | null;
  files: number;
  totalBytes: number;
  oldestDay: string | null;
  latest: LogEntry | null;
  unwritten: number;
}

export interface DiagnosticInfo {
  host: string;
  pluginVersion?: string;
  pluginBuild?: string;
  hostVersion?: string;
  os?: string;
  runtime?: string;
  webView2?: string;
  culture?: string;
  timeZone?: string;
  components?: Record<string, string | number>;
  log?: LogStatus;
}

/** Where the host keeps the log (PlatformService.diagnostics). */
export interface DiagnosticsTransport {
  /** 'disk': files on this computer (plug-in); 'browser': this browser's storage. */
  readonly storage: 'disk' | 'browser';
  write(entries: LogWrite[]): Promise<void>;
  /** Days as yyyy-mm-dd (inclusive); newest entries when more than max. */
  read(range: { from?: string; to?: string; max?: number }): Promise<{ entries: LogEntry[]; truncated: boolean }>;
  status(): Promise<LogStatus>;
  clear(): Promise<number>;
  saveSettings(settings: Partial<LogSettings>): Promise<LogStatus>;
  openFolder?(): Promise<void>;
  info(): Promise<DiagnosticInfo>;
  /** Fails on purpose in the host (Settings > Diagnostics & Logs: "Record a test error"). */
  testError(): Promise<void>;
}

export const TEST_ERROR_MESSAGE = 'Controlled test error from Settings > Diagnostics & Logs. Nothing was changed.';

// ------------------------------------------------------------------ redaction

const SECRETS = [/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}/g, /\bAIza[0-9A-Za-z_-]{20,}/g, /\bxai-[A-Za-z0-9_-]{20,}/g,/\bbearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g];
const ASSIGNMENTS =
  /\b(authorization|x-api-key|api-key|x-goog-api-key|apikey|api_key|password|passwd|pwd|secret|token|access_token|refresh_token|id_token|id_token_hint|code_verifier|client_secret)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s;,&"']+)/gi;

/** Removes API keys, tokens, passwords, Authorization headers and user names in Windows profile paths. */
export function redact(text: string): string {
  if (!text) return text;
  let result = text;
  // Tokens first: "Authorization: Bearer <token>" would otherwise lose only the word Bearer.
  for (const secret of SECRETS) result = result.replace(secret, '[redacted]');
  result = result.replace(ASSIGNMENTS, (_m, name: string, separator: string) => `${name}${separator}[redacted]`);
  return result.replace(/\b([A-Za-z]:[\\/]+Users[\\/]+)[^\\/"'<>|\r\n]+/gi, '$1…');
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);

// ------------------------------------------------------------------ entries

/** Local time with its UTC offset. */
export function localTime(date = new Date()): string {
  const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, '0');
  const offset = -date.getTimezoneOffset();
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}` +
    `${offset >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  );
}

export function newCorrelationId(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** The reference of an error that already has one (an error from the Trados bridge carries the plug-in's). */
export function referenceOf(error: unknown): string | undefined {
  const reference = (error as { reference?: unknown } | null)?.reference;
  return typeof reference === 'string' && reference ? reference : undefined;
}

function describeError(error: unknown): LogException {
  if (error instanceof Error) return { type: error.name || error.constructor?.name || 'Error', message: redact(clip(error.message, 2000)), stack: redact(clip(error.stack ?? '', 8000)) };
  return { type: typeof error, message: redact(clip(String(error), 2000)), stack: '' };
}

function contextValues(context: Record<string, unknown> | undefined): Record<string, string> | undefined {
  if (!context) return undefined;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(context).slice(0, 20)) {
    if (value === undefined || value === null) continue;
    values[clip(key, 40)] = redact(clip(typeof value === 'string' ? value : JSON.stringify(value), 300));
  }
  return Object.keys(values).length > 0 ? values : undefined;
}

// ------------------------------------------------------------------ logger

const MAX_RECENT = 2000;
const MAX_UNSENT = 5000;
const recent: LogEntry[] = [];
let unsent: LogWrite[] = [];
let transport: DiagnosticsTransport | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let transportError: string | null = null;
/** Error message -> reference, so a toast that shows the message shows the reference of the logged error. */
const references = new Map<string, string>();
const written = new Set<() => void>();

/** Called after page entries have reached the host's log (Diagnostics & Logs reloads its table). */
export function onLogWritten(listener: () => void): () => void {
  written.add(listener);
  return () => written.delete(listener);
}

/** Connects the logger to the host (once, at start-up); entries logged before are sent then. */
export function setLogTransport(next: DiagnosticsTransport | undefined): void {
  transport = next;
  schedule();
}

export function logTransport(): DiagnosticsTransport | undefined {
  return transport;
}

/** The page's own latest entries (also when the host cannot be reached). */
export function recentEntries(): LogEntry[] {
  return [...recent];
}

/** Why the last batch could not be sent to the host, or null. */
export function logTransportError(): string | null {
  return transportError;
}

/** Remembers the reference of an error message (errors from the Trados bridge). */
export function rememberReference(message: string, reference: string): void {
  references.delete(message);
  references.set(message, reference);
  if (references.size > 50) references.delete(references.keys().next().value!);
}

/** The reference of a recently logged error with this message, if any. */
export function recentReference(message: string | undefined): string | undefined {
  return message ? references.get(message) : undefined;
}

export interface LogOptions {
  error?: unknown;
  context?: Record<string, unknown>;
  correlationId?: string;
}

/** Writes one entry; returns its correlation id (the error reference shown to the user). */
export function log(level: LogLevel, component: string, message: string, options: LogOptions = {}): string {
  const correlationId = options.correlationId ?? referenceOf(options.error) ?? newCorrelationId();
  try {
    const exception = options.error === undefined ? undefined : describeError(options.error);
    const entry: LogEntry = {
      time: localTime(),
      level,
      component: clip(component.replace(/[^\w.-]/g, '-'), 40),
      source: 'ui',
      message: redact(clip(message, 2000)),
      correlationId,
      exception,
      context: contextValues(options.context),
    };
    recent.push(entry);
    if (recent.length > MAX_RECENT) recent.shift();
    if (exception?.message && (level === 'ERROR' || level === 'FATAL' || level === 'WARNING')) rememberReference(exception.message, correlationId);
    unsent.push({
      level,
      component: entry.component,
      message: entry.message,
      correlationId,
      time: entry.time,
      exceptionType: exception?.type,
      exceptionMessage: exception?.message,
      stack: exception?.stack,
      context: entry.context,
    });
    if (unsent.length > MAX_UNSENT) unsent = unsent.slice(-MAX_UNSENT);
    schedule();
  } catch {
    // Logging must never break the app.
  }
  return correlationId;
}

export const logDebug = (component: string, message: string, options?: LogOptions) => log('DEBUG', component, message, options);
export const logInfo = (component: string, message: string, options?: LogOptions) => log('INFO', component, message, options);
export const logWarning = (component: string, message: string, options?: LogOptions) => log('WARNING', component, message, options);
export const logError = (component: string, message: string, options?: LogOptions) => log('ERROR', component, message, options);

function schedule(delayMs = 400): void {
  if (!transport || timer !== undefined || unsent.length === 0) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flushLog();
  }, delayMs);
}

/** Sends everything logged so far to the host. */
export async function flushLog(): Promise<void> {
  if (!transport || sending || unsent.length === 0) return;
  sending = true;
  const batch = unsent.slice(0, 200);
  try {
    await transport.write(batch);
    unsent = unsent.slice(batch.length);
    transportError = null;
    for (const listener of written) listener();
  } catch (error) {
    // Kept and sent again later (Trados busy or not answering). Not logged: that would only add to the queue.
    transportError = error instanceof Error ? error.message : String(error);
  } finally {
    sending = false;
  }
  if (unsent.length > 0) schedule(transportError ? 10_000 : 50);
}

export const BENIGN_ERRORS = /^(?:Uncaught )?(?:Error: )?ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)/;

/** Records uncaught errors of the page. */
export function installGlobalErrorHandlers(target: Window = window): void {
  target.addEventListener('error', (event) => {
    // The browser's notice that a resize was delivered a frame later is not an error of Fidelis.
    if (BENIGN_ERRORS.test(event.message ?? '')) return;
    log('ERROR', 'unhandled', `Uncaught error: ${event.message || 'unknown error'}`, {
      error: event.error ?? new Error(event.message),
      context: { at: event.filename ? `${event.filename.split('/').pop()}:${event.lineno}:${event.colno}` : undefined },
    });
  });
  target.addEventListener('unhandledrejection', (event) => {
    log('ERROR', 'unhandled', 'Unhandled promise rejection', { error: event.reason });
  });
}

/** Tests: drops the page's state. */
export function resetLogger(): void {
  recent.length = 0;
  unsent = [];
  references.clear();
  written.clear();
  transport = undefined;
  transportError = null;
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}
