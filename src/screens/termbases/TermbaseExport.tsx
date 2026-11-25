import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, FolderOpen, HardDriveDownload, Info, ListChecks, RefreshCw, TriangleAlert } from 'lucide-react';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { TradosTermbase } from '../../services/trados/types';
import { tablesToXlsx } from '../../qa/reportFormatters';
import {
  columnHeader,
  defaultColumns,
  dumpEntries,
  exportTable,
  filterEntries,
  languageCodes,
  toCsv,
  toMtf,
  toTbx,
  type ExchangeEntry,
  type ExportColumn,
  type ExportFormat,
  type FieldInfo,
} from '../../qa/termExchange';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { Checkbox, Field, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { cx } from '../../lib/cx';
import { Card, CatLoader, EmptyState } from '../../components/Layout';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { useProfiles } from './profileStore';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const LEVEL = { EntryLevel: 'entry', LanguageLevel: 'language', TermLevel: 'term' } as const;
const NONE = '__none__';

export function fieldInfos(termbase: TradosTermbase): FieldInfo[] {
  return (termbase.fields ?? []).map((f) => ({ name: f.name, level: LEVEL[f.level], picklist: f.picklist }));
}

/** UTF-16 with a byte order mark, as MultiTerm writes and reads its XML. */
export function utf16(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    bytes[2 + i * 2] = c & 0xff;
    bytes[3 + i * 2] = c >> 8;
  }
  return bytes;
}

const FORMAT_LABEL: Record<ExportFormat, string> = { sdltb: 'Termbase backup (.sdltb)', mtf: 'MultiTerm XML', tbx: 'TBX', xlsx: 'Excel', csv: 'CSV' };
const EXTENSION: Record<ExportFormat, string> = { sdltb: '.sdltb', mtf: '.xml', tbx: '.tbx', xlsx: '.xlsx', csv: '.csv' };
const time = (date: Date) => date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** The termbase as read for the export: its entries, the MultiTerm XML as read, how, when and at which revision. */
interface Read {
  entries: ExchangeEntry[];
  mtf: string;
  via?: 'export' | 'entries';
  expected?: number | null;
  at: Date;
  revision: number;
}

/**
 * Download / export: any termbase of the project, on its own (no upload, no synchronization). The native .sdltb is a
 * copy of a local termbase file. The other formats are terminology data: a local termbase read with Trados' export, a
 * GroupShare termbase read entry by entry through Trados' provider (it has no export), checked against the number of
 * entries Trados counts. Never a termbase backup. The termbase is only read.
 */
export function TermbaseExport({ project, termbase }: { project: TradosProject; termbase: TradosTermbase }) {
  const toast = useAppStore((s) => s.toast);
  const revision = useAppStore((s) => s.terminologyRevision);
  const [profiles, saveProfiles] = useProfiles();
  const [format, setFormat] = useState<ExportFormat>(termbase.local ? 'sdltb' : 'xlsx');
  const [read, setRead] = useState<Read | null>(null);
  const entries = read?.entries ?? null;
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const allLanguages = (termbase.languages ?? []).map((l) => l.name);
  const allFields = fieldInfos(termbase);
  const [languages, setLanguages] = useState<string[]>(allLanguages);
  const [fields, setFields] = useState<string[]>(allFields.map((f) => f.name));
  const [filterField, setFilterField] = useState(NONE);
  const [filterValue, setFilterValue] = useState('');
  const [textLanguage, setTextLanguage] = useState(allLanguages[0] ?? '');
  const [text, setText] = useState('');
  const [separator, setSeparator] = useState('; ');
  const [rowPerTerm, setRowPerTerm] = useState(false);
  const [columns, setColumns] = useState<(ExportColumn & { header: string; include: boolean })[] | null>(null);
  const [folder, setFolder] = useState('%DOWNLOADS%');
  const stamp = new Date().toISOString().slice(0, 10);
  const [fileName, setFileName] = useState(`${termbase.name} ${stamp}`);
  const [saving, setSaving] = useState(false);
  const [profileId, setProfileId] = useState(NONE);
  const picklistField = allFields.find((f) => f.name === filterField);
  const splitRef = useRef<HTMLDivElement>(null);
  const sidePanel = usePanelWidth('martell.termbaseExportWidth');

  const readTermbase = async () => {
    if (reading) return;
    const started = revision;
    setReading(true);
    setReadError(null);
    try {
      const dump = await services.termbases!.dump(project, termbase.name);
      // A tick first, so the loader shows while a large termbase is parsed.
      await new Promise((r) => setTimeout(r, 0));
      setRead({ entries: dumpEntries(dump), mtf: dump.mtf, via: dump.via, expected: dump.expected, at: new Date(), revision: started });
    } catch (error) {
      // A termbase read before stays, with the error.
      setReadError(messageOf(error));
    } finally {
      setReading(false);
    }
  };

  const selected = useMemo(() => {
    if (!entries) return [];
    const needle = text.trim().toLocaleLowerCase();
    const matching = needle ? entries.filter((e) => e.languages.some((l) => l.name === textLanguage && l.terms.some((t) => t.value.toLocaleLowerCase().includes(needle)))) : entries;
    return filterEntries(matching, { languages, fields, filter: filterField !== NONE && filterValue ? { field: filterField, value: filterValue } : undefined });
  }, [entries, text, textLanguage, languages, fields, filterField, filterValue]);
  // The whole termbase, every language and field: MultiTerm XML is written as read, cross references and all.
  const complete = Boolean(entries) && languages.length === allLanguages.length && fields.length === allFields.length && filterField === NONE && !text.trim();

  const baseColumns = useMemo(() => defaultColumns(languages, allFields.filter((f) => fields.includes(f.name))), [languages, fields, allFields]);
  const shownColumns = columns ?? baseColumns.map((c) => ({ ...c, header: columnHeader(c), include: true }));
  const table = useMemo(() => {
    const used = shownColumns.filter((c) => c.include);
    const t = exportTable(selected, used, { separator, rowPerTerm });
    return { header: used.map((c) => c.header), rows: t.rows };
  }, [selected, shownColumns, separator, rowPerTerm]);
  const termCount = selected.reduce((n, e) => n + e.languages.reduce((m, l) => m + l.terms.length, 0), 0);

  const move = (i: number, by: number) => {
    const next = [...shownColumns];
    const [c] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + by)), 0, c);
    setColumns(next);
  };

  const content = (): Uint8Array => {
    const infos = termbase.languages ?? [];
    if (format === 'mtf') return utf16(complete && read ? read.mtf : toMtf(selected, infos, languageCodes(entries ?? [])));
    if (format === 'tbx') return new TextEncoder().encode(toTbx(selected, infos, `${termbase.name}: terminology exported by Fidelis`));
    if (format === 'csv') return new TextEncoder().encode(toCsv(table.header, table.rows));
    return tablesToXlsx([{ name: termbase.name, header: table.header, rows: table.rows }]);
  };

  const pick = async () => {
    const chosen = await services.platform.pickFolder?.(folder);
    if (chosen) setFolder(chosen);
  };

  const save = async () => {
    setSaving(true);
    try {
      const path =
        format === 'sdltb'
          ? await services.termbases!.copyFile(project, termbase.name, folder)
          : await services.platform.saveReportFile!(folder, `${fileName.trim() || termbase.name}${EXTENSION[format]}`, content());
      toast({
        tone: 'success',
        title: format === 'sdltb' ? 'Termbase file copied' : 'Terminology exported',
        description: format === 'sdltb' ? path : `${selected.length} entries, ${termCount} terms: ${path}`,
      });
      void services.platform.revealInFolder(path).catch(() => undefined);
    } catch (error) {
      toast({ tone: 'error', title: 'The export was not saved', description: messageOf(error), error, component: 'termbase' });
    } finally {
      setSaving(false);
    }
  };

  const loadProfile = (id: string) => {
    setProfileId(id);
    const p = profiles.find((x) => x.id === id)?.export;
    if (!p) return;
    setFormat(p.format === 'sdltb' && !termbase.local ? 'mtf' : p.format);
    setSeparator(p.separator);
    setRowPerTerm(p.rowPerTerm);
    if (p.languages) setLanguages(p.languages.filter((l) => allLanguages.includes(l)));
    if (p.fields) setFields(p.fields.filter((f) => allFields.some((x) => x.name === f)));
    setColumns(null);
  };
  const saveToProfile = () => {
    const p = profiles.find((x) => x.id === profileId);
    if (!p) return;
    saveProfiles(profiles.map((x) => (x.id === p.id ? { ...x, export: { format, separator, rowPerTerm, languages, fields } } : x)));
    toast({ tone: 'success', title: `Export settings saved in ${p.name}` });
  };

  const formats: ExportFormat[] = termbase.local ? ['sdltb', 'mtf', 'tbx', 'xlsx', 'csv'] : ['mtf', 'tbx', 'xlsx', 'csv'];
  const spreadsheet = format === 'xlsx' || format === 'csv';
  const destinationReady = folder.trim() && (format === 'sdltb' || (entries && selected.length > 0));
  const how = termbase.local ? 'Read with Trados’ export.' : 'Read entry by entry through Trados’ GroupShare provider (it has no export), with your GroupShare rights.';
  const stale = read !== null && read.revision !== revision;

  return (
    <div className="tb-flow">
      <div className="tb-export" ref={splitRef} style={sidePanel.style}>
        <div className="tb-export-main">
          <Card title="Format" icon={Download} actions={profiles.length > 0 && <Select aria-label="Profile" className="tb-select" value={profileId} onChange={loadProfile} options={[{ value: NONE, label: 'Settings of a profile…' }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]} />}>
            <SegmentedControl size="sm" ariaLabel="Export format" value={format} onChange={setFormat} options={formats.map((f) => ({ value: f, label: FORMAT_LABEL[f] }))} />
            <p className="inline-note tb-hint">
              <Info size={14} aria-hidden />
              <span>
                {format === 'sdltb'
                  ? 'A copy of the termbase file itself: the native backup, with its definition, entries and history. The termbase is not changed.'
                  : `Terminology data: entries, languages, terms, their fields and history. Not a termbase backup: the definition, layouts and filters are not in it.${termbase.local ? '' : ' A GroupShare termbase has no file Fidelis can copy, so .sdltb is not offered.'}`}
              </span>
            </p>
          </Card>

          {format !== 'sdltb' && (
            <Card
              title="Contents"
              icon={ListChecks}
              className="tb-roomy"
              subtitle={read ? `${read.entries.length} entries${read.expected != null ? ` (Trados counts ${read.expected})` : ''} · read ${time(read.at)}` : undefined}
              actions={
                read && (
                  <Button size="sm" icon={RefreshCw} onClick={() => void readTermbase()} disabled={reading}>
                    Read again
                  </Button>
                )
              }
            >
              {reading ? (
                <CatLoader label="Reading the termbase" size={72} />
              ) : !entries ? (
                <div className="tb-actions">
                  <Button variant="primary" icon={RefreshCw} onClick={() => void readTermbase()}>
                    Read the termbase
                  </Button>
                  <span className="muted small">{how}</span>
                </div>
              ) : (
                <>
                  {stale && (
                    <p className="inline-note is-warning tb-hint">
                      <TriangleAlert size={14} aria-hidden />
                      <span>The termbase was changed in Fidelis after it was read: read it again to export it as it is now.</span>
                    </p>
                  )}
                  <section className="tb-section">
                    <div className="tb-section-head">
                      <h4 className="tb-section-title">Languages</h4>
                      <span className="muted small">
                        {languages.length} of {allLanguages.length}
                      </span>
                    </div>
                    <div className="tb-check-grid">
                      {allLanguages.map((l) => (
                        <Checkbox key={l} label={l} checked={languages.includes(l)} onChange={(on) => (setColumns(null), setLanguages(on ? [...languages, l] : languages.filter((x) => x !== l)))} />
                      ))}
                    </div>
                  </section>
                  <section className="tb-section">
                    <div className="tb-section-head">
                      <h4 className="tb-section-title">Fields</h4>
                      <span className="muted small">
                        {fields.length} of {allFields.length}
                      </span>
                      {allFields.length > 1 && (
                        <span className="tb-section-links">
                          <button type="button" className="link-btn" onClick={() => (setColumns(null), setFields(allFields.map((f) => f.name)))} disabled={fields.length === allFields.length}>
                            All
                          </button>
                          <button type="button" className="link-btn" onClick={() => (setColumns(null), setFields([]))} disabled={fields.length === 0}>
                            None
                          </button>
                        </span>
                      )}
                    </div>
                    {allFields.length === 0 ? (
                      <span className="muted small">The termbase defines no fields.</span>
                    ) : (
                      <div className="tb-check-grid">
                        {allFields.map((f) => (
                          <Checkbox
                            key={f.name}
                            label={
                              <span className="tb-check-label">
                                {f.name} <span className="tb-level">{f.level}</span>
                              </span>
                            }
                            checked={fields.includes(f.name)}
                            onChange={(on) => (setColumns(null), setFields(on ? [...fields, f.name] : fields.filter((x) => x !== f.name)))}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                  <section className="tb-section">
                    <div className="tb-section-head">
                      <h4 className="tb-section-title">Entries</h4>
                      <span className="muted small">{selected.length === entries.length ? 'all' : `${selected.length} of ${entries.length}`}</span>
                    </div>
                    <div className="tb-form-grid">
                      <span className="tb-form-label">With the field</span>
                      <div className="tb-row">
                        <Select aria-label="Field" className="tb-select" value={filterField} onChange={(v) => (setFilterField(v), setFilterValue(''))} options={[{ value: NONE, label: 'Any field value' }, ...allFields.map((f) => ({ value: f.name, label: f.name }))]} />
                        {filterField !== NONE &&
                          (picklistField?.picklist?.length ? (
                            <Select aria-label="Value" className="tb-select" value={filterValue} onChange={setFilterValue} options={[{ value: '', label: 'Choose a value' }, ...picklistField.picklist.map((v) => ({ value: v, label: v }))]} />
                          ) : (
                            <TextInput aria-label="Value" placeholder="Value" className="tb-input" value={filterValue} onChange={(e) => setFilterValue(e.target.value)} />
                          ))}
                      </div>
                      <span className="tb-form-label">With a term containing</span>
                      <div className="tb-row">
                        <Select aria-label="Language" className="tb-select" value={textLanguage} onChange={setTextLanguage} options={allLanguages.map((l) => ({ value: l, label: l }))} />
                        <TextInput aria-label="Text" placeholder="Any term" className="tb-input" value={text} onChange={(e) => setText(e.target.value)} />
                      </div>
                    </div>
                  </section>
                  {spreadsheet && (
                    <>
                      <section className="tb-section">
                        <div className="tb-section-head">
                          <h4 className="tb-section-title">Layout</h4>
                        </div>
                        <div className="tb-form-grid">
                          <label className="tb-form-label" htmlFor="tb-separator">
                            Between synonyms
                          </label>
                          <div className="tb-row">
                            <TextInput id="tb-separator" className="tb-separator" value={separator} onChange={(e) => setSeparator(e.target.value)} />
                            <Checkbox label="One row per term of the first language" checked={rowPerTerm} onChange={setRowPerTerm} />
                          </div>
                        </div>
                      </section>
                      <section className="tb-section">
                        <div className="tb-section-head">
                          <h4 className="tb-section-title">Columns</h4>
                          <span className="muted small">
                            {shownColumns.filter((c) => c.include).length} of {shownColumns.length} included · order and headers as in the file
                          </span>
                        </div>
                        <ol className="tb-columns">
                          {shownColumns.map((c, i) => {
                            const source = columnHeader(c);
                            return (
                              <li key={`${source}-${i}`} className={cx(!c.include && 'is-off')}>
                                <Checkbox ariaLabel={`Include ${c.header}`} checked={c.include} onChange={(on) => setColumns(shownColumns.map((x, j) => (j === i ? { ...x, include: on } : x)))} />
                                <span className="tb-column-num num muted">{i + 1}</span>
                                <TextInput aria-label={`Header of ${source}`} className="tb-column-header" value={c.header} onChange={(e) => setColumns(shownColumns.map((x, j) => (j === i ? { ...x, header: e.target.value } : x)))} />
                                <span className="tb-column-source muted small" title={source}>
                                  {c.header !== source ? source : ''}
                                </span>
                                <span className="tb-column-move">
                                  <IconButton icon={ArrowUp} label="Move up" size="sm" onClick={() => move(i, -1)} disabled={i === 0} />
                                  <IconButton icon={ArrowDown} label="Move down" size="sm" onClick={() => move(i, 1)} disabled={i === shownColumns.length - 1} />
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      </section>
                    </>
                  )}
                </>
              )}
              {readError && (
                <p className="inline-note is-warning tb-hint">
                  <TriangleAlert size={14} aria-hidden />
                  <span>
                    The termbase could not be read: {readError}
                    {read ? ` The termbase read at ${time(read.at)} is shown.` : ''}
                  </span>
                </p>
              )}
            </Card>
          )}
        </div>

        <SplitHandle containerRef={splitRef} width={sidePanel.width} onChange={sidePanel.setWidth} />

        <div className="tb-export-side">
          {format !== 'sdltb' && entries && !reading && (
            <Card title="Preview" subtitle={`${selected.length} entries · ${termCount} terms${spreadsheet ? ` · ${table.rows.length} rows` : ''}`}>
              {selected.length === 0 ? (
                <EmptyState compact title="Nothing to export" description="No entry has terms in the chosen languages with the chosen filters." />
              ) : spreadsheet ? (
                <div className="tb-preview">
                  <table className="tb-preview-table">
                    <thead>
                      <tr>
                        {table.header.map((h, i) => (
                          <th key={i}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.slice(0, 8).map((r, i) => (
                        <tr key={i}>
                          {r.map((v, j) => (
                            <td key={j}>{v}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  {format === 'mtf' && complete && <p className="muted small">The complete termbase: written as read, cross references included.</p>}
                  <pre className="tb-preview-text">{(format === 'mtf' ? toMtf(selected.slice(0, 3), termbase.languages ?? [], languageCodes(entries)) : toTbx(selected.slice(0, 3), termbase.languages ?? [], termbase.name)).slice(0, 2400)}</pre>
                </>
              )}
            </Card>
          )}

          <Card title="Destination" icon={HardDriveDownload}>
            <Field label="Folder">
              <div className="tb-row">
                <TextInput aria-label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)} />
                {services.platform.pickFolder && (
                  <Button size="sm" icon={FolderOpen} onClick={() => void pick()}>
                    Browse
                  </Button>
                )}
              </div>
            </Field>
            {format !== 'sdltb' && (
              <Field label="File name">
                <TextInput value={fileName} onChange={(e) => setFileName(e.target.value)} suffix={EXTENSION[format]} />
              </Field>
            )}
            <p className="muted small">%DOWNLOADS% is your Downloads folder. An existing file is never replaced: the new one gets a number. The termbase is not changed.</p>
            <div className="tb-actions">
              <Button variant="primary" icon={Download} onClick={() => void save()} loading={saving} disabled={!destinationReady || reading}>
                {format === 'sdltb' ? 'Copy termbase file' : `Download ${FORMAT_LABEL[format]}`}
              </Button>
              {profileId !== NONE && (
                <Button size="sm" onClick={saveToProfile} disabled={format === 'sdltb'}>
                  Save these settings in the profile
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
