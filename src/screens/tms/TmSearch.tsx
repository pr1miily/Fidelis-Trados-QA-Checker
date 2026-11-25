import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Database, Pencil, Search, Trash, TriangleAlert } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatDateTime, formatNumber } from '../../lib/format';
import type { TradosProject } from '../../models';
import { services, type TmPair } from '../../services';
import type { ProjectTm, TmEntry, TmFieldChange, TmFieldDefinition, TmSearchResult, TmSearchScope, TradosToken } from '../../services/trados/types';
import { parseEditable, toEditable, tokensText, type EditableTarget } from '../../qa/segmentEditing';
import { entryKey, fieldChanges, fieldDraft, withTexts } from '../../qa/tmEditing';
import { useAppStore } from '../../state/appStore';
import { Badge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { Checkbox, Field, SearchInput, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { pageNumbers } from '../termbases/entryStore';
import { SelectionBar, TmDeleteDialog, TmExportSelectedDialog, useEntrySelection, type DeleteRequest } from './TmDelete';
import { markObsolete, obsoleteKey, useObsoleteMarks } from './obsolete';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const PAGE_SIZES = [25, 50, 100];
const MIN_SCORES = [30, 50, 70, 85, 100];
const pairLabel = (pair: TmPair) => `${pair.source} → ${pair.target}`;
const text = (tokens: TradosToken[]) => tokensText(tokens);
const scoreTone = (entry: TmEntry) => (entry.kind === 'match' && entry.score >= 100 ? 'success' : entry.kind === 'match' && entry.score >= 85 ? 'info' : 'neutral');

/**
 * Search Translation Memories: a word, a phrase or a whole segment in the source (Trados' segment match and
 * concordance search) or the target, in the TMs given, with the results in pages and the selected entry beside them,
 * where it is reviewed, copied and edited. The same panel on the Translation Memories screen and in the Translation
 * context (compact: the entry below the list).
 */
export function TmSearchPanel({
  project,
  pair,
  tms,
  request,
  compact,
}: {
  project: TradosProject;
  pair: TmPair;
  /** The TMs searched (the ones selected that can be searched). */
  tms: ProjectTm[];
  /** Searched at once whenever its key changes (the Translation context's segment). */
  request?: { text: string; key: string };
  compact?: boolean;
}) {
  const [query, setQuery] = useState(request?.text ?? '');
  const [scope, setScope] = useState<TmSearchScope>('source');
  const [minScore, setMinScore] = useState(70);
  const [result, setResult] = useState<(TmSearchResult & { text: string }) | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [full, setFull] = useState(false);
  const panel = usePanelWidth('fidelis.tmEntryWidth', 420);
  const splitRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const selection = useEntrySelection();
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const [exportingSelection, setExportingSelection] = useState(false);
  // Searches already made, shown again at once (same TMs, text, scope and minimum); dropped after a save.
  const cache = useRef(new Map<string, TmSearchResult>());
  const tmIds = tms.map((t) => t.id);

  const search = async (value: string, again = false) => {
    const searched = value.trim();
    if (!searched || tms.length === 0 || !services.translationMemories) return;
    const key = [pair.source, pair.target, tmIds.join(','), scope, minScore, searched].join('\u0000');
    const cached = cache.current.get(key);
    if (cached && !again) {
      setResult({ ...cached, text: searched });
      setError(null);
      setPage(0);
      return;
    }
    const mine = ++seq.current;
    setSearching(true);
    setError(null);
    try {
      const found = await services.translationMemories.search(project, pair, tmIds, searched, scope, minScore);
      if (mine !== seq.current) return;
      cache.current.set(key, found);
      setResult({ ...found, text: searched });
      setPage(0);
      setSelectedKey(found.entries[0] ? entryKey(found.entries[0]) : null);
    } catch (e) {
      if (mine === seq.current) setError(messageOf(e));
    } finally {
      if (mine === seq.current) setSearching(false);
    }
  };

  // The TMs or languages changed: earlier results are of other TMs.
  useEffect(() => {
    cache.current.clear();
    setResult(null);
    setError(null);
  }, [pair.source, pair.target, tmIds.join(',')]);

  // From the Translation context: the segment's source, searched at once.
  useEffect(() => {
    if (!request) return;
    setQuery(request.text);
    void search(request.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.key, tmIds.join(',')]);

  const entries = result?.entries ?? [];
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const rows = entries.slice(current * pageSize, (current + 1) * pageSize);
  const selected = entries.find((e) => entryKey(e) === selectedKey) ?? rows[0] ?? null;
  const nameOf = (id: string) => tms.find((t) => t.id === id)?.name ?? id;

  /** A saved entry replaces the one shown; an alternative is listed after it. Other searches are made again. */
  const saved = (original: TmEntry, entry: TmEntry, added: boolean) => {
    cache.current.clear();
    setResult((r) => {
      if (!r) return r;
      const at = r.entries.findIndex((e) => entryKey(e) === entryKey(original));
      const next = [...r.entries];
      const shown = { ...entry, score: original.score, kind: original.kind };
      if (added) next.splice(at + 1, 0, shown);
      else if (at >= 0) next[at] = shown;
      return { ...r, entries: next };
    });
    setSelectedKey(entryKey(entry));
    selection.update([entry], []);
  };

  /** Deleted entries leave the results, the selection and the searches kept. */
  const deleted = (keys: string[]) => {
    cache.current.clear();
    const gone = new Set(keys);
    setResult((r) => (r ? { ...r, entries: r.entries.filter((e) => !gone.has(entryKey(e))) } : r));
    selection.update([], keys);
  };

  const columns: Column<TmEntry>[] = [
    { id: 'pick', header: '', width: '36px', cell: (e) => <Checkbox ariaLabel="Select this entry" checked={selection.has(e)} onChange={(on) => selection.set([e], on)} /> },
    {
      id: 'score',
      header: 'Match',
      width: '76px',
      cell: (e) => (
        <Badge tone={scoreTone(e)} title={e.kind === 'concordance' ? 'Concordance: the text was found in this entry' : 'Segment match'}>
          {`${e.score}%`}
        </Badge>
      ),
    },
    { id: 'source', header: `Source · ${pair.source}`, width: 'minmax(180px, 1fr)', cell: (e) => <span className={cx('tm-text', !full && 'is-clamped')} lang={pair.source}>{text(e.source)}</span> },
    { id: 'target', header: `Target · ${pair.target}`, width: 'minmax(180px, 1fr)', cell: (e) => <span className={cx('tm-text', !full && 'is-clamped')} lang={pair.target}>{text(e.target)}</span> },
    ...(tms.length > 1 ? [{ id: 'tm', header: 'Translation memory', width: 'minmax(120px, 0.5fr)', hideBelow: 760, cell: (e: TmEntry) => <span className="small muted">{e.tmName}</span> }] : []),
  ];

  return (
    <div className={cx('tm-search', compact && 'is-compact')}>
      <form
        className="tb-toolbar tm-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          void search(query, query.trim() === result?.text);
        }}
      >
        <div className="tb-search">
          <SearchInput value={query} onChange={setQuery} placeholder="A word, a phrase or a whole segment" ariaLabel="Search Translation Memories" />
          <Button type="submit" variant="primary" icon={Search} disabled={!query.trim() || tms.length === 0} loading={searching}>
            Search
          </Button>
        </div>
        <SegmentedControl size="sm" ariaLabel="Search in" value={scope} onChange={setScope} options={[{ value: 'source', label: `Source (${pair.source})` }, { value: 'target', label: `Target (${pair.target})` }]} />
        <Select aria-label="Minimum match" className="tm-min" value={String(minScore)} onChange={(v) => setMinScore(Number(v))} options={MIN_SCORES.map((n) => ({ value: String(n), label: `From ${n}%` }))} />
        <Checkbox label="Full text" checked={full} onChange={setFull} />
      </form>
      {error && result && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>
            The search failed: {error} The results of “{result.text}” are shown.
          </span>
        </p>
      )}
      {result?.failed.map((f) => (
        <p key={f.tm} className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>
            {nameOf(f.tm)} was not searched: {f.reason}
          </span>
        </p>
      ))}
      {result?.limited && (
        <p className="inline-note tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>
            Trados returns the best matches of a search only (a server TM up to 99, a file TM up to 200), so a translation memory has more than shown. To go through every entry containing a text, use Browse with that text: it reads the
            whole translation memory, page by page.
          </span>
        </p>
      )}
      {entries.length > 0 && <SelectionBar selection={selection} page={rows} onDelete={() => setDeleting({ entries: selection.entries, method: 'Search results', criteria: `selected from the search for “${result?.text}”` })} onExport={() => setExportingSelection(true)} />}
      <div className={cx('tm-layout', !compact && selected && 'has-entry')} ref={splitRef} style={panel.style}>
        <Card
          padded={false}
          className={cx('tb-list', searching && entries.length > 0 && 'is-busy')}
          title="Search Results"
          subtitle={result ? `${formatNumber(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'} for “${result.text}” in ${tms.length === 1 ? tms[0].name : `${tms.length} translation memories`}` : undefined}
        >
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={entryKey}
            rowHeight={44}
            ariaLabel="Search Results"
            selectedKey={selected ? entryKey(selected) : null}
            onSelect={(e) => setSelectedKey(entryKey(e))}
            empty={
              searching ? (
                <CatLoader label="Searching the translation memories" />
              ) : tms.length === 0 ? (
                <EmptyState compact icon={Database} title="No translation memory to search" description={`Select a translation memory of ${pairLabel(pair)} that you can search.`} />
              ) : error ? (
                <EmptyState compact icon={TriangleAlert} title="The search failed" description={error} actions={<Button onClick={() => void search(query, true)}>Try again</Button>} />
              ) : result && result.failed.length >= tms.length ? (
                // Nothing was searched: "no entries found" would not be true.
                <EmptyState compact icon={TriangleAlert} title={tms.length === 1 ? 'The translation memory could not be searched' : 'No translation memory could be searched'} description="See the reason above." actions={<Button onClick={() => void search(query, true)}>Try again</Button>} />
              ) : result ? (
                <EmptyState compact icon={Search} title="No entries found" description={`Nothing from ${minScore}% for “${result.text}” in the ${scope === 'source' ? 'source' : 'target'} text.${minScore > 30 ? ' A lower minimum match finds more.' : ''}`} />
              ) : (
                <EmptyState compact icon={Search} title="Search Translation Memories" description={`Type or paste text and press Enter. ${tms.length === 1 ? tms[0].name : `${tms.length} translation memories`} of ${pairLabel(pair)} are searched.`} />
              )
            }
          />
          {searching && entries.length > 0 && <CatLoader label="Searching the translation memories" size={64} className="tb-busy" />}
          {entries.length > pageSize && (
            <div className="tb-pager">
              <Select aria-label="Results per page" className="tb-page-size" value={String(pageSize)} onChange={(v) => (setPageSize(Number(v)), setPage(0))} options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` }))} />
              <span className="muted small">
                {formatNumber(current * pageSize + 1)}–{formatNumber(Math.min((current + 1) * pageSize, entries.length))} of {formatNumber(entries.length)}
              </span>
              <nav className="tb-pages" aria-label="Pages">
                <IconButton icon={ChevronLeft} label="Previous page" size="sm" onClick={() => setPage(current - 1)} disabled={current === 0} />
                {pageNumbers(current, pageCount).map((p, i) =>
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
                <IconButton icon={ChevronRight} label="Next page" size="sm" onClick={() => setPage(current + 1)} disabled={current >= pageCount - 1} />
              </nav>
            </div>
          )}
        </Card>
        {!compact && selected && <SplitHandle containerRef={splitRef} width={panel.width} onChange={panel.setWidth} />}
        {selected && <TmEntryPanel key={entryKey(selected)} project={project} pair={pair} entry={selected} tm={tms.find((t) => t.id === selected.tm)} onSaved={saved} onDelete={(e) => setDeleting({ entries: [e], method: 'Entry', criteria: 'the entry shown' })} />}
      </div>
      {deleting && <TmDeleteDialog project={project} pair={pair} tms={tms} request={deleting} onClose={() => setDeleting(null)} onDeleted={deleted} />}
      {exportingSelection && <TmExportSelectedDialog project={project} pair={pair} entries={selection.entries} onClose={() => setExportingSelection(false)} />}
    </div>
  );
}

/** Label-and-value rows of an entry's details; empty values left out. */
function Details({ items }: { items: [string, string | null | undefined][] }) {
  const shown = items.filter(([, value]) => value);
  if (shown.length === 0) return null;
  return (
    <dl className="tb-fields tm-details">
      {shown.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const who = (date: string | null, user: string | null) => (date ? `${formatDateTime(date)}${user ? ` · ${user}` : ''}` : null);

/** The selected entry: read, copied, edited when the TM allows it (Edit Entry), deleted after a confirmation. */
export function TmEntryPanel({ project, pair, entry, tm, onSaved, onDelete }: { project: TradosProject; pair: TmPair; entry: TmEntry; tm: ProjectTm | undefined; onSaved: (original: TmEntry, saved: TmEntry, added: boolean) => void; onDelete?: (entry: TmEntry) => void }) {
  const toast = useAppStore((s) => s.toast);
  const marks = useObsoleteMarks();
  const [editing, setEditing] = useState<TmEntry | null>(null);
  const [opening, setOpening] = useState(false);
  const why = !tm ? 'The translation memory is not in the list any more: refresh it.' : tm.notEditable && tm.notAddable ? `It cannot be changed: ${tm.notEditable}.` : undefined;

  const copy = async (what: 'source' | 'target') => {
    await services.platform.copyText(text(what === 'source' ? entry.source : entry.target));
    toast({ tone: 'success', title: what === 'source' ? 'Source copied' : 'Translation copied' });
  };

  const edit = async () => {
    setOpening(true);
    try {
      // Read afresh: the edit starts from the entry as the TM has it now, and a save is checked against it.
      setEditing(await services.translationMemories!.get(project, pair, entry));
    } catch (error) {
      toast({ tone: 'error', title: 'The entry could not be read', description: messageOf(error), error, component: 'tm' });
    } finally {
      setOpening(false);
    }
  };

  if (editing && tm) {
    return (
      <TmEntryEditor
        project={project}
        pair={pair}
        tm={tm}
        entry={editing}
        onCancel={() => setEditing(null)}
        onSaved={(saved, added) => {
          setEditing(null);
          onSaved(entry, saved, added);
        }}
      />
    );
  }

  return (
    <Card
      className="tb-detail tm-entry"
      title={entry.tmName}
      icon={Database}
      subtitle={`${pairLabel(pair)} · ${entry.kind === 'concordance' ? `concordance ${entry.score}%` : entry.kind === 'match' ? `match ${entry.score}%` : 'entry'}`}
      actions={
        <>
          <span title={why}>
            <Button size="sm" icon={Pencil} onClick={() => void edit()} disabled={Boolean(why)} loading={opening}>
              Edit Entry
            </Button>
          </span>
          {onDelete && (
            <span title={!tm ? why : tm.notDeletable ? `Entries cannot be deleted: ${tm.notDeletable}.` : 'Deletes this entry from the translation memory, after a confirmation'}>
              <Button size="sm" variant="danger" icon={Trash} onClick={() => onDelete(entry)} disabled={!tm || Boolean(tm.notDeletable)}>
                Delete
              </Button>
            </span>
          )}
        </>
      }
    >
      <section className="tm-side">
        <div className="tm-side-head">
          <span className="tm-label">Source · {pair.source}</span>
          <IconButton icon={Copy} size="sm" label="Copy the source" onClick={() => void copy('source')} />
        </div>
        <p className="tm-full" lang={pair.source}>
          {text(entry.source)}
        </p>
      </section>
      <section className="tm-side">
        <div className="tm-side-head">
          <span className="tm-label">Translation · {pair.target}</span>
          <IconButton icon={Copy} size="sm" label="Copy the translation" onClick={() => void copy('target')} />
        </div>
        <p className="tm-full" lang={pair.target}>
          {text(entry.target)}
        </p>
      </section>
      <Details
        items={[
          ['Created', who(entry.created, entry.createdBy)],
          ['Changed', who(entry.changed, entry.changedBy)],
          ['Last used', entry.used ? `${formatDateTime(entry.used)} · ${formatNumber(entry.useCount)} ${entry.useCount === 1 ? 'time' : 'times'}` : null],
          ...entry.fields.map((f): [string, string] => [f.name, f.values.join(', ')]),
          ['Context', entry.contexts.join(' · ')],
        ]}
      />
      {tm && !why && (tm.notEditable || tm.notAddable) && <p className="muted small">{tm.notEditable ? `Only Save as Alternative: ${tm.notEditable}.` : `Only Update Existing Entry: ${tm.notAddable}.`}</p>}
      <Checkbox
        label="Confirmed obsolete"
        description="Your own mark, kept by Fidelis on this computer to find the entry again in Cleanup; the translation memory is not changed."
        checked={marks.has(obsoleteKey(entry))}
        onChange={(on) => markObsolete(entry, on)}
      />
    </Card>
  );
}

/** One side of the entry being edited: its text with the tags as markers, which must stay in their order. */
function SideEditor({ label, lang, editable, value, onChange }: { label: string; lang: string; editable: EditableTarget; value: string; onChange: (value: string) => void }) {
  const numbered = editable.legend.filter((l) => l.marker !== l.label);
  return (
    <Field label={label} help={numbered.length > 0 ? `Tags: ${numbered.map((l) => `${l.marker} ${l.label}`).join(' · ')}. Keep them, in their order.` : undefined}>
      <textarea className="input textarea tm-textarea" lang={lang} value={value} onChange={(e) => onChange(e.target.value)} rows={3} spellCheck aria-label={label} />
    </Field>
  );
}

function FieldEditor({ definition, values, onChange }: { definition: TmFieldDefinition; values: string[]; onChange: (values: string[]) => void }) {
  const id = `tm-field-${definition.name.replace(/\W+/g, '-')}`;
  if (definition.type === 'SinglePicklist') {
    return (
      <Field label={definition.name} htmlFor={id}>
        <Select id={id} aria-label={definition.name} value={values[0] ?? ''} onChange={(v) => onChange(v ? [v] : [])} options={[{ value: '', label: '—' }, ...definition.picklist.map((v) => ({ value: v, label: v }))]} />
      </Field>
    );
  }
  if (definition.type === 'MultiplePicklist') {
    return (
      <Field label={definition.name}>
        <div className="tb-checks">
          {definition.picklist.map((v) => (
            <Checkbox key={v} label={v} checked={values.includes(v)} onChange={(on) => onChange(on ? [...values, v] : values.filter((x) => x !== v))} />
          ))}
        </div>
      </Field>
    );
  }
  if (definition.type === 'MultipleString') {
    return (
      <Field label={definition.name} htmlFor={id} help="One value per line.">
        <textarea id={id} className="input textarea" rows={2} value={values.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />
      </Field>
    );
  }
  return (
    <Field label={definition.name} htmlFor={id} help={definition.type === 'DateTime' ? 'A date, e.g. 2026-11-11.' : definition.type === 'Integer' ? 'A whole number.' : undefined}>
      <TextInput id={id} value={values[0] ?? ''} onChange={(e) => onChange([e.target.value])} />
    </Field>
  );
}

interface Pending {
  sourceTexts?: string[];
  targetTexts?: string[];
  fields: TmFieldChange[];
  source: TradosToken[];
  target: TradosToken[];
}

/**
 * Edit Entry: the source, the translation and the TM's custom fields, inline. Save Changes shows what changes and
 * where; Update Existing Entry replaces this entry, Save as Alternative adds the new translation beside it (each
 * offered only when the TM and the user's rights allow it). A save is refused when the entry changed since it was
 * opened: the entry as it is now is shown, and nothing is overwritten without the user's decision.
 */
function TmEntryEditor({ project, pair, tm, entry: opened, onCancel, onSaved }: { project: TradosProject; pair: TmPair; tm: ProjectTm; entry: TmEntry; onCancel: () => void; onSaved: (entry: TmEntry, added: boolean) => void }) {
  const toast = useAppStore((s) => s.toast);
  const [base, setBase] = useState(opened);
  const sourceEditable = useMemo(() => toEditable(base.source), [base]);
  const targetEditable = useMemo(() => toEditable(base.target), [base]);
  const [source, setSource] = useState(sourceEditable.text);
  const [target, setTarget] = useState(targetEditable.text);
  const definitions = tm.fields.filter((f) => f.type !== 'Unknown');
  const [fields, setFields] = useState(() => fieldDraft(definitions, opened));
  const [pending, setPending] = useState<Pending | null>(null);
  const [conflict, setConflict] = useState<{ current: TmEntry; alternative: boolean } | null>(null);
  const [saving, setSaving] = useState<'update' | 'alternative' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parse = (): Pending | string => {
    const s = parseEditable(source, sourceEditable.markers, sourceEditable.text, sourceEditable.legend);
    if ('error' in s) return `Source: ${s.error}`;
    const t = parseEditable(target, targetEditable.markers, targetEditable.text, targetEditable.legend);
    if ('error' in t) return `Translation: ${t.error}`;
    const sourceChanged = source !== sourceEditable.text;
    const targetChanged = target !== targetEditable.text;
    const nextSource = sourceChanged ? withTexts(base.source, s.texts) : base.source;
    const nextTarget = targetChanged ? withTexts(base.target, t.texts) : base.target;
    if (!text(nextSource).trim() || !text(nextTarget).trim()) return 'The source and the translation cannot be empty.';
    return { sourceTexts: sourceChanged ? s.texts : undefined, targetTexts: targetChanged ? t.texts : undefined, fields: fieldChanges(definitions, base, fields), source: nextSource, target: nextTarget };
  };
  const draft = parse();
  const changed = typeof draft !== 'string' && Boolean(draft.sourceTexts || draft.targetTexts || draft.fields.length > 0);
  // Another translation for the same source: the source stays as it is.
  const alternativeAllowed = !tm.notAddable && typeof draft !== 'string' && !draft.sourceTexts && Boolean(draft.targetTexts);

  const save = async (change: Pending, alternative: boolean, against: TmEntry) => {
    setSaving(alternative ? 'alternative' : 'update');
    setError(null);
    try {
      const result = await services.translationMemories!.save(project, pair, against, { sourceTexts: change.sourceTexts, targetTexts: change.targetTexts, fields: change.fields, alternative });
      if (result.conflict) {
        setPending(null);
        setConflict({ current: result.current, alternative });
        return;
      }
      setPending(null);
      toast({ tone: 'success', title: alternative ? `Alternative translation added to ${tm.name}` : `Entry saved in ${tm.name}`, description: 'Read back from the translation memory.' });
      onSaved(result.entry, alternative);
    } catch (e) {
      setError(messageOf(e));
      toast({ tone: 'error', title: 'The entry was not saved', description: messageOf(e), error: e, component: 'tm' });
    } finally {
      setSaving(null);
    }
  };

  /** Review the latest version: the edit continues from the entry as it is now; the text typed stays when its tags are the same. */
  const reviewLatest = (current: TmEntry) => {
    const sameTags = (a: TradosToken[], b: TradosToken[]) => toEditable(a).markers.join('\u0000') === toEditable(b).markers.join('\u0000');
    if (!sameTags(base.source, current.source)) setSource(toEditable(current.source).text);
    if (!sameTags(base.target, current.target)) setTarget(toEditable(current.target).text);
    setFields(fieldDraft(definitions, current));
    setBase(current);
    setConflict(null);
  };

  return (
    <Card className="tb-detail tm-entry is-editing" title={`Edit Entry · ${tm.name}`} icon={Pencil} subtitle={`${pairLabel(pair)} · saved to this translation memory only`}>
      <div className="form-stack">
        <SideEditor label={`Source · ${pair.source}`} lang={pair.source} editable={sourceEditable} value={source} onChange={setSource} />
        <SideEditor label={`Translation · ${pair.target}`} lang={pair.target} editable={targetEditable} value={target} onChange={setTarget} />
        {definitions.map((d) => (
          <FieldEditor key={d.name} definition={d} values={fields[d.name] ?? []} onChange={(values) => setFields((f) => ({ ...f, [d.name]: values }))} />
        ))}
        {typeof draft === 'string' && (
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>{draft}</span>
          </p>
        )}
        {error && !pending && (
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>{error}</span>
          </p>
        )}
        <div className="tb-actions">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" onClick={() => typeof draft !== 'string' && setPending(draft)} disabled={!changed}>
            Save Changes
          </Button>
        </div>
      </div>

      {pending && (
        <Modal
          open
          title="Save Changes"
          description={`${tm.name} · ${pairLabel(pair)}`}
          onClose={() => setPending(null)}
          width={680}
          footer={
            <>
              <Button onClick={() => setPending(null)}>Cancel</Button>
              {alternativeAllowed && (
                <Button onClick={() => void save(pending, true, base)} loading={saving === 'alternative'} disabled={saving !== null}>
                  Save as Alternative
                </Button>
              )}
              {!tm.notEditable && (
                <Button variant="primary" onClick={() => void save(pending, false, base)} loading={saving === 'update'} disabled={saving !== null}>
                  Update Existing Entry
                </Button>
              )}
            </>
          }
        >
          <div className="form-stack">
            <ChangeRow label="Source" before={base.source} after={pending.source} lang={pair.source} />
            <ChangeRow label="Translation" before={base.target} after={pending.target} lang={pair.target} />
            {pending.fields.map((f) => (
              <p key={f.name} className="small">
                {f.name}: {base.fields.find((x) => x.name === f.name)?.values.join(', ') || '—'} → <strong>{f.values.join(', ') || '(cleared)'}</strong>
              </p>
            ))}
            <p className="muted small">
              {!tm.notEditable ? 'Update Existing Entry replaces this entry in the translation memory. ' : `This entry cannot be replaced: ${tm.notEditable}. `}
              {alternativeAllowed
                ? 'Save as Alternative keeps it and adds the new translation as another entry for the same source.'
                : tm.notAddable
                  ? `Save as Alternative is not possible: ${tm.notAddable}.`
                  : 'Save as Alternative adds another translation of the same source: offered when only the translation changed.'}
            </p>
            {error && (
              <p className="inline-note is-warning">
                <TriangleAlert size={14} aria-hidden />
                <span>{error}</span>
              </p>
            )}
          </div>
        </Modal>
      )}

      {conflict && (
        <Modal
          open
          title="This entry was changed since you opened it"
          description={`${tm.name} · nothing was saved`}
          onClose={() => setConflict(null)}
          width={680}
          footer={
            <>
              <Button onClick={() => setConflict(null)}>Keep editing</Button>
              <Button onClick={() => reviewLatest(conflict.current)}>Review latest version</Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (typeof draft === 'string') return setError(draft);
                  // The user's explicit decision: saved over the version shown here (refused again if it changes once more).
                  const latest = conflict.current;
                  setBase(latest);
                  setConflict(null);
                  void save(draft, conflict.alternative, latest);
                }}
                disabled={saving !== null}
              >
                {conflict.alternative ? 'Add my translation anyway' : 'Replace it with my changes'}
              </Button>
            </>
          }
        >
          <div className="form-stack">
            <p className="small">
              Changed{conflict.current.changed ? ` ${formatDateTime(conflict.current.changed)}` : ''}
              {conflict.current.changedBy ? ` by ${conflict.current.changedBy}` : ''}. The translation memory now has:
            </p>
            <ChangeRow label="Source now" before={conflict.current.source} lang={pair.source} />
            <ChangeRow label="Translation now" before={conflict.current.target} lang={pair.target} />
            {typeof draft !== 'string' && (
              <>
                <ChangeRow label="Your source" before={draft.source} lang={pair.source} />
                <ChangeRow label="Your translation" before={draft.target} lang={pair.target} />
              </>
            )}
          </div>
        </Modal>
      )}
    </Card>
  );
}

/** Before and after of one side; without after: shown as it is. */
function ChangeRow({ label, before, after, lang }: { label: string; before: TradosToken[]; after?: TradosToken[]; lang: string }) {
  const unchanged = after !== undefined && text(after) === text(before);
  return (
    <div className="tm-change">
      <span className="tm-label">
        {label}
        {unchanged ? ' · unchanged' : ''}
      </span>
      {after === undefined || unchanged ? (
        <p className="tm-full" lang={lang}>
          {text(before)}
        </p>
      ) : (
        <>
          <p className="tm-full tm-before" lang={lang}>
            {text(before)}
          </p>
          <p className="tm-full tm-after" lang={lang}>
            {text(after)}
          </p>
        </>
      )}
    </div>
  );
}
