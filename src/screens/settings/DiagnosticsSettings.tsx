import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Bug, Copy, Download, FileArchive, FileJson, FolderOpen, RefreshCw, ScrollText, Trash2, TriangleAlert } from 'lucide-react';
import { Badge, type BadgeTone } from '../../components/Badges';
import { Button } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { FilterDropdown } from '../../components/FilterDropdown';
import { NumberInput, SearchInput, Select } from '../../components/FormControls';
import { Card } from '../../components/Layout';
import { formatBytes, formatNumber } from '../../lib/format';
import { services } from '../../services';
import { LOG_LEVELS, logInfo, logTransport, onLogWritten, type LogEntry, type LogLevel, type LogSettings, type LogStatus } from '../../services/diagnostics/logger';
import { filterEntries } from '../../services/diagnostics/exports';
import { useAppStore } from '../../state/appStore';
import { loadLog, saveDiagnosticReport, saveLogFile } from './diagnosticsActions';

/** The table shows at most this many entries (the newest); exports read up to EXPORT_MAX_ENTRIES. */
const TABLE_MAX_ENTRIES = 20_000;

const LEVEL_TONE: Record<LogLevel, BadgeTone> = { DEBUG: 'neutral', INFO: 'info', WARNING: 'warning', ERROR: 'error', FATAL: 'error' };

function day(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** "2026-10-18 09:15:02" of an entry time (local time as written). */
const shortTime = (time: string) => time.slice(0, 19).replace('T', ' ');

function details(entry: LogEntry): string {
  const lines = [`${entry.time} ${entry.level} [${entry.component}] (${entry.source})`, entry.message, `Reference: ${entry.correlationId || '—'}`];
  for (const [key, value] of Object.entries(entry.context ?? {})) lines.push(`${key}: ${value}`);
  if (entry.exception) lines.push('', `${entry.exception.type}: ${entry.exception.message}`, entry.exception.stack);
  return lines.join('\n');
}

export function DiagnosticsSettings() {
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const transport = logTransport();
  const [status, setStatus] = useState<LogStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [from, setFrom] = useState(day(-6));
  const [to, setTo] = useState(day(0));
  const [search, setSearch] = useState('');
  const [levels, setLevels] = useState<LogLevel[]>([]);
  const [component, setComponent] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [limits, setLimits] = useState<LogSettings | null>(null);
  const deferredSearch = useDeferredValue(search);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [log, next] = await Promise.all([
        loadLog({ from, to }, TABLE_MAX_ENTRIES),
        (transport?.status() ?? Promise.resolve(null)).then(
          (s) => {
            setStatusError(null);
            return s;
          },
          (error: unknown) => {
            setStatusError(error instanceof Error ? error.message : String(error));
            return null;
          },
        ),
      ]);
      setEntries(log.entries);
      setTruncated(log.truncated);
      setLoadError(log.error);
      setStatus(next);
      if (next) setLimits((current) => current ?? { retentionDays: next.retentionDays, maxFileMegabytes: next.maxFileMegabytes, minimumLevel: next.minimumLevel });
    } finally {
      setLoading(false);
    }
  }, [from, to, transport]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // New entries (an error while Settings is open, a test error) appear without Refresh; one reload per burst.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onLogWritten(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 600);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [refresh]);

  // Keys from the entry and its occurrence in the log (oldest first), so a selection survives refreshes and filters.
  const keyedEntries = useMemo(() => {
    const seen = new Map<string, number>();
    return entries.map((entry) => {
      const base = `${entry.time}|${entry.correlationId}|${entry.message.slice(0, 40)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { entry, key: `${base}|${n}` };
    });
  }, [entries]);
  const keyed = useMemo(() => {
    const visible = new Set(filterEntries(entries, { search: deferredSearch, levels, component: component || undefined }));
    return keyedEntries.filter((k) => visible.has(k.entry)).reverse();
  }, [entries, keyedEntries, deferredSearch, levels, component]);
  const levelCounts = useMemo(() => {
    const counts = Object.fromEntries(LOG_LEVELS.map((l) => [l, 0])) as Record<LogLevel, number>;
    for (const e of entries) counts[e.level]++;
    return counts;
  }, [entries]);
  const components = useMemo(() => [...new Set(entries.map((e) => e.component))].sort(), [entries]);
  const current = keyed.find((k) => k.key === selected)?.entry ?? null;

  const run = async (label: string, action: () => Promise<string | null>, done: (where: string) => string) => {
    setBusy(label);
    try {
      const where = await action();
      if (where) toast({ tone: 'success', title: done(where), description: /[\\/]/.test(where) ? where : undefined });
    } catch (error) {
      toast({ tone: 'error', title: `${label} failed`, description: error instanceof Error ? error.message : String(error), error, component: 'diagnostics' });
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<{ entry: LogEntry; key: string }>[] = [
    { id: 'time', header: 'Time', width: '150px', cell: ({ entry }) => <span className="mono small">{shortTime(entry.time)}</span> },
    { id: 'level', header: 'Level', width: '92px', cell: ({ entry }) => <Badge tone={LEVEL_TONE[entry.level]}>{entry.level}</Badge> },
    { id: 'component', header: 'Component', width: '110px', hideBelow: 640, cell: ({ entry }) => <span className="mono small">{entry.component}</span> },
    {
      id: 'message',
      header: 'Description',
      width: 'minmax(220px, 1fr)',
      cell: ({ entry }) => (
        <span className="diag-message">
          {entry.message}
          {entry.exception && <span className="muted"> · {entry.exception.type}</span>}
        </span>
      ),
    },
    { id: 'source', header: 'Source', width: '70px', hideBelow: 760, cell: ({ entry }) => <span className="muted small">{entry.source}</span> },
    { id: 'ref', header: 'Reference', width: '96px', hideBelow: 560, cell: ({ entry }) => <span className="mono small">{entry.correlationId}</span> },
  ];

  const problem = statusError
    ? `The log storage cannot be reached: ${statusError}. Entries of this session are kept in memory and written once it answers.`
    : status && (!status.writable || status.usingFallback)
      ? status.lastError
      : null;

  return (
    <div id="settings-diagnostics">
      <Card
        title="Diagnostics & Logs"
        icon={ScrollText}
        subtitle="Errors and events of Fidelis, kept on this computer. Translations, keys and passwords are never logged."
        actions={
          <Button variant="ghost" size="sm" icon={RefreshCw} loading={loading} onClick={() => void refresh()}>
            Refresh
          </Button>
        }
      >
        {problem && (
          <div className="diag-alert" role="alert">
            <TriangleAlert size={14} aria-hidden /> <span>{problem}</span>
          </div>
        )}
        <dl className="deflist deflist-2 compact diag-status">
          <div className="deflist-row">
            <dt>Location</dt>
            <dd className="mono small">{transport?.storage === 'browser' ? "This browser's storage (browser preview)" : (status?.folder ?? '—')}</dd>
          </div>
          <div className="deflist-row">
            <dt>Log size</dt>
            <dd>{status ? `${formatBytes(status.totalBytes)}${status.files > 0 ? ` · ${formatNumber(status.files)} file${status.files === 1 ? '' : 's'}` : ''}${status.oldestDay ? ` · since ${status.oldestDay}` : ''}` : '—'}</dd>
          </div>
          <div className="deflist-row">
            <dt>Latest event</dt>
            <dd className="diag-latest">
              {status?.latest ? (
                <>
                  <Badge tone={LEVEL_TONE[status.latest.level]}>{status.latest.level}</Badge> <span className="mono small">{shortTime(status.latest.time)}</span> {status.latest.message}
                </>
              ) : (
                '—'
              )}
            </dd>
          </div>
          {limits && (
            <div className="deflist-row">
              <dt>Keep</dt>
              <dd className="diag-limits">
                <NumberInput value={limits.retentionDays} min={1} max={365} unit="days" width={128} ariaLabel="Days the log is kept" onChange={(days) => setLimits({ ...limits, retentionDays: Math.round(days) })} />
                <NumberInput value={limits.maxFileMegabytes} min={1} max={100} unit="MB per file" width={140} ariaLabel="Maximum size of one log file" onChange={(megabytes) => setLimits({ ...limits, maxFileMegabytes: Math.round(megabytes) })} />
                <Select<LogSettings['minimumLevel']>
                  value={limits.minimumLevel}
                  onChange={(minimumLevel) => setLimits({ ...limits, minimumLevel })}
                  aria-label="Lowest level written"
                  options={[
                    { value: 'Debug', label: 'Debug and above' },
                    { value: 'Info', label: 'Info and above' },
                    { value: 'Warning', label: 'Warnings and errors' },
                  ]}
                />
                <Button
                  size="sm"
                  disabled={!transport || !status || (limits.retentionDays === status.retentionDays && limits.maxFileMegabytes === status.maxFileMegabytes && limits.minimumLevel === status.minimumLevel)}
                  onClick={() =>
                    void run('Saving the log settings', async () => {
                      setStatus(await transport!.saveSettings(limits));
                      return 'saved';
                    }, () => 'Log settings saved')
                  }
                >
                  Save
                </Button>
              </dd>
            </div>
          )}
        </dl>

        <div className="diag-actions">
          <Button variant="secondary" icon={Download} loading={busy === 'Download logs'} disabled={busy !== null} onClick={() => void run('Download logs', () => saveLogFile('log', { from, to }, { search, levels, component: component || undefined }), (where) => `Log saved: ${where.split(/[\\/]/).pop()}`)}>
            Download logs (.log)
          </Button>
          <Button variant="secondary" icon={FileJson} loading={busy === 'JSON export'} disabled={busy !== null} onClick={() => void run('JSON export', () => saveLogFile('json', { from, to }, { search, levels, component: component || undefined }), (where) => `Log saved: ${where.split(/[\\/]/).pop()}`)}>
            Export JSON
          </Button>
          <Button variant="primary" icon={FileArchive} loading={busy === 'Diagnostic report'} disabled={busy !== null} onClick={() => void run('Diagnostic report', () => saveDiagnosticReport({ from, to }), (where) => `Diagnostic report saved: ${where.split(/[\\/]/).pop()}`)}>
            Export diagnostic report (.zip)
          </Button>
          {transport?.openFolder && (
            <Button variant="ghost" icon={FolderOpen} disabled={busy !== null} onClick={() => void run('Opening the logs folder', async () => (await transport.openFolder!(), null), () => '')}>
              Open logs folder
            </Button>
          )}
          <Button
            variant="ghost"
            icon={Bug}
            disabled={busy !== null || !transport}
            title="Checks that errors reach the log: the host fails on purpose and nothing is changed"
            onClick={async () => {
              setBusy('test');
              try {
                await transport!.testError();
              } catch (error) {
                toast({ tone: 'error', title: 'Test error recorded', description: error instanceof Error ? error.message : String(error), error, component: 'diagnostics' });
                setSearch('');
                await refresh();
              } finally {
                setBusy(null);
              }
            }}
          >
            Record a test error
          </Button>
          <Button
            variant="ghost"
            icon={Trash2}
            className="diag-clear"
            disabled={busy !== null || !transport}
            onClick={async () => {
              if (!(await confirm({ title: 'Clear the diagnostic log?', message: 'All log files on this computer are deleted. Export a diagnostic report first if you need it for a support request.', confirmLabel: 'Clear logs', tone: 'danger' }))) return;
              await run('Clearing the logs', async () => {
                const deleted = await transport!.clear();
                logInfo('diagnostics', 'Logs cleared from Settings', { context: { deleted } });
                setSelected(null);
                await refresh();
                return 'cleared';
              }, () => 'Logs cleared');
            }}
          >
            Clear logs
          </Button>
        </div>
        <p className="muted small diag-note">
          Exports are saved only where you choose{services.platform.saveReportFile ? ' (a folder dialog opens)' : ' (as a download)'} and are never sent anywhere. The diagnostic report holds versions, component status, an error summary and the log of the dates below.
        </p>

        <div className="diag-filters">
          <SearchInput value={search} onChange={setSearch} placeholder="Search messages, references, errors" className="grow" />
          <FilterDropdown<LogLevel> label="Severity" options={LOG_LEVELS.map((l) => ({ value: l, label: l, count: levelCounts[l] }))} selected={levels} onChange={setLevels} width={220} />
          <Select<string> value={component} onChange={setComponent} aria-label="Component" options={[{ value: '', label: 'All components' }, ...components.map((c) => ({ value: c, label: c }))]} />
          <label className="diag-date">
            <span>From</span>
            <input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="diag-date">
            <span>To</span>
            <input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="diag-count muted small" aria-live="polite">
          {loading ? 'Loading the log…' : `${formatNumber(keyed.length)} of ${formatNumber(entries.length)} entries`}
          {truncated && ` · only the newest ${formatNumber(TABLE_MAX_ENTRIES)} entries of these dates are shown; exports include up to 50,000`}
          {loadError && <span className="diag-load-error"> · {loadError}</span>}
        </div>
        <div className="diag-table">
          <DataTable
            rows={keyed}
            columns={columns}
            rowKey={(row) => row.key}
            rowHeight={34}
            ariaLabel="Log entries"
            selectedKey={selected}
            onSelect={(row) => setSelected(row.key)}
            rowClassName={(row) => (row.entry.level === 'ERROR' || row.entry.level === 'FATAL' ? 'diag-row-error' : row.entry.level === 'WARNING' ? 'diag-row-warning' : undefined)}
            empty={<div className="empty-inline pad">{loading ? 'Loading…' : entries.length === 0 ? 'No log entries for these dates.' : 'No entry matches the filters.'}</div>}
          />
        </div>
        {current && (
          <div className="diag-details" aria-label="Entry details">
            <div className="diag-details-head">
              <Badge tone={LEVEL_TONE[current.level]}>{current.level}</Badge>
              <span className="mono small">{current.time}</span>
              <span className="mono small">{current.component}</span>
              <span className="muted small">{current.source}</span>
              <span className="mono small">ref {current.correlationId || '—'}</span>
              <Button variant="ghost" size="sm" icon={Copy} onClick={() => void services.platform.copyText(details(current)).then(() => toast({ tone: 'success', title: 'Entry copied' }))}>
                Copy
              </Button>
            </div>
            <p className="diag-details-message">{current.message}</p>
            {current.context && (
              <dl className="diag-context">
                {Object.entries(current.context).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd className="mono small">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {current.exception && (
              <details open>
                <summary>
                  {current.exception.type}: {current.exception.message}
                </summary>
                <pre className="diag-stack">{current.exception.stack || 'No stack trace.'}</pre>
              </details>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
