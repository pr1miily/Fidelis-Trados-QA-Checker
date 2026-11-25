import { APP_BUILT_AT, APP_VERSION } from '../../config/app';
import { services } from '../../services';
import { flushLog, logInfo, logTransport, recentEntries, type DiagnosticInfo, type LogEntry, type LogStatus } from '../../services/diagnostics/logger';
import { buildDiagnosticBundle, entriesToJson, entriesToText, exportFileName, filterEntries, type ExportMeta, type LogFilter } from '../../services/diagnostics/exports';
import { useAppStore } from '../../state/appStore';

/** Exports read at most this many entries (the newest). */
export const EXPORT_MAX_ENTRIES = 50_000;

export interface LoadedLog {
  entries: LogEntry[];
  truncated: boolean;
  /** Why the host's log could not be read (the page's own latest entries are shown instead). */
  error: string | null;
}

/** The log entries of the date range, from the host; the page's own entries when the host cannot be read. */
export async function loadLog(range: { from?: string; to?: string }, max: number): Promise<LoadedLog> {
  const transport = logTransport();
  await flushLog();
  if (!transport) return { entries: filterEntries(recentEntries(), range), truncated: false, error: 'No log storage is connected; only the entries of this session are shown.' };
  try {
    const { entries, truncated } = await transport.read({ ...range, max });
    return { entries, truncated, error: null };
  } catch (error) {
    return { entries: filterEntries(recentEntries(), range), truncated: false, error: `The log could not be read: ${error instanceof Error ? error.message : String(error)}. Only the entries of this session are shown.` };
  }
}

function meta(range: { from?: string; to?: string }): ExportMeta {
  return { appVersion: APP_VERSION, appBuiltAt: APP_BUILT_AT, host: services.platform.host, generatedAt: new Date().toISOString(), range };
}

/**
 * Saves an export the user asked for. Inside Trados: into a folder the user picks (null when cancelled);
 * elsewhere: a browser download. Never uploaded anywhere.
 */
async function save(fileName: string, data: Uint8Array, mime: string): Promise<string | null> {
  const { platform } = services;
  if (platform.saveReportFile && platform.pickFolder) {
    const folder = await platform.pickFolder(useAppStore.getState().settings.defaultReportFolder);
    if (!folder) return null;
    return platform.saveReportFile(folder, fileName, data);
  }
  platform.downloadFile(fileName, data, mime);
  return fileName;
}

/** .log (text) or .json of the entries shown (filters applied); returns where it was saved, null when cancelled. */
export async function saveLogFile(format: 'log' | 'json', range: { from?: string; to?: string }, filter: LogFilter = {}): Promise<string | null> {
  const { entries } = await loadLog(range, EXPORT_MAX_ENTRIES);
  const shown = filterEntries(entries, filter);
  const text = format === 'log' ? entriesToText(shown) : entriesToJson(shown, meta(range));
  const where = await save(exportFileName('log', format), new TextEncoder().encode(text), format === 'log' ? 'text/plain' : 'application/json');
  if (where) logInfo('diagnostics', `Log exported as .${format}`, { context: { entries: shown.length } });
  return where;
}

/** The diagnostic report (.zip): versions, component state, error summary and the log of the date range. */
export async function saveDiagnosticReport(range: { from?: string; to?: string }): Promise<string | null> {
  const { entries, truncated } = await loadLog(range, EXPORT_MAX_ENTRIES);
  const transport = logTransport();
  const info: DiagnosticInfo = await (transport?.info() ?? Promise.resolve({ host: services.platform.host })).catch((error: unknown) => ({
    host: services.platform.host,
    components: { diagnosticInfo: `not available: ${error instanceof Error ? error.message : String(error)}` },
  }));
  const status: LogStatus | null = await (transport?.status() ?? Promise.resolve(null)).catch(() => null);
  const host = await services.platform.getHostInfo().catch(() => null);
  const bundle = await buildDiagnosticBundle({
    ...meta(range),
    entries,
    truncated,
    info: { ...info, components: { ...info.components, dataMode: services.mode, hostLabel: host?.label ?? services.platform.host } },
    status,
  });
  const where = await save(exportFileName('diagnostics', 'zip'), bundle, 'application/zip');
  if (where) logInfo('diagnostics', 'Diagnostic report exported', { context: { entries: entries.length, bytes: bundle.length } });
  return where;
}
