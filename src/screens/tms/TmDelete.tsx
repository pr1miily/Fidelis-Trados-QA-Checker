import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FolderOpen, Trash, TriangleAlert, XCircle } from 'lucide-react';
import { formatDateTime, formatNumber } from '../../lib/format';
import { makeId } from '../../lib/ids';
import type { TradosProject } from '../../models';
import { services, type TmPair } from '../../services';
import { localStore } from '../../services/local/store';
import type { ProjectTm, TmBackupResult, TmDeleteResult, TmEntry } from '../../services/trados/types';
import { tokensText } from '../../qa/segmentEditing';
import { entryKey } from '../../qa/tmEditing';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { Checkbox, Field, TextInput } from '../../components/FormControls';
import { CatLoader } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { forgetObsolete } from './obsolete';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The folder of the last export or backup, offered again (this session). */
export const lastFolder = { value: '%DOWNLOADS%' };

// ------------------------------------------------------------------------------------------- selection

/** Entries chosen for deletion or export, kept across pages and searches until cleared. */
export function useEntrySelection() {
  const [selected, setSelected] = useState<Map<string, TmEntry>>(() => new Map());
  return useMemo(
    () => ({
      size: selected.size,
      entries: [...selected.values()],
      has: (entry: TmEntry) => selected.has(entryKey(entry)),
      set: (entries: TmEntry[], on: boolean) =>
        setSelected((current) => {
          const next = new Map(current);
          for (const entry of entries) {
            if (on) next.set(entryKey(entry), entry);
            else next.delete(entryKey(entry));
          }
          return next;
        }),
      /** Entries saved or deleted: the selection keeps the saved version and drops the deleted ones. */
      update: (saved: TmEntry[], deleted: string[]) =>
        setSelected((current) => {
          const next = new Map(current);
          for (const key of deleted) next.delete(key);
          for (const entry of saved) if (next.has(entryKey(entry))) next.set(entryKey(entry), entry);
          return next;
        }),
      clear: () => setSelected(new Map()),
    }),
    [selected],
  );
}

export type EntrySelection = ReturnType<typeof useEntrySelection>;

/** Counter and actions for the entries selected: Delete and Export (TMX) open their own confirmations. */
export function SelectionBar({ selection, page, onDelete, onExport, children }: { selection: EntrySelection; page: TmEntry[]; onDelete: () => void; onExport: () => void; children?: React.ReactNode }) {
  const allOnPage = page.length > 0 && page.every(selection.has);
  return (
    <div className="tm-selection" role="toolbar" aria-label="Selected entries">
      <Checkbox ariaLabel="Select every entry on this page" checked={allOnPage} indeterminate={!allOnPage && page.some(selection.has)} onChange={(on) => selection.set(page, on)} label="This page" />
      {children}
      <span className="tm-selection-count small">{selection.size === 0 ? 'No entry selected' : `${formatNumber(selection.size)} selected`}</span>
      {selection.size > 0 && (
        <>
          <Button size="sm" variant="ghost" onClick={selection.clear}>
            Clear selection
          </Button>
          <Button size="sm" onClick={onExport}>
            Export selected (TMX)
          </Button>
          <Button size="sm" variant="danger" icon={Trash} onClick={onDelete}>
            Delete selected…
          </Button>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- history

/** One cleanup operation as the cleanup history keeps it: counts and criteria, never translation text. */
export interface CleanupRecord {
  at: string;
  tm: string;
  tmName: string;
  pair: string;
  operation: 'delete' | 'export';
  method: string;
  criteria: string;
  selected: number;
  deleted: number;
  failed: number;
  kept: number;
  user: string | null;
  backup: { path: string; units: number; verified: boolean } | null;
}

const HISTORY = 'tmCleanupHistory';

export function cleanupHistory(): CleanupRecord[] {
  const list = localStore.read<CleanupRecord[]>(HISTORY, []);
  return Array.isArray(list) ? list : [];
}

function recordCleanup(record: CleanupRecord) {
  localStore.write(HISTORY, [record, ...cleanupHistory()].slice(0, 500));
}

// ------------------------------------------------------------------------------------------- dialogs

export interface DeleteRequest {
  entries: TmEntry[];
  /** How the entries were found: "Search results", "Duplicates", "Browse", "Entry". */
  method: string;
  /** What they were found by, in words. */
  criteria: string;
}

interface TmJob {
  tm: ProjectTm | undefined;
  tmId: string;
  name: string;
  entries: TmEntry[];
  blocked: string | null;
  status: 'waiting' | 'backup' | 'deleting' | 'done' | 'failed' | 'skipped';
  done: number;
  backup?: TmBackupResult;
  result?: TmDeleteResult;
  error?: string;
}

const stamp = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}${String(date.getSeconds()).padStart(2, '0')}`;
const fileName = (tm: string, pair: TmPair, what: string) => `${tm} ${what} ${pair.source}-${pair.target} ${stamp(new Date())}.tmx`.replace(/[<>:"/\\|?*]+/g, '-');

/**
 * Delete entries: what is deleted (the count, each TM, the criteria, a preview), an optional TMX backup made first and
 * verified (no deletion without it once asked for), a warning that it cannot be undone and an explicit confirmation.
 * Then per TM: the backup, the deletion in batches with progress and Cancel, and the results (deleted, kept because
 * changed since listed, already gone, failed with the reasons). Every operation goes to the cleanup history.
 */
export function TmDeleteDialog({ project, pair, tms, request, onClose, onDeleted }: { project: TradosProject; pair: TmPair; tms: ProjectTm[]; request: DeleteRequest; onClose: () => void; onDeleted: (keys: string[]) => void }) {
  const toast = useAppStore((s) => s.toast);
  const groups = useMemo(() => {
    const byTm = new Map<string, TmEntry[]>();
    for (const entry of request.entries) byTm.set(entry.tm, [...(byTm.get(entry.tm) ?? []), entry]);
    return [...byTm].map(([tmId, entries]): TmJob => {
      const tm = tms.find((t) => t.id === tmId);
      return { tm, tmId, name: tm?.name ?? entries[0].tmName, entries, blocked: !tm ? 'it is no longer in the project list' : (tm.notDeletable ?? null), status: 'waiting', done: 0 };
    });
  }, [request, tms]);
  const [jobs, setJobs] = useState<TmJob[] | null>(null);
  const [backup, setBackup] = useState(true);
  const [folder, setFolder] = useState(lastFolder.value);
  const [understood, setUnderstood] = useState(false);
  const operation = useRef<string | null>(null);
  const cancelled = useRef(false);
  const deletable = groups.filter((g) => !g.blocked);
  const count = deletable.reduce((n, g) => n + g.entries.length, 0);
  const running = jobs?.some((j) => j.status === 'waiting' || j.status === 'backup' || j.status === 'deleting') ?? false;
  const update = (tmId: string, patch: Partial<TmJob>) => setJobs((js) => js?.map((j) => (j.tmId === tmId ? { ...j, ...patch } : j)) ?? js);

  const run = async () => {
    const list = deletable.map((g) => ({ ...g }));
    setJobs(list);
    cancelled.current = false;
    const deletedKeys: string[] = [];
    for (const job of list) {
      if (cancelled.current) {
        update(job.tmId, { status: 'skipped' });
        continue;
      }
      let saved: TmBackupResult | undefined;
      if (backup) {
        update(job.tmId, { status: 'backup' });
        try {
          saved = await services.translationMemories!.backup(project, pair, job.tmId, job.entries, folder, fileName(job.name, pair, 'backup'));
          update(job.tmId, { backup: saved });
        } catch (error) {
          update(job.tmId, { status: 'failed', error: `The backup failed, so nothing was deleted: ${messageOf(error)}` });
          continue;
        }
        if (!saved.verified) {
          update(job.tmId, { status: 'failed', error: `The backup holds ${saved.units} of the ${saved.found} entries still in the TM, so nothing was deleted.` });
          continue;
        }
      }
      update(job.tmId, { status: 'deleting' });
      operation.current = makeId('tmdel');
      try {
        const result = await services.translationMemories!.delete(project, pair, job.tmId, job.entries, operation.current, (p) => update(job.tmId, { done: p.processed }));
        const ok = new Set(result.results.filter((r) => r.outcome === 'deleted').map((r) => `${r.id}\u0000${r.guid}`));
        deletedKeys.push(...job.entries.filter((e) => ok.has(`${e.id}\u0000${e.guid}`)).map(entryKey));
        update(job.tmId, { status: 'done', result, done: job.entries.length });
        recordCleanup({
          at: new Date().toISOString(),
          tm: job.tmId,
          tmName: job.name,
          pair: `${pair.source} → ${pair.target}`,
          operation: 'delete',
          method: request.method,
          criteria: request.criteria,
          selected: job.entries.length,
          deleted: result.deleted,
          failed: result.results.filter((r) => r.outcome === 'failed' || r.outcome === 'skipped').length,
          kept: result.results.filter((r) => r.outcome === 'changed').length,
          user: result.user,
          backup: saved ? { path: saved.path, units: saved.units, verified: saved.verified } : null,
        });
      } catch (error) {
        update(job.tmId, { status: 'failed', error: messageOf(error) });
      } finally {
        operation.current = null;
      }
    }
    if (deletedKeys.length > 0) {
      forgetObsolete(deletedKeys);
      onDeleted(deletedKeys);
      toast({ tone: 'success', title: `${formatNumber(deletedKeys.length)} ${deletedKeys.length === 1 ? 'entry' : 'entries'} deleted`, description: 'Read back from the translation memory.' });
    }
  };

  const cancel = () => {
    cancelled.current = true;
    if (operation.current) void services.translationMemories!.cancelExport(operation.current);
  };

  const pick = async () => {
    const chosen = await services.platform.pickFolder?.(folder);
    if (chosen) setFolder((lastFolder.value = chosen));
  };

  return (
    <Modal
      open
      title={count === 1 ? 'Delete entry' : `Delete ${formatNumber(count)} entries`}
      description={`${deletable.map((g) => g.name).join(', ') || 'No translation memory'} · ${pair.source} → ${pair.target}`}
      onClose={() => !running && onClose()}
      width={760}
      footer={
        jobs ? (
          running ? (
            <Button icon={XCircle} onClick={cancel}>
              Cancel
            </Button>
          ) : (
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          )
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="danger" icon={Trash} onClick={() => void run()} disabled={count === 0 || !understood || (backup && !folder.trim())}>
              {count === 1 ? 'Delete entry' : `Delete ${formatNumber(count)} entries`}
            </Button>
          </>
        )
      }
    >
      {jobs ? (
        <ul className="tm-jobs">
          {jobs.map((job) => {
            const outcome = (o: string) => job.result?.results.filter((r) => r.outcome === o) ?? [];
            const failed = [...outcome('failed'), ...outcome('skipped')];
            return (
              <li key={job.tmId}>
                <div className="tm-job-head">
                  {job.status === 'backup' || job.status === 'deleting' ? <CatLoader label="Working" size={22} className="tb-cat-inline" /> : job.status === 'done' ? <CheckCircle2 size={16} aria-hidden className="text-success" /> : job.status === 'failed' ? <TriangleAlert size={16} aria-hidden className="text-error" /> : null}
                  <strong>{job.name}</strong>
                  <span className="tm-job-state small">
                    {job.status === 'waiting'
                      ? 'Waiting'
                      : job.status === 'backup'
                        ? 'Backing up the entries'
                        : job.status === 'deleting'
                          ? `Deleting · ${formatNumber(job.done)} of ${formatNumber(job.entries.length)} checked`
                          : job.status === 'skipped'
                            ? 'Not started (cancelled)'
                            : job.status === 'failed'
                              ? 'Not deleted'
                              : `${formatNumber(job.result!.deleted)} of ${formatNumber(job.entries.length)} deleted`}
                  </span>
                </div>
                {job.status === 'deleting' && <progress className="tm-progress" max={job.entries.length} value={job.done} aria-label={`Deletion in ${job.name}`} />}
                {job.backup && (
                  <span className="tm-job-path small">
                    Backup: {job.backup.path} · {formatNumber(job.backup.units)} entries · {job.backup.verified ? 'verified' : 'not verified'}{' '}
                    <button type="button" className="link-btn" onClick={() => void services.platform.revealInFolder(job.backup!.path).catch(() => undefined)}>
                      Show in folder
                    </button>
                  </span>
                )}
                {job.error && <p className="inline-note is-warning">{job.error}</p>}
                {job.result && (
                  <ul className="tm-outcomes small">
                    {outcome('changed').length > 0 && <li>{formatNumber(outcome('changed').length)} kept: changed since they were listed (list them again to review them).</li>}
                    {outcome('gone').length > 0 && <li>{formatNumber(outcome('gone').length)} were no longer in the translation memory.</li>}
                    {failed.length > 0 && (
                      <li className="is-danger">
                        {formatNumber(failed.length)} not deleted: {[...new Set(failed.map((f) => f.message))].slice(0, 3).join(' · ')}
                      </li>
                    )}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="form-stack">
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>Deleted entries are removed from the translation memory itself and cannot be undone in Fidelis or Trados. Only a TMX backup lets you import them again.</span>
          </p>
          <dl className="tb-fields tm-details">
            <div>
              <dt>Found by</dt>
              <dd>
                {request.method}: {request.criteria}
              </dd>
            </div>
            {groups.map((g) => (
              <div key={g.tmId}>
                <dt>{g.name}</dt>
                <dd>{g.blocked ? <span className="text-error">{formatNumber(g.entries.length)} not deletable: {g.blocked}.</span> : `${formatNumber(g.entries.length)} ${g.entries.length === 1 ? 'entry' : 'entries'}`}</dd>
              </div>
            ))}
          </dl>
          <div className="tm-preview" aria-label="Entries to delete">
            {request.entries.slice(0, 50).map((e) => (
              <div key={entryKey(e)} className="tm-preview-row">
                <span lang={pair.source}>{tokensText(e.source)}</span>
                <span lang={pair.target}>{tokensText(e.target)}</span>
                <span className="muted small">{e.changed ? formatDateTime(e.changed) : ''}</span>
              </div>
            ))}
            {request.entries.length > 50 && <p className="muted small">and {formatNumber(request.entries.length - 50)} more.</p>}
          </div>
          <Checkbox label="Export the entries to a TMX backup first (deletion starts only once the backup is verified)" checked={backup} onChange={setBackup} />
          {backup && (
            <Field label="Backup folder" help="%DOWNLOADS% is your Downloads folder. One TMX file per translation memory, named with the date and time.">
              <div className="tb-row">
                <TextInput aria-label="Backup folder" className="tm-folder" value={folder} onChange={(e) => setFolder((lastFolder.value = e.target.value))} />
                {services.platform.pickFolder && (
                  <Button size="sm" icon={FolderOpen} onClick={() => void pick()}>
                    Browse
                  </Button>
                )}
              </div>
            </Field>
          )}
          <Checkbox label={`I understand that ${formatNumber(count)} ${count === 1 ? 'entry is' : 'entries are'} deleted permanently from ${deletable.map((g) => g.name).join(', ')}.`} checked={understood} onChange={setUnderstood} disabled={count === 0} />
          <p className="muted small">Each entry is read again first and deleted only if it is still as it was listed; an entry changed since is kept.</p>
        </div>
      )}
    </Modal>
  );
}

/** Export selected entries: Trados' TMX export of exactly those entries, one verified file per TM. */
export function TmExportSelectedDialog({ project, pair, entries, onClose }: { project: TradosProject; pair: TmPair; entries: TmEntry[]; onClose: () => void }) {
  const [folder, setFolder] = useState(lastFolder.value);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<{ name: string; result?: TmBackupResult; error?: string }[] | null>(null);
  const byTm = useMemo(() => {
    const map = new Map<string, TmEntry[]>();
    for (const e of entries) map.set(e.tm, [...(map.get(e.tm) ?? []), e]);
    return [...map];
  }, [entries]);

  const run = async () => {
    setRunning(true);
    const out: { name: string; result?: TmBackupResult; error?: string }[] = [];
    for (const [tm, list] of byTm) {
      const name = list[0].tmName;
      try {
        const result = await services.translationMemories!.backup(project, pair, tm, list, folder, fileName(name, pair, 'selection'));
        out.push({ name, result });
        recordCleanup({ at: new Date().toISOString(), tm, tmName: name, pair: `${pair.source} → ${pair.target}`, operation: 'export', method: 'Selected entries', criteria: `${list.length} selected`, selected: list.length, deleted: 0, failed: 0, kept: 0, user: null, backup: { path: result.path, units: result.units, verified: result.verified } });
      } catch (error) {
        out.push({ name, error: messageOf(error) });
      }
    }
    setResults(out);
    setRunning(false);
  };

  return (
    <Modal
      open
      title={`Export ${formatNumber(entries.length)} selected ${entries.length === 1 ? 'entry' : 'entries'}`}
      description="TMX written by Trados' own export: exactly these entries, one file per translation memory."
      onClose={() => !running && onClose()}
      width={640}
      footer={
        results ? (
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={() => void run()} loading={running} disabled={!folder.trim()}>
              Export
            </Button>
          </>
        )
      }
    >
      {results ? (
        <ul className="tm-jobs">
          {results.map((r) => (
            <li key={r.name}>
              <div className="tm-job-head">
                <strong>{r.name}</strong>
                <span className="tm-job-state small">{r.error ? 'Failed' : `${formatNumber(r.result!.units)} entries · ${r.result!.verified ? 'verified' : 'not verified'}`}</span>
              </div>
              {r.error && <p className="inline-note is-warning">{r.error}</p>}
              {r.result && (
                <span className="tm-job-path small">
                  {r.result.path}{' '}
                  <button type="button" className="link-btn" onClick={() => void services.platform.revealInFolder(r.result!.path).catch(() => undefined)}>
                    Show in folder
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Field label="Destination folder" help="%DOWNLOADS% is your Downloads folder. Files are named with the date and time and never replace another file.">
          <TextInput aria-label="Destination folder" className="tm-folder" value={folder} onChange={(e) => setFolder((lastFolder.value = e.target.value))} />
        </Field>
      )}
    </Modal>
  );
}
