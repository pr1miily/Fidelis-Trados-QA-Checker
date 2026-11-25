import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { CheckCircle2, FileDown, FileUp, GitCompareArrows, Info, Play, RefreshCw, ShieldCheck, Trash, TriangleAlert, Upload } from 'lucide-react';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { TermbaseSyncResult, TradosTermbase } from '../../services/trados/types';
import { cx } from '../../lib/cx';
import { existingStore, storeKey } from './entryStore';
import {
  CHANGE_KINDS,
  DESTRUCTIVE,
  NEW_PROFILE,
  buildPayload,
  compareEntries,
  entriesFromTable,
  headerIndex,
  dumpEntries,
  languageCodes,
  mappingFromProfile,
  parseMtf,
  parseTbx,
  planReport,
  planTotals,
  suggestMapping,
  tablesOf,
  toCsv,
  toMtf,
  type ChangeKind,
  type ColumnRole,
  type ExchangeEntry,
  type FieldRule,
  type SyncAction,
  type SyncMode,
  type SyncOptions,
  type SyncPlan,
  type SyncProfile,
  type SyncRow,
  type Table,
} from '../../qa/termExchange';
import { makeId } from '../../lib/ids';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { Checkbox, Field, SearchInput, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState } from '../../components/Layout';
import { defaultProfile, useProfiles } from './profileStore';
import { fieldInfos } from './TermbaseExport';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ALL = '__all__';
const MAX_UPLOAD = 200 * 1024 * 1024;

export const KIND_LABEL: Record<ChangeKind, string> = {
  newEntry: 'New entry',
  newTerm: 'New term',
  fieldChange: 'Changed field',
  unchanged: 'Unchanged',
  duplicate: 'Duplicate in file',
  conflict: 'Conflict',
  missingTerm: 'Term not in file',
  missingEntry: 'Entry not in file',
};
export const ACTION_LABEL: Record<SyncAction, string> = {
  add: 'Add as new entry',
  skip: 'Skip',
  keep: 'Keep existing',
  replace: 'Replace value',
  merge: 'Merge values',
  addTerm: 'Add term to entry',
  addAsNewEntry: 'Add as separate entry',
  markObsolete: 'Mark obsolete',
  removeTerm: 'Remove this term',
  deleteEntry: 'Delete whole entry',
};
const MODE_LABEL: Record<SyncMode, string> = { addOnly: 'Add only', addUpdate: 'Add & update', full: 'Full synchronization' };
const RULE_LABEL: Record<FieldRule, string> = { fillEmpty: 'Fill empty fields only', replace: 'Replace values', merge: 'Merge values', keep: 'Keep existing values' };

interface Upload {
  id: string;
  name: string;
  /** Spreadsheets: their sheets, the one used and its column mapping. MultiTerm XML, TBX, .sdltb: their entries. */
  tables?: Table[];
  sheet: number;
  mapping: ColumnRole[];
  entries?: ExchangeEntry[];
  notes: string[];
  error?: string;
  loading: boolean;
}

const decode = (b: Uint8Array) =>
  b[0] === 0xff && b[1] === 0xfe ? new TextDecoder('utf-16le').decode(b) : b[0] === 0xfe && b[1] === 0xff ? new TextDecoder('utf-16be').decode(b) : new TextDecoder('utf-8').decode(b);

/**
 * Import and synchronization: uploaded terminology compared with a termbase, reviewed row by row, and applied only
 * after an explicit confirmation. Upload → map columns → termbase and profile → compare (a dry run) → resolve →
 * preview → apply → verify. Nothing is changed before Apply, and a removal is never chosen by default.
 */
export function TermbaseSync({ project, termbase }: { project: TradosProject; termbase: TradosTermbase }) {
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const termbaseChanged = useAppStore((s) => s.termbaseChanged);
  const [profiles, saveProfiles] = useProfiles();
  const languages = termbase.languages ?? [];
  const fields = fieldInfos(termbase);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const initial = defaultProfile(profiles, project.id, termbase.name);
  const [profileId, setProfileId] = useState(initial?.id ?? '');
  const profile = profiles.find((p) => p.id === profileId);
  const [separator, setSeparator] = useState(initial?.separator ?? NEW_PROFILE.separator);
  const [mode, setMode] = useState<SyncMode>(initial?.mode ?? NEW_PROFILE.mode);
  const [scopeChoice, setScopeChoice] = useState<'partial' | 'complete' | null>(null);
  const [scopeLanguages, setScopeLanguages] = useState<string[]>([]);
  const [caseSensitive, setCaseSensitive] = useState(initial?.caseSensitive ?? false);
  const [contextFields, setContextFields] = useState<string[]>((initial?.contextFields ?? NEW_PROFILE.contextFields).filter((f) => fields.some((x) => x.name === f)));
  const [fieldRule, setFieldRule] = useState<FieldRule>(initial?.fieldRule ?? NEW_PROFILE.fieldRule);
  const statusField = fields.find((f) => f.level === 'term' && f.picklist?.length && /status|usage/i.test(f.name));
  const [obsoleteValue, setObsoleteValue] = useState(statusField?.picklist?.find((v) => /obsolete|deprecated|superseded|outdated/i.test(v)) ?? '');
  const [existing, setExisting] = useState<ExchangeEntry[] | null>(null);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [kind, setKind] = useState<string>(ALL);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<TermbaseSyncResult | null>(null);
  const [after, setAfter] = useState<SyncPlan | null>(null);
  const [newProfileName, setNewProfileName] = useState('');

  // A new termbase, mode or scope: compare again.
  useEffect(() => {
    setPlan(null);
    setResult(null);
    setAfter(null);
  }, [termbase.name, mode, scopeChoice]);

  const uploaded = useMemo(() => {
    const all: ExchangeEntry[] = [];
    let skipped = 0;
    for (const u of uploads) {
      if (u.error || u.loading) continue;
      if (u.entries) all.push(...u.entries);
      else if (u.tables?.[u.sheet]) {
        const r = entriesFromTable(u.tables[u.sheet], u.mapping, { separator: separator.trim() });
        all.push(...r.entries);
        skipped += r.skipped;
      }
    }
    return { entries: all, skipped };
  }, [uploads, separator]);
  const fileLanguages = useMemo(() => [...new Set(uploaded.entries.flatMap((e) => e.languages.map((l) => l.name)))], [uploaded.entries]);
  useEffect(() => setScopeLanguages(fileLanguages), [fileLanguages.join('\u0001')]); // eslint-disable-line react-hooks/exhaustive-deps

  const mapTable = (table: Table, p: SyncProfile | undefined) => {
    const header = table.rows[headerIndex(table)] ?? [];
    return mappingFromProfile(header, p, suggestMapping(header, languages, fields));
  };

  const addFiles = async (files: File[]) => {
    const items: Upload[] = files.map((f) => ({ id: makeId('upload'), name: f.name, sheet: 0, mapping: [], notes: [], loading: true }));
    setUploads((current) => [...current, ...items]);
    setPlan(null);
    await Promise.all(
      files.map(async (file, i) => {
        const id = items[i].id;
        const done = (patch: Partial<Upload>) => setUploads((current) => current.map((u) => (u.id === id ? { ...u, ...patch, loading: false } : u)));
        try {
          if (file.size === 0) throw new Error('The file is empty.');
          if (file.size > MAX_UPLOAD) throw new Error(`The file is larger than ${MAX_UPLOAD / 1024 / 1024} MB: split it, or export the termbase part by part.`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          const name = file.name.toLowerCase();
          if (name.endsWith('.xlsx') || name.endsWith('.csv') || name.endsWith('.xls')) {
            const tables = await tablesOf(name.endsWith('.xls') ? `${file.name}.xlsx` : file.name, name.endsWith('.xls') ? await services.termbases!.convertWorkbook(bytes) : bytes);
            if (tables.length === 0) throw new Error('The file has no rows.');
            done({ tables, sheet: 0, mapping: mapTable(tables[0], profile), notes: name.endsWith('.xls') ? ['Converted from .xls by Excel'] : [] });
          } else if (name.endsWith('.tbx')) {
            const { entries, unknownLanguages } = parseTbx(decode(bytes), languages);
            done({ entries, notes: unknownLanguages.length ? [`Languages the termbase does not have, left out: ${unknownLanguages.join(', ')}`] : [] });
          } else if (name.endsWith('.xml') || name.endsWith('.mtf')) {
            const entries = parseMtf(decode(bytes));
            const unknown = [...new Set(entries.flatMap((e) => e.languages.map((l) => l.name)).filter((n) => !languages.some((l) => l.name === n)))];
            done({ entries: entries.map((e) => ({ ...e, languages: e.languages.filter((l) => languages.some((x) => x.name === l.name)) })).filter((e) => e.languages.length > 0), notes: unknown.length ? [`Languages the termbase does not have, left out: ${unknown.join(', ')}`] : [] });
          } else if (name.endsWith('.sdltb')) {
            const entries = parseMtf(await services.termbases!.readTermbaseFile(bytes));
            done({ entries: entries.map((e) => ({ ...e, id: undefined })), notes: ['Read through Trados; its entry numbers are not this termbase’s and are not used'] });
          } else throw new Error('Not a terminology file Fidelis reads: .sdltb, .xlsx, .xls, .csv, .tbx or MultiTerm XML (.xml).');
        } catch (error) {
          done({ error: messageOf(error) });
        }
      }),
    );
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void addFiles([...event.dataTransfer.files]);
  };

  const applyProfile = (id: string) => {
    setProfileId(id);
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    setSeparator(p.separator);
    setMode(p.mode);
    setCaseSensitive(p.caseSensitive);
    setContextFields(p.contextFields.filter((f) => fields.some((x) => x.name === f)));
    setFieldRule(p.fieldRule);
    setUploads((current) => current.map((u) => (u.tables ? { ...u, mapping: mapTable(u.tables[u.sheet], p) } : u)));
  };

  const profileFromSettings = (base: Pick<SyncProfile, 'id' | 'name'> & Partial<SyncProfile>): SyncProfile => {
    const table = uploads.find((u) => u.tables)?.tables;
    const u = uploads.find((x) => x.tables);
    const header = u && table ? (table[u.sheet].rows[headerIndex(table[u.sheet])] ?? []) : [];
    return {
      ...NEW_PROFILE,
      ...base,
      termbase: termbase.name,
      project: project.name,
      separator,
      mode,
      caseSensitive,
      contextFields,
      fieldRule,
      mapping: u ? header.map((h, i) => ({ header: h, role: u.mapping[i] ?? { role: 'ignore' } })).filter((m) => m.header.trim()) : base.mapping,
    };
  };
  const saveAsProfile = () => {
    const name = newProfileName.trim();
    if (!name) return;
    const created = profileFromSettings({ id: makeId('profile'), name });
    saveProfiles([...profiles, created]);
    setProfileId(created.id);
    setNewProfileName('');
    toast({ tone: 'success', title: `Profile ${name} saved`, description: 'Settings only: no terminology and no login is stored in it.' });
  };
  const updateProfile = () => {
    if (!profile) return;
    saveProfiles(profiles.map((p) => (p.id === profile.id ? profileFromSettings(p) : p)));
    toast({ tone: 'success', title: `Profile ${profile.name} updated` });
  };

  const options: SyncOptions = {
    mode,
    complete: scopeChoice === 'complete',
    scopeLanguages,
    caseSensitive,
    contextFields,
    fieldRule,
    obsolete: statusField && obsoleteValue ? { field: statusField.name, value: obsoleteValue } : undefined,
  };

  const compare = async () => {
    setComparing(true);
    setCompareError(null);
    setResult(null);
    setAfter(null);
    try {
      const dump = await services.termbases!.dump(project, termbase.name);
      await new Promise((r) => setTimeout(r, 0));
      const current = dumpEntries(dump);
      const next = compareEntries(current, uploaded.entries, languages, options);
      // A profile may make obsolete the default for missing terminology; removal is never a default.
      if (profile?.missingDefault === 'markObsolete' && options.obsolete) for (const r of next.rows) if ((r.kind === 'missingTerm' || r.kind === 'missingEntry') && r.actions.includes('markObsolete')) r.action = 'markObsolete';
      setExisting(current);
      setPlan(next);
      setSelected(new Set());
    } catch (error) {
      setCompareError(messageOf(error));
    } finally {
      setComparing(false);
    }
  };

  const setAction = (keys: Set<string> | string[], action: SyncAction) =>
    setPlan((current) => (current ? { ...current, rows: current.rows.map((r) => ((keys instanceof Set ? keys.has(r.key) : keys.includes(r.key)) && r.actions.includes(action) ? { ...r, action } : r)) } : current));

  const rows = useMemo(() => {
    if (!plan) return [];
    const needle = query.trim().toLocaleLowerCase();
    const filtered = plan.rows.filter((r) => (kind === ALL || r.kind === kind) && (!needle || [r.existingTerm, r.uploadedTerm, r.field, r.existingValue, r.proposedValue, r.note].some((v) => v?.toLocaleLowerCase().includes(needle))));
    if (!sort) return filtered;
    const value = (r: SyncRow) => String((r as unknown as Record<string, unknown>)[sort.key] ?? '');
    return [...filtered].sort((a, b) => value(a).localeCompare(value(b)) * (sort.direction === 'asc' ? 1 : -1));
  }, [plan, kind, query, sort]);
  const totals = plan ? planTotals(plan) : null;
  const payload = plan && existing ? buildPayload(plan, existing, uploaded.entries, options) : null;
  const destructive = plan ? plan.rows.filter((r) => DESTRUCTIVE.includes(r.action)).length : 0;
  const serverEdits = !termbase.local && (payload?.edits.length ?? 0) > 0;

  const saveReport = async (name: string, table: { header: string[]; rows: string[][] }) => {
    try {
      const path = await services.platform.saveReportFile!('%DOWNLOADS%', name, new TextEncoder().encode(toCsv(table.header, table.rows)));
      toast({ tone: 'success', title: 'Change report saved', description: path });
      void services.platform.revealInFolder(path).catch(() => undefined);
    } catch (error) {
      toast({ tone: 'error', title: 'The report was not saved', description: messageOf(error), error, component: 'termbase' });
    }
  };

  const apply = async (additionsOnly: boolean) => {
    if (!plan || !existing || !payload || !totals) return;
    const edits = additionsOnly ? [] : payload.edits;
    const additions = payload.additions;
    const removing = additionsOnly ? 0 : destructive;
    const parts = [
      additions.length && `${additions.length} new entr${additions.length === 1 ? 'y' : 'ies'}`,
      !additionsOnly && totals.updated && `${totals.updated} entr${totals.updated === 1 ? 'y' : 'ies'} updated`,
      !additionsOnly && totals.obsolete && `${totals.obsolete} marked obsolete`,
      !additionsOnly && totals.removedTerms && `${totals.removedTerms} term${totals.removedTerms === 1 ? '' : 's'} removed`,
      !additionsOnly && totals.deletedEntries && `${totals.deletedEntries} whole entr${totals.deletedEntries === 1 ? 'y' : 'ies'} deleted (all languages)`,
    ].filter(Boolean);
    if (parts.length === 0) {
      toast({ tone: 'info', title: 'Nothing to apply', description: 'Every row is kept or skipped.' });
      return;
    }
    const ok = await confirm({
      title: removing ? `Apply the synchronization and remove terminology from ${termbase.name}?` : `Apply the synchronization to ${termbase.name}?`,
      message: `${parts.join(', ')}. ${termbase.local ? 'A copy of the termbase file is made first. ' : ''}Each entry is changed only if it still has the terms it had at the comparison; every result is read back from the termbase.`,
      confirmLabel: removing ? `Apply and remove ${removing}` : 'Apply',
      tone: removing ? 'danger' : 'default',
    });
    if (!ok) return;
    setApplying(true);
    try {
      const shared = languages.find((l) => additions.every((a) => a.languages.some((x) => x.name === l.name)))?.name ?? additions[0]?.languages[0]?.name ?? '';
      const outcome = await services.termbases!.applySync(project, termbase.name, {
        edits,
        additions: additions.length ? toMtf(additions, languages, languageCodes(existing), false) : '',
        additionTerms: additions.map((a) => (a.languages.find((l) => l.name === shared) ?? a.languages[0]).terms[0].value),
        additionLanguage: shared,
      });
      setResult(outcome);
      // Search & edit: the entries changed, deleted or added are read again when shown, and the termbase listed again.
      existingStore(storeKey(project.id, termbase))?.forget([...outcome.results.map((r) => r.entryId), ...outcome.added]);
      termbaseChanged();
      // Verified by comparing again: what still differs after the changes.
      const current = dumpEntries(await services.termbases!.dump(project, termbase.name));
      setAfter(compareEntries(current, uploaded.entries, languages, options));
      const failed = outcome.results.filter((r) => r.outcome === 'failed' || r.outcome === 'skipped').length;
      toast({
        tone: failed || outcome.additionsMessage ? 'warning' : 'success',
        title: failed || outcome.additionsMessage ? 'Synchronization applied in part' : 'Synchronization applied',
        description: [outcome.results.length && `${outcome.results.length - failed} of ${outcome.results.length} entries changed`, additions.length && `${outcome.added.length} of ${additions.length} new entries added`].filter(Boolean).join(' · '),
      });
    } catch (error) {
      toast({ tone: 'error', title: 'The synchronization was not applied', description: messageOf(error), error, component: 'termbase' });
    } finally {
      setApplying(false);
    }
  };

  const columns: Column<SyncRow>[] = [
    {
      id: 'select',
      header: <Checkbox ariaLabel="Select all rows shown" checked={rows.length > 0 && rows.every((r) => selected.has(r.key))} indeterminate={rows.some((r) => selected.has(r.key)) && !rows.every((r) => selected.has(r.key))} onChange={(on) => setSelected(on ? new Set(rows.map((r) => r.key)) : new Set())} />,
      width: '40px',
      cell: (r) => <Checkbox ariaLabel="Select row" checked={selected.has(r.key)} onChange={(on) => setSelected((s) => { const next = new Set(s); if (on) next.add(r.key); else next.delete(r.key); return next; })} />,
    },
    { id: 'existingTerm', header: 'Existing term', width: 'minmax(140px, 1fr)', sortKey: 'existingTerm', cell: (r) => <span className="tb-terms">{r.existingTerm ?? <span className="muted">—</span>}{r.existingId ? <span className="muted small"> · {r.existingId}</span> : null}</span> },
    { id: 'uploadedTerm', header: 'Uploaded term', width: 'minmax(140px, 1fr)', sortKey: 'uploadedTerm', cell: (r) => r.uploadedTerm ?? <span className="muted">—</span> },
    { id: 'language', header: 'Language', width: 'minmax(110px, 0.7fr)', sortKey: 'language', hideBelow: 760, cell: (r) => <span className="small">{r.language ?? ''}</span> },
    { id: 'kind', header: 'Change type', width: '140px', sortKey: 'kind', cell: (r) => <span className={cx('tb-kind', `is-${r.kind}`)} title={r.note}>{KIND_LABEL[r.kind]}</span> },
    { id: 'existingValue', header: 'Existing value', width: 'minmax(120px, 1fr)', hideBelow: 980, cell: (r) => (r.field ? <span className="small"><span className="muted">{r.field}: </span>{r.existingValue ?? '—'}</span> : <span className="small muted">{r.note}</span>) },
    { id: 'proposedValue', header: 'Proposed value', width: 'minmax(120px, 1fr)', hideBelow: 980, cell: (r) => <span className="small">{r.proposedValue ?? (r.kind === 'newEntry' ? r.note : '')}</span> },
    {
      id: 'action',
      header: 'Action',
      width: '190px',
      cell: (r) =>
        r.actions.length === 1 ? (
          <span className="small muted">{ACTION_LABEL[r.action]}</span>
        ) : (
          <Select aria-label="Action" value={r.action} onChange={(a) => setAction([r.key], a)} options={r.actions.map((a) => ({ value: a, label: ACTION_LABEL[a] }))} />
        ),
    },
  ];

  const bulkActions = [...new Set(rows.filter((r) => selected.has(r.key)).flatMap((r) => r.actions))];
  const readyToCompare = uploaded.entries.length > 0 && scopeChoice !== null && !uploads.some((u) => u.loading);

  return (
    <div className="tb-flow">
      <Card title="1 · Files" icon={Upload}>
        <div className={cx('tb-drop', dragging && 'is-over')} onDragOver={(e) => (e.preventDefault(), setDragging(true))} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
          <FileUp size={22} aria-hidden />
          <span>Drop terminology files here: .sdltb, .xlsx, .xls, .csv, .tbx or MultiTerm XML</span>
          <Button size="sm" onClick={() => input.current?.click()}>
            Browse files
          </Button>
          <input ref={input} type="file" multiple hidden accept=".sdltb,.xlsx,.xls,.csv,.tbx,.xml,.mtf" onChange={(e) => (void addFiles([...(e.target.files ?? [])]), (e.target.value = ''))} />
        </div>
        {uploads.map((u) => (
          <section key={u.id} className="tb-upload">
            <div className="tb-upload-head">
              <strong>{u.name}</strong>
              {u.loading ? <CatLoader label="Reading the file" size={28} className="tb-cat-inline" /> : u.error ? <span className="tb-kind is-conflict">Not read</span> : <span className="muted small">{u.entries ? count(u.entries.length, 'entry', 'entries') : count(u.tables![u.sheet].rows.length - headerIndex(u.tables![u.sheet]) - 1, 'row', 'rows')}</span>}
              <IconButton icon={Trash} label="Remove the file" size="sm" onClick={() => (setUploads(uploads.filter((x) => x.id !== u.id)), setPlan(null))} />
            </div>
            {u.error && (
              <p className="inline-note is-warning">
                <TriangleAlert size={14} aria-hidden />
                <span>{u.error}</span>
              </p>
            )}
            {u.notes.map((n) => (
              <p key={n} className="muted small">
                {n}
              </p>
            ))}
            {u.tables && <MappingEditor upload={u} infos={languages} fields={fields} onChange={(patch) => (setUploads(uploads.map((x) => (x.id === u.id ? { ...x, ...patch } : x))), setPlan(null))} />}
          </section>
        ))}
        {uploads.some((u) => u.tables) && (
          <div className="tb-row">
            <Field label="Between synonyms in a cell">
              <TextInput value={separator} onChange={(e) => (setSeparator(e.target.value), setPlan(null))} placeholder="none" />
            </Field>
            {uploaded.skipped > 0 && <span className="muted small">{uploaded.skipped} rows without a term in a mapped language are left out.</span>}
          </div>
        )}
      </Card>

      <Card title="2 · Synchronization" icon={GitCompareArrows} className="tb-roomy" subtitle={`${uploaded.entries.length} uploaded entries · ${fileLanguages.join(', ') || 'no languages mapped yet'}`}>
        <section className="tb-section tb-form-grid">
          <label className="tb-form-label" htmlFor="tb-sync-profile">
            Profile
          </label>
          <div className="tb-row">
            <Select id="tb-sync-profile" aria-label="Profile" className="tb-select" value={profileId} onChange={applyProfile} options={[{ value: '', label: 'No profile' }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]} />
            {profile && <Button onClick={updateProfile}>Save settings in {profile.name}</Button>}
          </div>
          <label className="tb-form-label" htmlFor="tb-sync-profile-name">
            Save as a new profile
          </label>
          <div className="tb-row">
            <TextInput id="tb-sync-profile-name" className="tb-input" placeholder="Profile name" value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} />
            <Button onClick={saveAsProfile} disabled={!newProfileName.trim()}>
              Save
            </Button>
          </div>
          <span className="tb-form-label">Mode</span>
          <div className="tb-stack">
            <SegmentedControl ariaLabel="Synchronization mode" value={mode} onChange={setMode} options={(['addOnly', 'addUpdate', 'full'] as SyncMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
            <p className="muted small">
              {mode === 'addOnly' ? 'New entries only; existing terminology is listed but not changed.' : mode === 'addUpdate' ? 'New entries, and changes to existing entries by the rules below (each row can be changed).' : 'Additions, changes, duplicates, conflicts, unchanged terminology and, for a complete file, terminology missing from it.'}
            </p>
          </div>
        </section>
        <section className="tb-section tb-form-grid">
          <span className="tb-form-label">The uploaded file is</span>
          <div className="tb-checks" role="radiogroup" aria-label="The uploaded file is">
            <label className="tb-radio">
              <input type="radio" name="scope" checked={scopeChoice === 'partial'} onChange={() => setScopeChoice('partial')} /> a partial update (terminology missing from it stays)
            </label>
            <label className="tb-radio">
              <input type="radio" name="scope" checked={scopeChoice === 'complete'} onChange={() => setScopeChoice('complete')} /> complete for the languages below: an authoritative replacement (terminology missing from it is listed{mode === 'full' ? '' : ' in Full synchronization only'})
            </label>
          </div>
          {scopeChoice === 'complete' && (
            <>
              <span className="tb-form-label">Complete for</span>
              <div className="tb-check-grid">
                {languages.map((l) => (
                  <Checkbox key={l.name} label={l.name} checked={scopeLanguages.includes(l.name)} onChange={(on) => setScopeLanguages(on ? [...scopeLanguages, l.name] : scopeLanguages.filter((x) => x !== l.name))} />
                ))}
              </div>
            </>
          )}
        </section>
        <section className="tb-section tb-form-grid">
          <label className="tb-form-label" htmlFor="tb-sync-field-rule">
            Changed field values
          </label>
          <Select id="tb-sync-field-rule" aria-label="Changed field values" className="tb-select" value={fieldRule} onChange={setFieldRule} options={(['fillEmpty', 'replace', 'merge', 'keep'] as FieldRule[]).map((r) => ({ value: r, label: RULE_LABEL[r] }))} />
          <span className="tb-form-label">Fields that tell meanings apart</span>
          {fields.some((f) => f.level === 'entry') ? (
            <div className="tb-check-grid">
              {fields
                .filter((f) => f.level === 'entry')
                .map((f) => (
                  <Checkbox key={f.name} label={f.name} checked={contextFields.includes(f.name)} onChange={(on) => setContextFields(on ? [...contextFields, f.name] : contextFields.filter((x) => x !== f.name))} />
                ))}
            </div>
          ) : (
            <span className="muted small">No entry fields in this termbase.</span>
          )}
          {statusField && (
            <>
              <label className="tb-form-label" htmlFor="tb-sync-obsolete">
                Obsolete terms: {statusField.name}
              </label>
              <Select id="tb-sync-obsolete" aria-label="Obsolete value" className="tb-select" value={obsoleteValue} onChange={setObsoleteValue} options={[{ value: '', label: 'Not offered' }, ...(statusField.picklist ?? []).map((v) => ({ value: v, label: v }))]} />
            </>
          )}
          <span className="tb-form-label">Matching</span>
          <Checkbox label="Case-sensitive matching" checked={caseSensitive} onChange={setCaseSensitive} />
        </section>
        <div className="tb-actions tb-actions-final">
          <Button variant="primary" icon={GitCompareArrows} onClick={() => void compare()} disabled={!readyToCompare || comparing}>
            Compare (dry run)
          </Button>
          {!readyToCompare && <span className="muted small">{uploaded.entries.length === 0 ? 'Upload a file and map its terms first.' : 'Choose whether the file is a partial update or complete.'}</span>}
        </div>
        {comparing && <CatLoader label="Reading the termbase and comparing" size={72} />}
        {compareError && (
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>The termbase could not be read: {compareError}</span>
          </p>
        )}
      </Card>

      {plan && totals && (
        <Card title="3 · Review" icon={ShieldCheck} subtitle={`${existing?.length ?? 0} entries in ${termbase.name} · nothing is changed before Apply`} padded={false} className="tb-review">
          <div className="tb-totals">
            {CHANGE_KINDS.map((k) => (
              <button key={k} type="button" className={cx('tb-total', kind === k && 'is-active')} onClick={() => setKind(kind === k ? ALL : k)}>
                <span className="num">{totals.found[k]}</span>
                <span className="small">{KIND_LABEL[k]}</span>
              </button>
            ))}
          </div>
          {plan.warnings.length > 0 && (
            <p className="inline-note is-warning">
              <TriangleAlert size={14} aria-hidden />
              <span>{plan.warnings.slice(0, 3).join(' ')}{plan.warnings.length > 3 ? ` (+${plan.warnings.length - 3} more)` : ''}</span>
            </p>
          )}
          <div className="tb-toolbar tb-review-bar">
            <SearchInput value={query} onChange={setQuery} placeholder="Search terms, fields and values" ariaLabel="Search the comparison" />
            <Select aria-label="Change type" className="tb-select" value={kind} onChange={setKind} options={[{ value: ALL, label: 'All change types' }, ...CHANGE_KINDS.map((k) => ({ value: k, label: `${KIND_LABEL[k]} (${totals.found[k]})` }))]} />
            {selected.size > 0 && (
              <Select aria-label="Action for the selected rows" className="tb-select" value="" onChange={(a) => a && setAction(selected, a as SyncAction)} options={[{ value: '', label: `Action for ${selected.size} selected…` }, ...bulkActions.map((a) => ({ value: a, label: ACTION_LABEL[a] }))]} />
            )}
            <Button size="sm" icon={FileDown} onClick={() => void saveReport(`${termbase.name} synchronization preview.csv`, planReport(plan))}>
              Change report
            </Button>
          </div>
          <div className="tb-review-table">
            <DataTable rows={rows} columns={columns} rowKey={(r) => r.key} rowHeight={44} ariaLabel="Comparison" sort={sort} onSort={(key) => setSort(sort?.key === key ? { key, direction: sort.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' })} empty={<EmptyState compact title="No rows" description="No row of this change type matches." />} />
          </div>
        </Card>
      )}

      {plan && totals && payload && (
        <Card title="4 · Apply" icon={Play}>
          <ul className="tb-summary">
            <li>{count(totals.added, 'new entry', 'new entries')}</li>
            <li>{count(totals.updated, 'entry updated', 'entries updated')}</li>
            {totals.obsolete > 0 && <li>{totals.obsolete} marked obsolete</li>}
            {totals.removedTerms > 0 && <li className="is-danger">{count(totals.removedTerms, 'term removed', 'terms removed')}</li>}
            {totals.deletedEntries > 0 && <li className="is-danger">{count(totals.deletedEntries, 'whole entry deleted', 'whole entries deleted')}, in all languages</li>}
          </ul>
          {serverEdits && (
            <p className="inline-note is-warning">
              <TriangleAlert size={14} aria-hidden />
              <span>
                {termbase.name} is on GroupShare: the Trados SDK cannot change its entries, and MultiTerm’s object model reaches GroupShare only with your GroupShare password, so a synchronization changes and deletes entries of local termbases only. New entries can be applied; change or delete existing ones one at a time in Search & edit (Edit, Delete entry: through Trados’ GroupShare connection) or in MultiTerm.
              </span>
            </p>
          )}
          {payload.additions.length > 0 && (
            <p className="inline-note">
              <Info size={14} aria-hidden />
              <span>New entries go through Trados’ termbase import; Fidelis counts only those it finds in the termbase afterwards. Where Trados’ import adds nothing, the result says so: add them with Add entry or in MultiTerm.</span>
            </p>
          )}
          <div className="tb-actions">
            <Button variant={destructive ? 'danger' : 'primary'} icon={Play} onClick={() => void apply(false)} disabled={serverEdits || applying}>
              {destructive ? `Apply (removes ${destructive})` : 'Apply'}
            </Button>
            {serverEdits && payload.additions.length > 0 && (
              <Button icon={Play} onClick={() => void apply(true)} disabled={applying}>
                Apply the new entries only
              </Button>
            )}
          </div>
          {applying && <CatLoader label="Applying the changes and reading them back" size={72} />}
          {result && (
            <div className="tb-result">
              <h3 className="tb-language-name">
                <CheckCircle2 size={15} aria-hidden /> Result, read back from the termbase
              </h3>
              <ul className="tb-summary">
                <li>{count(result.results.filter((r) => r.outcome === 'updated').length, 'entry updated', 'entries updated')}</li>
                <li>{count(result.results.filter((r) => r.outcome === 'deleted').length, 'entry deleted', 'entries deleted')}</li>
                <li>
                  {result.added.length} of {count(payload.additions.length, 'new entry', 'new entries')} added
                </li>
                {result.results.some((r) => r.outcome === 'skipped' || r.outcome === 'failed') && <li className="is-danger">{result.results.filter((r) => r.outcome === 'skipped' || r.outcome === 'failed').length} not changed (see below)</li>}
              </ul>
              {result.additionsMessage && <p className="inline-note is-warning"><TriangleAlert size={14} aria-hidden /><span>{result.additionsMessage}</span></p>}
              {result.results.filter((r) => r.outcome === 'skipped' || r.outcome === 'failed').slice(0, 20).map((r) => (
                <p key={r.entryId} className="small">
                  Entry {r.entryId}: {r.message}
                </p>
              ))}
              {result.backup && <p className="muted small">Copy of the termbase before the changes: {result.backup}</p>}
              {after && (
                <p className="small">
                  Compared again after applying: {count(planTotals(after).found.newEntry, 'new entry', 'new entries')}, {count(planTotals(after).found.newTerm + planTotals(after).found.fieldChange, 'difference', 'differences')} in existing entries and {count(planTotals(after).found.conflict, 'conflict', 'conflicts')} remain.
                </p>
              )}
              <div className="tb-actions">
                <Button size="sm" icon={FileDown} onClick={() => void saveReport(`${termbase.name} synchronization result.csv`, planReport(plan, new Map(result.results.map((r) => [r.entryId, r])), { added: result.added.length, requested: payload.additions.length, message: result.additionsMessage }))}>
                  Result report
                </Button>
                <Button size="sm" icon={RefreshCw} onClick={() => void compare()}>
                  Compare again
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

const ROLE_KINDS = [
  { value: 'ignore', label: 'Ignore' },
  { value: 'id', label: 'Entry ID' },
  { value: 'term', label: 'Terms' },
  { value: 'field', label: 'Field' },
] as const;

/** The column mapping of one uploaded sheet: what each column holds, with sample values; changed freely before comparing. */
function MappingEditor({ upload, infos, fields, onChange }: { upload: Upload; infos: { name: string; locale: string | null }[]; fields: ReturnType<typeof fieldInfos>; onChange: (patch: Partial<Upload>) => void }) {
  const languages = infos.map((l) => l.name);
  const table = upload.tables![upload.sheet];
  const h = headerIndex(table);
  const header = table.rows[h] ?? [];
  const samples = table.rows.slice(h + 1, h + 3);
  const set = (i: number, role: ColumnRole) => onChange({ mapping: header.map((_, j) => (j === i ? role : (upload.mapping[j] ?? { role: 'ignore' }))) });
  return (
    <div className="tb-mapping">
      {upload.tables!.length > 1 && (
        <Field label="Sheet">
          <Select aria-label="Sheet" className="tb-select" value={String(upload.sheet)} onChange={(v) => onChange({ sheet: Number(v), mapping: suggestMapping(upload.tables![Number(v)].rows[headerIndex(upload.tables![Number(v)])] ?? [], infos, fields) })} options={upload.tables!.map((t, i) => ({ value: String(i), label: t.name }))} />
        </Field>
      )}
      <table className="tb-preview-table">
        <thead>
          <tr>
            <th>Column</th>
            <th>Examples</th>
            <th>Holds</th>
          </tr>
        </thead>
        <tbody>
          {header.map((title, i) => {
            const role = upload.mapping[i] ?? { role: 'ignore' };
            return (
              <tr key={i}>
                <td>{title || <span className="muted">(no header)</span>}</td>
                <td className="small muted">{samples.map((r) => r[i]).filter(Boolean).join(' · ')}</td>
                <td>
                  <div className="tb-row">
                    <Select
                      aria-label={`What ${title || `column ${i + 1}`} holds`}
                      value={role.role}
                      onChange={(v) => set(i, v === 'term' ? { role: 'term', language: languages[0] ?? '' } : v === 'field' && fields[0] ? { role: 'field', name: fields[0].name, level: fields[0].level, language: fields[0].level === 'entry' ? undefined : languages[0] } : v === 'id' ? { role: 'id' } : { role: 'ignore' })}
                      options={ROLE_KINDS.filter((k) => k.value !== 'field' || fields.length > 0).map((k) => ({ value: k.value, label: k.label }))}
                    />
                    {role.role === 'field' && (
                      <Select aria-label="Field" value={role.name} onChange={(name) => { const f = fields.find((x) => x.name === name)!; set(i, { role: 'field', name, level: f.level, language: f.level === 'entry' ? undefined : (role.language ?? languages[0]) }); }} options={fields.map((f) => ({ value: f.name, label: `${f.name} (${f.level})` }))} />
                    )}
                    {(role.role === 'term' || (role.role === 'field' && role.level !== 'entry')) && (
                      <Select aria-label="Language" value={role.language ?? ''} onChange={(language) => set(i, { ...role, language } as ColumnRole)} options={languages.map((l) => ({ value: l, label: l }))} />
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
