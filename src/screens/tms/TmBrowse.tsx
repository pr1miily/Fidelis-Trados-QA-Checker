import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Database, Filter, RefreshCw, TriangleAlert, XCircle } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatDate, formatNumber } from '../../lib/format';
import type { TradosProject } from '../../models';
import { services, type TmPair } from '../../services';
import type { ProjectTm, TmEntry, TmExportFilter } from '../../services/trados/types';
import { tokensText } from '../../qa/segmentEditing';
import { ageFilter, cleanFilter, criteriaText } from '../../qa/tmCleanup';
import { entryKey } from '../../qa/tmEditing';
import { Badge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { Checkbox, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState } from '../../components/Layout';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { SelectionBar, TmDeleteDialog, TmExportSelectedDialog, useEntrySelection, type DeleteRequest } from './TmDelete';
import { TmEntryPanel } from './TmSearch';
import { obsoleteKey, useObsoleteMarks } from './obsolete';
import { pageNumbers } from '../termbases/entryStore';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const PAGE_SIZES = [50, 100, 200];
/** Select all matching: at most this many entries are gathered. */
const SELECT_LIMIT = 10_000;

/** Where a page starts: a TM of the list and the iterator position in it. */
interface Cursor {
  tm: number;
  from: number;
  to: number;
}

interface Page {
  entries: TmEntry[];
  /** Where the next page starts; null: this is the last page. */
  next: Cursor | null;
}

/**
 * Browse entries: every entry of the selected TMs, page by page, read with Trados' TM iterator (each page continues
 * where the last one ended, so none is skipped or listed twice and the TM is never read whole), one TM after the other.
 * Filters (text, dates, use, the TMs' own fields) are applied by Trados while reading. Pages read once show again at
 * once; a TM whose entry count changes meanwhile is reported, with a way to start again.
 */
export function TmBrowsePanel({ project, pair, tms, cleanup }: { project: TradosProject; pair: TmPair; tms: ProjectTm[]; cleanup?: boolean }) {
  const [draft, setDraft] = useState<TmExportFilter>({});
  const [filter, setFilter] = useState<TmExportFilter>({});
  const [pageSize, setPageSize] = useState(100);
  const [pages, setPages] = useState<Page[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [changed, setChanged] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [gathering, setGathering] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const [exportingSelection, setExportingSelection] = useState(false);
  const stopGathering = useRef(false);
  const seq = useRef(0);
  const panel = usePanelWidth('fidelis.tmEntryWidth', 420);
  const splitRef = useRef<HTMLDivElement>(null);
  const selection = useEntrySelection();
  const marks = useObsoleteMarks();
  const fields = useMemo(() => {
    const byName = new Map<string, ProjectTm['fields'][number]>();
    for (const tm of tms) for (const f of tm.fields) if (f.type !== 'Unknown' && !byName.has(f.name)) byName.set(f.name, f);
    return [...byName.values()];
  }, [tms]);
  const filtered = Object.keys(filter).length > 0;
  const wanted = useRef(0);
  // Other TMs or languages: what was read is of other TMs (the page size and the filter stay).
  const resetKey = `${pair.source}|${pair.target}|${tms.map((t) => t.id).join(',')}`;
  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (lastKey.current === resetKey) return;
    lastKey.current = resetKey;
    ++seq.current;
    setPages([]);
    setTotals({});
    setChanged(null);
    setSelectedKey(null);
    setLoading(false);
  }, [resetKey]);

  /** One page from the cursor, filled from the next TMs when a TM ends before the page is full. */
  const read = async (start: Cursor, size: number, applied: TmExportFilter, known: Record<string, number>) => {
    const entries: TmEntry[] = [];
    let cursor: Cursor | null = start;
    const seen = { ...known };
    while (cursor && cursor.tm < tms.length && entries.length < size) {
      const tm = tms[cursor.tm];
      const page = await services.translationMemories!.browse(project, pair, tm.id, size - entries.length, { from: cursor.from, to: cursor.to }, applied);
      if (seen[tm.id] !== undefined && seen[tm.id] !== page.total) setChanged(`${tm.name} now has ${formatNumber(page.total)} entries (${formatNumber(seen[tm.id])} when you started).`);
      seen[tm.id] ??= page.total;
      entries.push(...page.entries);
      cursor = page.end ? (cursor.tm + 1 < tms.length ? { tm: cursor.tm + 1, from: 0, to: 0 } : null) : { tm: cursor.tm, from: page.from, to: page.to };
    }
    return { page: { entries, next: cursor } as Page, totals: seen };
  };

  const load = async (target: number, applied = filter, size = pageSize, fresh = false) => {
    const mine = ++seq.current;
    wanted.current = target;
    setLoading(true);
    setError(null);
    try {
      let list = fresh ? [] : pages;
      let known = fresh ? {} : totals;
      // Pages are read in order: the iterator continues from the page before.
      while (list.length <= target) {
        const start: Cursor | null = list.length === 0 ? { tm: 0, from: 0, to: 0 } : list[list.length - 1].next;
        if (!start) break;
        const { page, totals: seen } = await read(start, size, applied, known);
        if (mine !== seq.current) return;
        list = [...list, page];
        known = seen;
      }
      setPages(list);
      setTotals(known);
      setIndex(Math.min(target, list.length - 1));
      if (fresh) setChanged(null);
    } catch (e) {
      if (mine === seq.current) setError(messageOf(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  };

  const apply = (next: TmExportFilter, size = pageSize) => {
    const clean = cleanFilter(next);
    setFilter(clean);
    setPages([]);
    setIndex(0);
    setSelectedKey(null);
    void load(0, clean, size, true);
  };

  /** Every entry the filter keeps, read page by page (up to SELECT_LIMIT), added to the selection. */
  const selectAllMatching = async () => {
    stopGathering.current = false;
    setGathering(0);
    try {
      let list = pages;
      let known = totals;
      const all: TmEntry[] = list.flatMap((p) => p.entries);
      while (!stopGathering.current && all.length < SELECT_LIMIT) {
        const start = list.length === 0 ? { tm: 0, from: 0, to: 0 } : list[list.length - 1].next;
        if (!start) break;
        const { page, totals: seen } = await read(start, 200, filter, known);
        list = [...list, page];
        known = seen;
        all.push(...page.entries);
        setGathering(all.length);
      }
      // The pages read on the way are kept (at the page size they were read with, they are the same entries in order).
      if (pageSize === 200) setPages(list);
      selection.set(all.slice(0, SELECT_LIMIT), true);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setGathering(null);
    }
  };

  const page = pages[index];
  const rows = page?.entries ?? [];
  const last = pages.length > 0 && pages[pages.length - 1].next === null;
  const tmTotal = tms.every((t) => totals[t.id] !== undefined) ? tms.reduce((n, t) => n + totals[t.id], 0) : null;
  // A filtered total is known once the last page is read; an unfiltered one is Trados' count of each TM.
  const total = filtered ? (last ? pages.reduce((n, p) => n + p.entries.length, 0) : null) : tmTotal;
  const first = index * pageSize + 1;
  const selected = rows.find((e) => entryKey(e) === selectedKey) ?? rows[0] ?? null;
  const old = ageFilter(filter);

  const replace = (original: TmEntry, saved: TmEntry) => {
    setPages((ps) => ps.map((p) => ({ ...p, entries: p.entries.map((e) => (entryKey(e) === entryKey(original) ? { ...saved, score: 0, kind: null } : e)) })));
    selection.update([saved], []);
  };
  const removed = (keys: string[]) => {
    const gone = new Set(keys);
    // Positions stay valid: the iterator continues after the last entry read, whatever was deleted before it.
    setPages((ps) => ps.map((p) => ({ ...p, entries: p.entries.filter((e) => !gone.has(entryKey(e))) })));
    setTotals((t) => Object.fromEntries(Object.entries(t).map(([tm, n]) => [tm, n - keys.filter((k) => k.startsWith(`${tm}\u0000`)).length])));
    selection.update([], keys);
  };

  const columns: Column<TmEntry>[] = [
    { id: 'pick', header: '', width: '36px', cell: (e) => <Checkbox ariaLabel="Select this entry" checked={selection.has(e)} onChange={(on) => selection.set([e], on)} /> },
    { id: 'source', header: `Source · ${pair.source}`, width: 'minmax(180px, 1fr)', cell: (e) => <span className="tm-text is-clamped" lang={pair.source}>{tokensText(e.source)}</span> },
    { id: 'target', header: `Target · ${pair.target}`, width: 'minmax(180px, 1fr)', cell: (e) => <span className="tm-text is-clamped" lang={pair.target}>{tokensText(e.target)}</span> },
    ...(tms.length > 1 ? [{ id: 'tm', header: 'Translation memory', width: 'minmax(110px, 0.4fr)', hideBelow: 760, cell: (e: TmEntry) => <span className="small muted">{e.tmName}</span> }] : []),
    { id: 'changed', header: 'Changed', width: '104px', hideBelow: 900, cell: (e) => <span className="small muted">{e.changed ? formatDate(e.changed) : e.created ? formatDate(e.created) : '—'}</span> },
    {
      id: 'notes',
      header: 'Notes',
      width: '150px',
      hideBelow: 1040,
      cell: (e) => (
        <span className="tm-notes">
          {old && <Badge title={`Kept by: ${criteriaText(filter)}. Old does not mean obsolete.`}>Old</Badge>}
          {marks.has(obsoleteKey(e)) && <Badge tone="warning">Confirmed obsolete</Badge>}
        </span>
      ),
    },
  ];

  const set = (key: keyof TmExportFilter, value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const fieldDraft = draft.fields?.[0];
  const fieldDef = fields.find((f) => f.name === fieldDraft?.name);

  return (
    <div className="tm-search">
      <form
        className="tm-filters"
        onSubmit={(event) => {
          event.preventDefault();
          apply(draft);
        }}
      >
        {cleanup && <p className="muted small tm-filters-intro">Find entries by their age, use or fields. An old entry is not necessarily obsolete: review them before you delete any.</p>}
        <label className="tm-f">
          Source
          <TextInput className="tm-f-text" placeholder="contains…" value={draft.sourceContains ?? ''} onChange={(e) => set('sourceContains', e.target.value)} />
        </label>
        <label className="tm-f">
          Translation
          <TextInput className="tm-f-text" placeholder="contains…" value={draft.targetContains ?? ''} onChange={(e) => set('targetContains', e.target.value)} />
        </label>
        <span className="tm-f" role="group" aria-label="Created">
          Created from
          <TextInput className="tm-f-date" type="date" aria-label="Created on or after" value={draft.createdFrom ?? ''} onChange={(e) => set('createdFrom', e.target.value)} />
          before
          <TextInput className="tm-f-date" type="date" aria-label="Created before" title="The day itself is left out" value={draft.createdBefore ?? ''} onChange={(e) => set('createdBefore', e.target.value)} />
          <TextInput
            className="tm-f-short"
            inputMode="numeric"
            placeholder="or year"
            aria-label="Created before the year"
            title="Created before this year: 2022 keeps entries created up to the end of 2021"
            value={draft.createdBefore?.endsWith('-01-01') ? draft.createdBefore.slice(0, 4) : ''}
            onChange={(e) => set('createdBefore', /^\d{4}$/.test(e.target.value) ? `${e.target.value}-01-01` : '')}
          />
        </span>
        <span className="tm-f" role="group" aria-label="Changed">
          Changed from
          <TextInput className="tm-f-date" type="date" aria-label="Changed on or after" value={draft.changedFrom ?? ''} onChange={(e) => set('changedFrom', e.target.value)} />
          before
          <TextInput className="tm-f-date" type="date" aria-label="Changed before" title="The day itself is left out" value={draft.changedBefore ?? ''} onChange={(e) => set('changedBefore', e.target.value)} />
        </span>
        <label className="tm-f">
          Last used before
          <TextInput className="tm-f-date" type="date" value={draft.usedBefore ?? ''} onChange={(e) => set('usedBefore', e.target.value)} />
        </label>
        <label className="tm-f">
          Used at most
          <TextInput className="tm-f-short" inputMode="numeric" placeholder="times" value={draft.maxUses ?? ''} onChange={(e) => setDraft((d) => ({ ...d, maxUses: e.target.value === '' ? undefined : Number(e.target.value) }))} />
        </label>
        {fields.length > 0 && (
          <span className="tm-f" role="group" aria-label="Field">
            Field
            <Select aria-label="Field" className="tm-f-select" value={fieldDraft?.name ?? ''} onChange={(name) => setDraft((d) => ({ ...d, fields: name ? [{ name, values: [''] }] : [] }))} options={[{ value: '', label: 'Any field' }, ...fields.map((f) => ({ value: f.name, label: f.name }))]} />
            {fieldDef &&
              (fieldDef.picklist.length > 0 ? (
                <Select aria-label={`${fieldDef.name} value`} className="tm-f-select" value={fieldDraft?.values[0] ?? ''} onChange={(v) => setDraft((d) => ({ ...d, fields: [{ name: fieldDef.name, values: [v] }] }))} options={[{ value: '', label: 'Choose a value' }, ...fieldDef.picklist.map((v) => ({ value: v, label: v }))]} />
              ) : (
                <TextInput aria-label={`${fieldDef.name} contains`} className="tm-f-text" placeholder="contains…" value={fieldDraft?.values[0] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, fields: [{ name: fieldDef.name, values: [e.target.value] }] }))} />
              ))}
          </span>
        )}
        <span className="tm-filters-actions">
          {filtered && (
            <Button type="button" size="sm" variant="ghost" onClick={() => (setDraft({}), apply({}))} title={criteriaText(filter)}>
              Clear filters
            </Button>
          )}
          <Button type="submit" size="sm" variant="primary" icon={Filter} disabled={tms.length === 0} loading={loading && pages.length === 0}>
            {pages.length === 0 && !filtered && !cleanup ? 'Browse entries' : 'Apply'}
          </Button>
        </span>
      </form>
      {changed && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>
            The translation memory changed while you browsed: {changed} Pages read before may no longer match it.{' '}
            <button type="button" className="link-btn" onClick={() => apply(filter)}>
              Start again from the first page
            </button>
          </span>
        </p>
      )}
      {error && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>
            The entries could not be read: {error}{' '}
            <button type="button" className="link-btn" onClick={() => void load(wanted.current, filter, pageSize, pages.length === 0)}>
              Try again
            </button>
          </span>
        </p>
      )}
      {pages.length > 0 && (
        <SelectionBar
          selection={selection}
          page={rows}
          onDelete={() => setDeleting({ entries: selection.entries, method: cleanup ? 'Old or outdated entries' : 'Browse', criteria: criteriaText(filter) })}
          onExport={() => setExportingSelection(true)}
        >
          {gathering !== null ? (
            <span className="tm-gathering small">
              <CatLoader label="Reading the matching entries" size={20} className="tb-cat-inline" /> {formatNumber(gathering)} read{' '}
              <IconButton icon={XCircle} size="sm" label="Stop reading" onClick={() => (stopGathering.current = true)} />
            </span>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => void selectAllMatching()} title={`Reads every matching entry, up to ${formatNumber(SELECT_LIMIT)}`}>
              {filtered ? 'Select all matching' : 'Select all entries'}
            </Button>
          )}
        </SelectionBar>
      )}
      <div className={cx('tm-layout', selected && 'has-entry')} ref={splitRef} style={panel.style}>
        <Card padded={false} className={cx('tb-list', loading && rows.length > 0 && 'is-busy')} title={cleanup ? 'Matching entries' : 'Entries'} subtitle={pages.length > 0 ? (rows.length === 0 ? 'No entries on this page' : `Showing ${formatNumber(first)}–${formatNumber(first + rows.length - 1)}${total !== null ? ` of ${formatNumber(total)}` : ''} ${filtered ? 'matching entries' : 'entries'}`) : undefined}>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={entryKey}
            rowHeight={44}
            ariaLabel={cleanup ? 'Matching entries' : 'Entries'}
            selectedKey={selected ? entryKey(selected) : null}
            onSelect={(e) => setSelectedKey(entryKey(e))}
            empty={
              loading ? (
                <CatLoader label="Reading the translation memory" />
              ) : tms.length === 0 ? (
                <EmptyState compact icon={Database} title="No translation memory to browse" description="Select a translation memory you can search." />
              ) : pages.length === 0 ? (
                <EmptyState compact icon={Database} title={cleanup ? 'Choose the conditions' : 'Browse every entry'} description={cleanup ? 'Set a date, use or field condition and press Apply.' : 'Press Browse entries to go through every entry, page by page, or set filters first.'} />
              ) : (
                <EmptyState compact icon={Filter} title="No entries" description={filtered ? `No entry meets: ${criteriaText(filter)}.` : 'The translation memory has no entries.'} />
              )
            }
          />
          {loading && rows.length > 0 && <CatLoader label="Reading the translation memory" size={64} className="tb-busy" />}
          {pages.length > 0 && (
            <div className="tb-pager">
              <Select aria-label="Entries per page" className="tb-page-size" value={String(pageSize)} onChange={(v) => (setPageSize(Number(v)), apply(filter, Number(v)))} options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` }))} />
              <span className="muted small">
                Page {index + 1}
                {total !== null ? ` of ${formatNumber(Math.max(1, Math.ceil(total / pageSize)))}` : ''}
              </span>
              <nav className="tb-pages" aria-label="Pages">
                <IconButton icon={ChevronLeft} label="Previous page" size="sm" onClick={() => setIndex(index - 1)} disabled={index === 0 || loading} />
                {/* The pages read so far: the iterator reaches a page only through the ones before it. */}
                {pageNumbers(index, pages.length).map((p, i) =>
                  p === null ? (
                    <span key={`gap-${i}`} className="tb-page-gap muted">
                      …
                    </span>
                  ) : (
                    <button key={p} type="button" className={cx('tb-page', p === index && 'is-current')} aria-current={p === index ? 'page' : undefined} onClick={() => setIndex(p)}>
                      {formatNumber(p + 1)}
                    </button>
                  ),
                )}
                <IconButton icon={ChevronRight} label="Next page" size="sm" onClick={() => void load(index + 1)} disabled={loading || (index === pages.length - 1 && !page?.next)} />
              </nav>
              <IconButton icon={RefreshCw} label="Read again from the first page" size="sm" onClick={() => apply(filter)} disabled={loading} />
            </div>
          )}
        </Card>
        {selected && <SplitHandle containerRef={splitRef} width={panel.width} onChange={panel.setWidth} />}
        {selected && <TmEntryPanel key={entryKey(selected)} project={project} pair={pair} entry={selected} tm={tms.find((t) => t.id === selected.tm)} onSaved={(original, saved) => replace(original, saved)} onDelete={(e) => setDeleting({ entries: [e], method: 'Entry', criteria: 'the entry shown' })} />}
      </div>
      {deleting && <TmDeleteDialog project={project} pair={pair} tms={tms} request={deleting} onClose={() => setDeleting(null)} onDeleted={removed} />}
      {exportingSelection && <TmExportSelectedDialog project={project} pair={pair} entries={selection.entries} onClose={() => setExportingSelection(false)} />}
    </div>
  );
}
