import { zipDeflate } from '../../data/zipWriter';
import { LOG_LEVELS, redact, type DiagnosticInfo, type LogEntry, type LogLevel, type LogStatus } from './logger';

/** Filters of the Diagnostics & Logs table. */
export interface LogFilter {
  search?: string;
  /** Levels shown; empty or undefined: all. */
  levels?: LogLevel[];
  component?: string;
  /** Days as yyyy-mm-dd, inclusive. */
  from?: string;
  to?: string;
}

export function filterEntries(entries: LogEntry[], filter: LogFilter): LogEntry[] {
  const words = (filter.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const levels = filter.levels && filter.levels.length > 0 ? new Set(filter.levels) : null;
  return entries.filter((e) => {
    if (levels && !levels.has(e.level)) return false;
    if (filter.component && e.component !== filter.component) return false;
    const day = e.time.slice(0, 10);
    if ((filter.from && day < filter.from) || (filter.to && day > filter.to)) return false;
    if (words.length === 0) return true;
    const haystack = `${e.message} ${e.component} ${e.correlationId} ${e.exception?.type ?? ''} ${e.exception?.message ?? ''} ${Object.values(e.context ?? {}).join(' ')}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** Plain-text log: one line per entry, then its context, exception and stack, indented. */
export function entriesToText(entries: LogEntry[]): string {
  const lines: string[] = [];
  for (const e of entries) {
    lines.push(`${e.time} ${e.level.padEnd(7)} [${e.component}] (${e.source}) ${e.message}${e.correlationId ? ` · ref ${e.correlationId}` : ''}`);
    for (const [key, value] of Object.entries(e.context ?? {})) lines.push(`    ${key}: ${value}`);
    if (e.exception) {
      lines.push(`    ${e.exception.type}: ${e.exception.message}`);
      for (const line of e.exception.stack.split('\n').filter(Boolean)) lines.push(`      ${line.trim()}`);
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

export interface ExportMeta {
  appVersion: string;
  appBuiltAt: string | null;
  host: string;
  generatedAt: string;
  range: { from?: string; to?: string };
}

export function entriesToJson(entries: LogEntry[], meta: ExportMeta): string {
  return JSON.stringify({ format: 'martell-log', version: 1, ...meta, entries }, null, 2);
}

export interface ErrorGroup {
  level: LogLevel;
  component: string;
  message: string;
  exceptionType?: string;
  count: number;
  first: string;
  last: string;
  references: string[];
}

/** Warnings, errors and fatal errors grouped by component and message (numbers ignored), most frequent first. */
export function summarizeErrors(entries: LogEntry[]): { byLevel: Record<LogLevel, number>; byComponent: Record<string, number>; groups: ErrorGroup[] } {
  const byLevel = Object.fromEntries(LOG_LEVELS.map((l) => [l, 0])) as Record<LogLevel, number>;
  const byComponent: Record<string, number> = {};
  const groups = new Map<string, ErrorGroup>();
  for (const e of entries) {
    byLevel[e.level] = (byLevel[e.level] ?? 0) + 1;
    byComponent[e.component] = (byComponent[e.component] ?? 0) + 1;
    if (e.level !== 'WARNING' && e.level !== 'ERROR' && e.level !== 'FATAL') continue;
    const key = `${e.level}\u0001${e.component}\u0001${e.message.replace(/\d+/g, '#')}`;
    const group = groups.get(key) ?? { level: e.level, component: e.component, message: e.message, exceptionType: e.exception?.type, count: 0, first: e.time, last: e.time, references: [] };
    group.count++;
    if (e.time < group.first) group.first = e.time;
    if (e.time > group.last) group.last = e.time;
    if (e.correlationId && group.references.length < 5 && !group.references.includes(e.correlationId)) group.references.push(e.correlationId);
    groups.set(key, group);
  }
  const rank = { FATAL: 0, ERROR: 1, WARNING: 2 } as Record<LogLevel, number>;
  return { byLevel, byComponent, groups: [...groups.values()].sort((a, b) => rank[a.level] - rank[b.level] || b.count - a.count) };
}

const README = `Fidelis diagnostic report
============================

Created on this computer when you chose "Export diagnostic report". Nothing was sent anywhere:
attach this file to a support request yourself if you want to.

Contents
- manifest.json   Fidelis and Trados versions, build identifiers, date range, number of entries
- system.json     Windows and runtime versions, the state of each Fidelis component, log settings
- summary.json    Number of entries per level and component; warnings and errors grouped, with references
- fidelis.log     The log entries of the date range as text
- fidelis.json    The same entries as JSON

Not included: translations, source or target segments, translation memory and termbase contents,
documents, API keys, passwords, tokens. Secrets and the user name in Windows paths are removed from
every entry before it is written ("[redacted]", "C:\\Users\\…").
`;

export interface BundleInput extends ExportMeta {
  entries: LogEntry[];
  info: DiagnosticInfo;
  status: LogStatus | null;
  truncated: boolean;
}

/** The diagnostic report: a .zip readable with Windows Explorer. Deflated: logs shrink about tenfold, so a large export
 * stays a small message over the Trados bridge. */
export function buildDiagnosticBundle(input: BundleInput): Promise<Uint8Array> {
  const { entries, info, status, truncated, ...meta } = input;
  const manifest = {
    format: 'martell-diagnostics',
    version: 1,
    ...meta,
    pluginVersion: info.pluginVersion,
    pluginBuild: info.pluginBuild,
    hostVersion: info.hostVersion,
    entries: entries.length,
    truncated,
  };
  // The system information comes from the host: redacted again in case a value holds a path.
  const system = JSON.parse(redact(JSON.stringify({ ...info, log: status ?? info.log }))) as unknown;
  return zipDeflate([
    { name: 'README.txt', data: README.replace(/\n/g, '\r\n') },
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { name: 'system.json', data: JSON.stringify(system, null, 2) },
    { name: 'summary.json', data: JSON.stringify(summarizeErrors(entries), null, 2) },
    { name: 'fidelis.log', data: entriesToText(entries) },
    { name: 'fidelis.json', data: entriesToJson(entries, meta) },
  ]);
}

/** File name with the local date and time: fidelis-diagnostics-20261018-0915.zip */
export function exportFileName(kind: 'log' | 'diagnostics', extension: 'log' | 'json' | 'zip', date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `fidelis-${kind}-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.${extension}`;
}
