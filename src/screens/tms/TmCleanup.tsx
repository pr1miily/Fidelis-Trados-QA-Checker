import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, History, ListChecks, Search, TriangleAlert, XCircle } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatDate, formatDateTime, formatNumber } from '../../lib/format';
import { makeId } from '../../lib/ids';
import type { TradosProject } from '../../models';
import { services, type TmPair } from '../../services';
import type { ProjectTm, TmDuplicates, TmEntry } from '../../services/trados/types';
import { tokensText } from '../../qa/segmentEditing';
import { classifyGroup, GROUP_LABEL, wordDiff, type GroupKind } from '../../qa/tmCleanup';
import { entryKey } from '../../qa/tmEditing';
import { Badge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { Checkbox, SegmentedControl, Select } from '../../components/FormControls';
import { Card, CatLoader, EmptyState } from '../../components/Layout';
import { pageNumbers } from '../termbases/entryStore';
import { cleanupHistory, SelectionBar, TmDeleteDialog, TmExportSelectedDialog, useEntrySelection, type DeleteRequest, type EntrySelection } from './TmDelete';
import { TmBrowsePanel } from './TmBrowse';
import { obsoleteKey, obsoleteMarks, useObsoleteMarks } from './obsolete';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
type Method = 'duplicates' | 'old' | 'obsolete' | 'history';
const GROUPS_PER_PAGE = 20;

/**
 * TM Cleanup: find entries to remove (duplicate candidates, old entries by date, use or field, entries confirmed
 * obsolete), review them, select the ones to remove and delete them through the delete flow (preview, verified
 * backup, confirmation, results). Nothing is selected or deleted by Fidelis on its own.
 */
export function TmCleanupPanel({ project, pair, tms }: { project: TradosProject; pair: TmPair; tms: ProjectTm[] }) {
  const [method, setMethod] = useState<Method>('duplicates');
  return (
    <div className="tm-search">
      <div className="tm-cleanup-head">
        <SegmentedControl
          size="sm"
          ariaLabel="Cleanup method"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'duplicates', label: 'Duplicates' },
            { value: 'old', label: 'Old or outdated' },
            { value: 'obsolete', label: 'Confirmed obsolete' },
            { value: 'history', label: 'Cleanup history' },
          ]}
        />
        <span className="muted small">Select the Translation Memory · choose a method · review · select entries · preview and confirm · review the results.</span>
      </div>
      {/* Each method keeps what it found while another is shown. */}
      <div className="tm-method" hidden={method !== 'duplicates'}>
        <DuplicatesView project={project} pair={pair} tms={tms} />
      </div>
      <div className="tm-method" hidden={method !== 'old'}>
        <TmBrowsePanel project={project} pair={pair} tms={tms} cleanup />
      </div>
      <div className="tm-method" hidden={method !== 'obsolete'}>
        {method === 'obsolete' && <ObsoleteView project={project} pair={pair} tms={tms} />}
      </div>
      <div className="tm-method" hidden={method !== 'history'}>
        {method === 'history' && <HistoryView />}
      </div>
    </div>
  );
}

/** A text with the words the other text does not have highlighted. */
function Diff({ text, other, lang }: { text: string; other: string | null; lang: string }) {
  if (other === null || other === text) return <span lang={lang}>{text}</span>;
  return (
    <span lang={lang}>
      {wordDiff(text, other).map((w, i) => (w.changed ? <mark key={i} className="tm-diff">{w.word}</mark> : <span key={i}>{w.word}</span>))}
    </span>
  );
}

function DuplicatesView({ project, pair, tms }: { project: TradosProject; pair: TmPair; tms: ProjectTm[] }) {
  const [tmId, setTmId] = useState(tms[0]?.id ?? '');
  const [near, setNear] = useState(false);
  const [found, setFound] = useState<(TmDuplicates & { tm: string; near: boolean }) | null>(null);
  const [running, setRunning] = useState<{ id: string; read: number; found: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<GroupKind | 'all'>('all');
  const [page, setPage] = useState(0);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const [exporting, setExporting] = useState(false);
  const selection = useEntrySelection();
  const marks = useObsoleteMarks();
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);
  useEffect(() => {
    if (!tms.some((t) => t.id === tmId)) setTmId(tms[0]?.id ?? '');
  }, [tms, tmId]);

  const run = async () => {
    const id = makeId('tmdup');
    setRunning({ id, read: 0, found: 0 });
    setError(null);
    try {
      const result = await services.translationMemories!.duplicates(project, pair, tmId, near, id, (p) => live.current && setRunning((r) => (r ? { ...r, read: p.processed, found: p.exported } : r)));
      if (!live.current) return;
      setFound({ ...result, tm: tmId, near });
      setPage(0);
      selection.clear();
    } catch (e) {
      if (live.current) setError(messageOf(e));
    } finally {
      if (live.current) setRunning(null);
    }
  };

  const groups = useMemo(() => (found?.groups ?? []).map((g) => ({ entries: g.entries, ...classifyGroup(g.entries) })), [found]);
  const shown = groups.filter((g) => kind === 'all' || g.kind === kind);
  const pages = Math.max(1, Math.ceil(shown.length / GROUPS_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * GROUPS_PER_PAGE, (current + 1) * GROUPS_PER_PAGE);
  const count = (k: GroupKind) => groups.filter((g) => g.kind === k).length;
  const tm = tms.find((t) => t.id === tmId);

  const removed = (keys: string[]) => {
    const gone = new Set(keys);
    // A group left with one entry is no longer a duplicate group.
    setFound((f) => (f ? { ...f, groups: f.groups.map((g) => ({ entries: g.entries.filter((e) => !gone.has(entryKey(e))) })).filter((g) => g.entries.length > 1) } : f));
    selection.update([], keys);
  };

  return (
    <>
      <div className="tb-toolbar tm-toolbar">
        <Select aria-label="Translation memory" className="tb-select" value={tmId} onChange={setTmId} options={tms.map((t) => ({ value: t.id, label: t.name }))} />
        <Checkbox label="Also near-identical sources (reads every entry: slower on a large TM)" checked={near} onChange={setNear} />
        {running ? (
          <span className="tm-gathering small">
            <CatLoader label="Looking for duplicates" size={22} className="tb-cat-inline" />
            {formatNumber(running.found)} candidates{running.read > 0 ? ` · ${formatNumber(running.read)} entries read` : ''}
            <IconButton icon={XCircle} size="sm" label="Stop" onClick={() => void services.translationMemories!.cancelExport(running.id)} />
          </span>
        ) : (
          <Button variant="primary" icon={Search} onClick={() => void run()} disabled={!tm}>
            Find duplicates
          </Button>
        )}
      </div>
      <p className="muted small tm-filters-intro">
        Trados' duplicate search finds entries with the same source; Fidelis then compares their translations and fields. Different translations of one source may be intentional: nothing is selected for you.
      </p>
      {error && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>The duplicates could not be found: {error}</span>
        </p>
      )}
      {found && (found.limited || found.cancelled) && (
        <p className="inline-note tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>{found.cancelled ? 'Stopped: the groups found until then are shown.' : 'The first 5,000 candidates are shown: delete or review them, then search again for the rest.'}</span>
        </p>
      )}
      {found && groups.length > 0 && (
        <>
          <div className="tb-toolbar">
            <SegmentedControl
              size="sm"
              ariaLabel="Kind of group"
              value={kind}
              onChange={(k) => (setKind(k), setPage(0))}
              options={[
                { value: 'all', label: `All (${groups.length})` },
                { value: 'exact', label: `Exact duplicates (${count('exact')})` },
                { value: 'translations', label: `Different translations (${count('translations')})` },
                // Trados' own duplicate search also groups sources that differ in case or tags.
                ...(count('near') > 0 ? [{ value: 'near' as const, label: `Near-identical (${count('near')})` }] : []),
              ]}
            />
          </div>
          <SelectionBar selection={selection} page={visible.flatMap((g) => g.entries)} onDelete={() => setDeleting({ entries: selection.entries, method: 'Duplicates', criteria: `duplicate candidates of ${tm?.name ?? 'the TM'}${found.near ? ', near-identical sources included' : ''}` })} onExport={() => setExporting(true)} />
        </>
      )}
      <div className="tm-groups">
        {!found ? (
          running ? (
            <CatLoader label="Looking for duplicates" />
          ) : (
            <EmptyState compact icon={Copy} title="Find duplicate candidates" description="Choose a translation memory and press Find duplicates." />
          )
        ) : groups.length === 0 ? (
          <EmptyState compact icon={ListChecks} title="No duplicates found" description={found.near ? 'No two entries have the same or a near-identical source.' : 'No two entries have the same source.'} />
        ) : (
          visible.map((group, g) => <DuplicateGroup key={entryKey(group.entries[0])} group={group} index={current * GROUPS_PER_PAGE + g} pair={pair} selection={selection} marks={marks} />)
        )}
      </div>
      {shown.length > GROUPS_PER_PAGE && (
        <div className="tb-pager">
          <span className="muted small">
            Groups {formatNumber(current * GROUPS_PER_PAGE + 1)}–{formatNumber(Math.min((current + 1) * GROUPS_PER_PAGE, shown.length))} of {formatNumber(shown.length)}
          </span>
          <nav className="tb-pages" aria-label="Pages">
            <IconButton icon={ChevronLeft} label="Previous page" size="sm" onClick={() => setPage(current - 1)} disabled={current === 0} />
            {pageNumbers(current, pages).map((p, i) =>
              p === null ? (
                <span key={`gap-${i}`} className="tb-page-gap muted">
                  …
                </span>
              ) : (
                <button key={p} type="button" className={cx('tb-page', p === current && 'is-current')} aria-current={p === current ? 'page' : undefined} onClick={() => setPage(p)}>
                  {p + 1}
                </button>
              ),
            )}
            <IconButton icon={ChevronRight} label="Next page" size="sm" onClick={() => setPage(current + 1)} disabled={current >= pages - 1} />
          </nav>
        </div>
      )}
      {deleting && <TmDeleteDialog project={project} pair={pair} tms={tms} request={deleting} onClose={() => setDeleting(null)} onDeleted={removed} />}
      {exporting && <TmExportSelectedDialog project={project} pair={pair} entries={selection.entries} onClose={() => setExporting(false)} />}
    </>
  );
}

/** One group: its kind, each entry with what sets it apart from the first, and group-level selection helpers. */
function DuplicateGroup({ group, index, pair, selection, marks }: { group: ReturnType<typeof classifyGroup> & { entries: TmEntry[] }; index: number; pair: TmPair; selection: EntrySelection; marks: Set<string> }) {
  const first = group.entries[0];
  const newest = group.entries[group.notes.findIndex((n) => n.newest)] ?? first;
  const copies = group.entries.filter((_, i) => group.notes[i].copyOf !== null);
  return (
    <Card className="tm-group" title={`${index + 1}. ${GROUP_LABEL[group.kind]}`} subtitle={`${group.entries.length} entries`}
      actions={
        <>
          {copies.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => selection.set(copies, true)} title="Selects the entries that copy one listed before them; the first of each stays">
              Select the copies
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => (selection.set(group.entries, true), selection.set([newest], false))} title="Keeps the entry changed last and selects the others">
            Keep the newest, select the others
          </Button>
        </>
      }
    >
      <table className="tm-group-table">
        <thead>
          <tr>
            <th aria-label="Select" />
            <th>#</th>
            <th>Source · {pair.source}</th>
            <th>Translation · {pair.target}</th>
            <th>Changed</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {group.entries.map((e, i) => {
            const note = group.notes[i];
            return (
              <tr key={entryKey(e)} className={cx(selection.has(e) && 'is-selected')}>
                <td>
                  <Checkbox ariaLabel={`Select entry ${i + 1}`} checked={selection.has(e)} onChange={(on) => selection.set([e], on)} />
                </td>
                <td className="num muted">{i + 1}</td>
                <td>
                  <Diff text={tokensText(e.source)} other={i === 0 ? null : tokensText(first.source)} lang={pair.source} />
                </td>
                <td>
                  <Diff text={tokensText(e.target)} other={i === 0 ? null : tokensText(first.target)} lang={pair.target} />
                </td>
                <td className="small muted">
                  {e.changed ? formatDate(e.changed) : '—'}
                  {e.useCount > 0 ? ` · used ${formatNumber(e.useCount)}×` : ''}
                </td>
                <td className="tm-notes">
                  {note.copyOf !== null && <Badge tone="info">Copy of #{note.copyOf + 1}</Badge>}
                  {note.fieldsDiffer && <Badge tone="warning" title={e.fields.map((f) => `${f.name}: ${f.values.join(', ')}`).join(' · ') || 'No fields'}>Fields differ</Badge>}
                  {note.newest && group.entries.length > 1 && <Badge tone="success">Newest</Badge>}
                  {note.olderTranslation && <Badge title="The same source has another translation changed later: this one may be outdated">Potentially outdated</Badge>}
                  {marks.has(obsoleteKey(e)) && <Badge tone="warning">Confirmed obsolete</Badge>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/** Entries the user marked confirmed obsolete, read again from their TMs (a mark of an entry no longer there is listed apart). */
function ObsoleteView({ project, pair, tms }: { project: TradosProject; pair: TmPair; tms: ProjectTm[] }) {
  const [entries, setEntries] = useState<TmEntry[] | null>(null);
  const [missing, setMissing] = useState(0);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const [exporting, setExporting] = useState(false);
  const selection = useEntrySelection();
  const read = async () => {
    const marks = obsoleteMarks().filter((m) => tms.some((t) => t.id === m.tm));
    const found: TmEntry[] = [];
    let gone = 0;
    for (const m of marks) {
      try {
        found.push(await services.translationMemories!.get(project, pair, { tm: m.tm, id: m.id, guid: m.guid } as TmEntry));
      } catch {
        gone++;
      }
    }
    setEntries(found);
    setMissing(gone);
  };
  useEffect(() => {
    void read();
    // Read once when shown; again after a deletion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!entries) return <CatLoader label="Reading the entries marked obsolete" />;
  return (
    <>
      <p className="muted small tm-filters-intro">Entries you marked “Confirmed obsolete” on an entry's details. The mark is yours, on this computer; the translation memory is not changed until you delete them.</p>
      {missing > 0 && <p className="inline-note tb-note">{formatNumber(missing)} marked entries are no longer in their translation memory or could not be read.</p>}
      {entries.length === 0 ? (
        <EmptyState compact icon={ListChecks} title="No entry marked obsolete" description="Open an entry in Search or Browse and tick Confirmed obsolete." />
      ) : (
        <>
          <SelectionBar selection={selection} page={entries} onDelete={() => setDeleting({ entries: selection.entries, method: 'Confirmed obsolete', criteria: 'entries you marked confirmed obsolete' })} onExport={() => setExporting(true)} />
          <div className="tm-preview">
            {entries.map((e) => (
              <label key={entryKey(e)} className="tm-preview-row is-pickable">
                <Checkbox ariaLabel="Select this entry" checked={selection.has(e)} onChange={(on) => selection.set([e], on)} />
                <span lang={pair.source}>{tokensText(e.source)}</span>
                <span lang={pair.target}>{tokensText(e.target)}</span>
                <span className="muted small">
                  {e.tmName} · {e.changed ? formatDate(e.changed) : ''}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {deleting && <TmDeleteDialog project={project} pair={pair} tms={tms} request={deleting} onClose={() => setDeleting(null)} onDeleted={(keys) => (selection.update([], keys), void read())} />}
      {exporting && <TmExportSelectedDialog project={project} pair={pair} entries={selection.entries} onClose={() => setExporting(false)} />}
    </>
  );
}

/** The cleanup history of this computer: every deletion and selected-entry export, with counts, criteria and backup. */
function HistoryView() {
  const records = cleanupHistory();
  if (records.length === 0) return <EmptyState compact icon={History} title="No cleanup yet" description="Deletions and exports of selected entries are recorded here." />;
  return (
    <table className="tm-group-table tm-history">
      <thead>
        <tr>
          <th>When</th>
          <th>Translation memory</th>
          <th>Operation</th>
          <th>Criteria</th>
          <th>Selected</th>
          <th>Deleted</th>
          <th>Kept / failed</th>
          <th>Backup</th>
          <th>User</th>
        </tr>
      </thead>
      <tbody>
        {records.map((r, i) => (
          <tr key={`${r.at}-${i}`}>
            <td className="small">{formatDateTime(r.at)}</td>
            <td>
              {r.tmName}
              <span className="muted small"> · {r.pair}</span>
            </td>
            <td className="small">
              {r.operation === 'delete' ? 'Delete' : 'Export'} · {r.method}
            </td>
            <td className="small">{r.criteria}</td>
            <td className="num">{formatNumber(r.selected)}</td>
            <td className="num">{formatNumber(r.deleted)}</td>
            <td className="num">
              {formatNumber(r.kept)} / {formatNumber(r.failed)}
            </td>
            <td className="small">{r.backup ? `${r.backup.path} (${formatNumber(r.backup.units)}, ${r.backup.verified ? 'verified' : 'not verified'})` : '—'}</td>
            <td className="small">{r.user ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
