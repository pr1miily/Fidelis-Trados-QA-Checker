import { attr, child, elements, localName, parseXml, textContent, type XmlElement } from '../data/xml';
import { readXlsx } from '../data/xlsx';
import { TRADOS_LANGUAGES } from './markets';
import type { TermbaseDump, TermbaseSyncEdit } from '../services/trados/types';

/*
 * Terminology exchange for Termbase Management: termbase entries in one neutral form, read from MultiTerm XML (the
 * termbase as Trados exports it), TBX, CSV and Excel files; compared with a termbase into a synchronization plan the
 * user reviews; written back as the changes the plug-in applies, or exported again in any of the formats.
 */

export type Fields = Record<string, string>;
/** Who created or changed an entry or term, and when (MultiTerm XML transacGrp). */
export interface ExchangeHistory {
  /** "origination" or "modification", as MultiTerm writes it. */
  type: string;
  name: string;
  date: string;
}
export interface ExchangeTerm {
  value: string;
  fields: Fields;
  history?: ExchangeHistory[];
}
export interface ExchangeLanguage {
  /** The termbase's name of the language index ("English (United States)"). */
  name: string;
  /** Its code as the file or termbase gives it ("EN-US", "en-US"). */
  code?: string;
  fields: Fields;
  terms: ExchangeTerm[];
}
export interface ExchangeEntry {
  /** The termbase entry number (MultiTerm XML, an ID column, TBX ids "c12"). */
  id?: number;
  fields: Fields;
  languages: ExchangeLanguage[];
  history?: ExchangeHistory[];
  /** Where it came from, for the review ("row 12", "entry 3"). */
  origin?: string;
}
/** A termbase language index: its name and locale. */
export interface LanguageInfo {
  name: string;
  locale: string | null;
}
export type Level = 'entry' | 'language' | 'term';
export interface FieldInfo {
  name: string;
  level: Level;
  picklist?: string[];
}

// ---------------------------------------------------------------- reading

function descrips(element: XmlElement): Fields {
  const fields: Fields = {};
  for (const group of elements(element, 'descripGrp')) {
    const descrip = child(group, 'descrip');
    const type = attr(descrip, 'type');
    if (!type) continue;
    const value = textContent(descrip).trim();
    fields[type] = fields[type] ? `${fields[type]}; ${value}` : value;
  }
  return fields;
}

function history(element: XmlElement): ExchangeHistory[] {
  return elements(element, 'transacGrp').map((group) => {
    const transac = child(group, 'transac');
    return { type: attr(transac, 'type') ?? '', name: textContent(transac).trim(), date: textContent(child(group, 'date')).trim() };
  });
}

/** MultiTerm XML (MTF): the termbase as Trados exports it, or a file in that format. */
export function parseMtf(xml: string): ExchangeEntry[] {
  const root = parseXml(xml.replace(/^﻿/, ''));
  const concepts = localName(root.name) === 'conceptGrp' ? [root] : elements(root, 'conceptGrp');
  return concepts.map((concept, i) => ({
    id: Number(textContent(child(concept, 'concept'))) || undefined,
    fields: descrips(concept),
    history: history(concept),
    origin: `entry ${i + 1}`,
    languages: elements(concept, 'languageGrp')
      .map((group) => {
        const language = child(group, 'language');
        return {
          name: attr(language, 'type') ?? '',
          code: attr(language, 'lang'),
          fields: descrips(group),
          terms: elements(group, 'termGrp')
            .map((termGrp) => ({ value: textContent(child(termGrp, 'term')).trim(), fields: descrips(termGrp), history: history(termGrp) }))
            .filter((t) => t.value),
        };
      })
      .filter((l) => l.terms.length > 0),
  }));
}

/** A termbase read in full (Trados' export, or every entry read through its provider); fewer entries than Trados counts: refused. */
export function dumpEntries(dump: TermbaseDump): ExchangeEntry[] {
  const entries = parseMtf(dump.mtf);
  if (dump.expected != null && entries.length < dump.expected) {
    throw new Error(`Only ${entries.length} of the ${dump.expected} entries Trados counts in the termbase were read. Nothing is exported or compared from an incomplete read: read it again.`);
  }
  return entries;
}

/** The termbase language for a code or name: exact locale, then the same language without region, then by name. */
export function matchLanguage(token: string, languages: LanguageInfo[]): LanguageInfo | undefined {
  const t = token.trim().toLowerCase().replace(/_/g, '-');
  if (!t) return undefined;
  const byName = languages.find((l) => l.name.toLowerCase() === t);
  if (byName) return byName;
  const byLocale = languages.find((l) => l.locale?.toLowerCase() === t);
  if (byLocale) return byLocale;
  // A Trados language name or code ("German (Germany)", "de-de").
  const known = TRADOS_LANGUAGES.find((l) => l.code.toLowerCase() === t || l.name.toLowerCase() === t);
  const code = (known?.code ?? (/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(t) ? t : '')).toLowerCase();
  if (!code) return undefined;
  const exact = languages.find((l) => l.locale?.toLowerCase() === code);
  if (exact) return exact;
  const primary = code.split('-')[0];
  const sameLanguage = languages.filter((l) => l.locale?.toLowerCase().split('-')[0] === primary);
  return sameLanguage.length === 1 ? sameLanguage[0] : sameLanguage.find((l) => !l.locale?.includes('-'));
}

/** TBX (v2 martif or v3 tbx): termEntry/conceptEntry, langSet/langSec, tig/ntig/termSec. */
export function parseTbx(xml: string, languages: LanguageInfo[]): { entries: ExchangeEntry[]; unknownLanguages: string[] } {
  const root = parseXml(xml.replace(/^﻿/, ''));
  const unknown = new Set<string>();
  const found: XmlElement[] = [];
  const visit = (element: XmlElement) => {
    for (const node of element.children) {
      if (typeof node === 'string') continue;
      if (localName(node.name) === 'termEntry' || localName(node.name) === 'conceptEntry') found.push(node);
      else visit(node);
    }
  };
  visit(root);
  const typed = (element: XmlElement, names: string[]): Fields => {
    const fields: Fields = {};
    const add = (e: XmlElement) => {
      const type = attr(e, 'type');
      if (!type) return;
      const value = textContent(e).trim();
      fields[type] = fields[type] ? `${fields[type]}; ${value}` : value;
    };
    for (const e of element.children) {
      if (typeof e === 'string') continue;
      if (names.includes(localName(e.name))) add(e);
      if (localName(e.name) === 'descripGrp') for (const d of elements(e)) if (names.includes(localName(d.name))) add(d);
    }
    return fields;
  };
  const entries = found.map((entry, i): ExchangeEntry => {
    const rawId = attr(entry, 'id') ?? '';
    const id = Number(rawId.replace(/^\D+/, ''));
    const byName = new Map<string, ExchangeLanguage>();
    for (const langSet of elements(entry).filter((e) => ['langSet', 'langSec'].includes(localName(e.name)))) {
      const code = attr(langSet, 'xml:lang') ?? attr(langSet, 'lang') ?? '';
      const language = matchLanguage(code, languages);
      if (!language) {
        unknown.add(code);
        continue;
      }
      const target = byName.get(language.name) ?? { name: language.name, code, fields: {}, terms: [] };
      Object.assign(target.fields, typed(langSet, ['descrip', 'note']));
      for (const tig of elements(langSet).filter((e) => ['tig', 'ntig', 'termSec'].includes(localName(e.name)))) {
        const termGrp = child(tig, 'termGrp') ?? tig;
        const value = textContent(child(termGrp, 'term')).trim();
        if (value) target.terms.push({ value, fields: { ...typed(termGrp, ['termNote', 'descrip', 'note']), ...typed(tig, ['termNote', 'descrip', 'note']) } });
      }
      byName.set(language.name, target);
    }
    return { id: Number.isFinite(id) && id > 0 ? id : undefined, fields: typed(entry, ['descrip', 'note']), languages: [...byName.values()].filter((l) => l.terms.length > 0), origin: `entry ${i + 1}${rawId ? ` (${rawId})` : ''}` };
  });
  return { entries, unknownLanguages: [...unknown].filter(Boolean) };
}

/** CSV with the delimiter of its first line (comma, semicolon, tab, bar); quoted cells; a BOM is dropped. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const outside = firstLine.replace(/"[^"]*"/g, '');
  const delimiter = [',', ';', '\t', '|'].reduce((best, d) => (outside.split(d).length > outside.split(best).length ? d : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** A sheet of rows (the first row with text is the header). */
export interface Table {
  name: string;
  rows: string[][];
}

/** The tables of an uploaded file: each visible sheet of a workbook, or the one table of a CSV file. */
export async function tablesOf(fileName: string, bytes: Uint8Array): Promise<Table[]> {
  if (/\.csv$/i.test(fileName)) return [{ name: fileName, rows: parseCsv(new TextDecoder('utf-8').decode(bytes)) }];
  const workbook = await readXlsx(bytes);
  return workbook.sheets
    .filter((s) => s.state === 'visible' && s.rows.length > 0)
    .map((sheet) => ({
      name: sheet.name,
      rows: sheet.rows.filter((r) => !r.hidden).map((r) => Array.from({ length: sheet.columnCount }, (_, c) => (r.cells.get(c + 1) ?? '').trim())),
    }))
    .filter((t) => t.rows.some((r) => r.some(Boolean)));
}

// ---------------------------------------------------------------- column mapping

export type ColumnRole =
  | { role: 'ignore' }
  | { role: 'id' }
  | { role: 'term'; language: string }
  | { role: 'field'; name: string; level: Level; language?: string };

const ID_HEADER = /^(entry|concept|term ?entry|record)?\s*(id|no\.?|number|#|nr\.?)$/i;

/**
 * A mapping for each column from its header: the entry number, a language (by the termbase's language names, locale
 * codes or Trados' language names and codes), a field of the termbase (also "Status (en-US)", "English - Status"
 * for the field of one language's terms), or ignored. The user checks and changes it before anything is compared.
 */
export function suggestMapping(header: string[], languages: LanguageInfo[], fields: FieldInfo[]): ColumnRole[] {
  const fieldOf = (text: string) => fields.find((f) => f.name.toLowerCase() === text.trim().toLowerCase());
  const used = new Set<string>();
  return header.map((raw): ColumnRole => {
    const h = raw.trim();
    if (!h) return { role: 'ignore' };
    if (ID_HEADER.test(h)) return { role: 'id' };
    const language = matchLanguage(h, languages);
    if (language && !used.has(language.name)) {
      used.add(language.name);
      return { role: 'term', language: language.name };
    }
    const field = fieldOf(h);
    if (field) return { role: 'field', name: field.name, level: field.level };
    // "Status (en-US)", "English - Status", "Status: German", "de_Status" (a hyphen inside a code such as en-US stays)
    const pairs = [/^(.*?)\s*\(([^)]+)\)\s*$/, /^(.*?)\s+[-–:|/]\s+(.*)$/, /^(.*?):\s*(.*)$/, /^([^_]+)_(.+)$/]
      .map((pattern) => pattern.exec(h))
      .filter((m): m is RegExpExecArray => m !== null);
    for (const [, a, b] of pairs) {
      for (const [l, f] of [
        [matchLanguage(a, languages), fieldOf(b)],
        [matchLanguage(b, languages), fieldOf(a)],
      ] as const) {
        if (l && f) return f.level === 'entry' ? { role: 'field', name: f.name, level: 'entry' } : { role: 'field', name: f.name, level: f.level, language: l.name };
      }
    }
    return { role: 'ignore' };
  });
}

/** The header row of a table: the first row with text. */
export function headerIndex(table: Table): number {
  const i = table.rows.findIndex((r) => r.some((v) => v.trim() !== ''));
  return i < 0 ? 0 : i;
}

export interface MappingOptions {
  /** Between synonyms in one cell ("" for none). */
  separator: string;
}

/** Entries from the rows under the header, by the mapping. Rows without a term are left out (counted). */
export function entriesFromTable(table: Table, mapping: ColumnRole[], options: MappingOptions): { entries: ExchangeEntry[]; skipped: number } {
  const start = headerIndex(table) + 1;
  const split = (value: string) => (options.separator ? value.split(options.separator) : [value]).map((v) => v.trim()).filter(Boolean);
  const firstLanguage = mapping.find((m): m is { role: 'term'; language: string } => m.role === 'term')?.language;
  const entries: ExchangeEntry[] = [];
  let skipped = 0;
  table.rows.slice(start).forEach((row, i) => {
    const entry: ExchangeEntry = { fields: {}, languages: [], origin: `${table.name} row ${start + i + 1}` };
    const languageOf = (name: string) => {
      let l = entry.languages.find((x) => x.name === name);
      if (!l) entry.languages.push((l = { name, fields: {}, terms: [] }));
      return l;
    };
    mapping.forEach((m, c) => {
      const value = (row[c] ?? '').trim();
      if (!value) return;
      if (m.role === 'id') {
        const id = Number(value.replace(/^\D+/, ''));
        if (Number.isFinite(id) && id > 0) entry.id = id;
      } else if (m.role === 'term') languageOf(m.language).terms.push(...split(value).map((v) => ({ value: v, fields: {} })));
    });
    mapping.forEach((m, c) => {
      const value = (row[c] ?? '').trim();
      if (!value || m.role !== 'field') return;
      if (m.level === 'entry') entry.fields[m.name] = value;
      else {
        const target = m.language ?? firstLanguage;
        if (!target) return;
        const language = languageOf(target);
        if (m.level === 'language') language.fields[m.name] = value;
        else language.terms.forEach((t) => (t.fields[m.name] = value));
      }
    });
    entry.languages = entry.languages.filter((l) => l.terms.length > 0);
    if (entry.languages.length === 0) skipped++;
    else entries.push(entry);
  });
  return { entries, skipped };
}

// ---------------------------------------------------------------- comparison

export type SyncMode = 'addOnly' | 'addUpdate' | 'full';
export type ChangeKind = 'newEntry' | 'newTerm' | 'fieldChange' | 'unchanged' | 'duplicate' | 'conflict' | 'missingTerm' | 'missingEntry';
export type SyncAction = 'add' | 'skip' | 'keep' | 'replace' | 'merge' | 'addTerm' | 'addAsNewEntry' | 'markObsolete' | 'removeTerm' | 'deleteEntry';
export type FieldRule = 'replace' | 'keep' | 'fillEmpty' | 'merge';

export interface SyncOptions {
  mode: SyncMode;
  /** Full synchronization only: the file holds all terminology of scopeLanguages (removals are proposed only then). */
  complete: boolean;
  scopeLanguages: string[];
  caseSensitive: boolean;
  /** Fields that tell meanings apart (Definition, Subject…): entries whose values differ are not taken as the same concept. */
  contextFields: string[];
  /** What a changed field value does by default (each row can be changed). */
  fieldRule: FieldRule;
  /** The status field and its value for obsolete terms, when the termbase has one. */
  obsolete?: { field: string; value: string };
}

export interface SyncRow {
  key: string;
  kind: ChangeKind;
  language?: string;
  existingId?: number;
  uploadedIndex?: number;
  existingTerm?: string;
  uploadedTerm?: string;
  field?: string;
  level?: Level;
  existingValue?: string;
  proposedValue?: string;
  note?: string;
  actions: SyncAction[];
  action: SyncAction;
}

export interface SyncPlan {
  rows: SyncRow[];
  warnings: string[];
}

export const CHANGE_KINDS: ChangeKind[] = ['newEntry', 'newTerm', 'fieldChange', 'unchanged', 'duplicate', 'conflict', 'missingTerm', 'missingEntry'];

export function normalizeTerm(value: string, locale: string | null | undefined, caseSensitive: boolean): string {
  const text = value.normalize('NFC').replace(/[  -​  　]/g, ' ').replace(/\s+/g, ' ').trim();
  if (caseSensitive) return text;
  try {
    return text.toLocaleLowerCase(locale ?? undefined);
  } catch {
    return text.toLowerCase();
  }
}

/**
 * The synchronization plan: what the uploaded entries would add or change in the termbase, row by row, each with the
 * actions the user can choose and a default that never removes, and never overwrites more than the mode and rules say.
 * Entries are matched by entry number first, then by a term in the same language. A match on terms of one language
 * alone, whose other shared languages have no term in common and whose context fields differ, is a conflict (another
 * meaning), never an update: matching source terms alone never overwrite anything.
 */
export function compareEntries(existing: ExchangeEntry[], uploaded: ExchangeEntry[], languages: LanguageInfo[], options: SyncOptions): SyncPlan {
  const localeOf = (name: string) => languages.find((l) => l.name === name)?.locale ?? null;
  const norm = (value: string, language: string) => normalizeTerm(value, localeOf(language), options.caseSensitive);
  const byId = new Map(existing.filter((e) => e.id).map((e) => [e.id!, e]));
  const byTerm = new Map<string, ExchangeEntry[]>();
  for (const e of existing)
    for (const l of e.languages)
      for (const t of l.terms) {
        const key = `${l.name}\u0001${norm(t.value, l.name)}`;
        const list = byTerm.get(key) ?? [];
        if (!list.includes(e)) list.push(e);
        byTerm.set(key, list);
      }
  const rows: SyncRow[] = [];
  const warnings: string[] = [];
  const matched = new Set<ExchangeEntry>();
  const signatures = new Map<string, number>();
  const updating = options.mode !== 'addOnly';
  const removing = options.mode === 'full' && options.complete;
  const scope = new Set(options.scopeLanguages);
  let n = 0;
  const push = (row: Omit<SyncRow, 'key'>) => rows.push({ key: `r${n++}`, ...row });
  const termsOf = (e: ExchangeEntry, language: string) => e.languages.find((l) => l.name === language)?.terms ?? [];
  const contextDiffers = (a: ExchangeEntry, b: ExchangeEntry) =>
    options.contextFields.some((f) => a.fields[f] && b.fields[f] && normalizeTerm(a.fields[f], null, false) !== normalizeTerm(b.fields[f], null, false));
  const fieldRows = (was: Fields, now: Fields, place: { existingId: number; uploadedIndex: number; language?: string; existingTerm?: string; level: Level }) => {
    let count = 0;
    for (const [field, value] of Object.entries(now)) {
      const before = was[field] ?? '';
      if (normalizeTerm(before, null, true) === normalizeTerm(value, null, true)) continue;
      count++;
      const rule: SyncAction = !before ? (options.fieldRule === 'keep' ? 'keep' : 'replace') : options.fieldRule === 'fillEmpty' || options.fieldRule === 'keep' ? 'keep' : options.fieldRule;
      push({ kind: 'fieldChange', ...place, field, existingValue: before || undefined, proposedValue: value, actions: updating ? ['replace', 'merge', 'keep'] : ['keep'], action: updating ? rule : 'keep' });
    }
    return count;
  };

  uploaded.forEach((u, index) => {
    const signature = u.languages
      .map((l) => `${l.name}:${l.terms.map((t) => norm(t.value, l.name)).sort().join('|')}`)
      .sort()
      .join('\u0002');
    const repeated = signatures.get(signature);
    if (repeated !== undefined) {
      push({ kind: 'duplicate', uploadedIndex: index, uploadedTerm: u.languages[0]?.terms[0]?.value, language: u.languages[0]?.name, note: `Repeats ${uploaded[repeated].origin ?? `entry ${repeated + 1}`} of the file`, actions: ['skip'], action: 'skip' });
      return;
    }
    signatures.set(signature, index);
    const first = u.languages[0]?.terms[0]?.value ?? '';
    let candidates: ExchangeEntry[];
    let byNumber = false;
    if (u.id && byId.has(u.id)) {
      candidates = [byId.get(u.id)!];
      byNumber = true;
    } else {
      const found = new Set<ExchangeEntry>();
      for (const l of u.languages) for (const t of l.terms) for (const e of byTerm.get(`${l.name}\u0001${norm(t.value, l.name)}`) ?? []) found.add(e);
      candidates = [...found];
    }
    if (candidates.length === 0) {
      push({ kind: 'newEntry', uploadedIndex: index, uploadedTerm: first, language: u.languages[0]?.name, note: u.languages.map((l) => `${l.name}: ${l.terms.map((t) => t.value).join(', ')}`).join(' · '), actions: ['add', 'skip'], action: 'add' });
      return;
    }
    if (candidates.length > 1) {
      push({ kind: 'conflict', uploadedIndex: index, uploadedTerm: first, language: u.languages[0]?.name, note: `Its terms are in ${candidates.length} entries (${candidates.map((c) => c.id).join(', ')}): which one it means cannot be told`, actions: ['keep', 'addAsNewEntry'], action: 'keep' });
      return;
    }
    const e = candidates[0];
    const shared = u.languages.filter((l) => termsOf(e, l.name).length > 0);
    const overlapping = shared.filter((l) => termsOf(e, l.name).some((t) => l.terms.some((x) => norm(x.value, l.name) === norm(t.value, l.name))));
    const disjoint = shared.filter((l) => !overlapping.includes(l));
    if (!byNumber && disjoint.length > 0 && overlapping.length <= 1 && contextDiffers(e, u)) {
      push({ kind: 'conflict', existingId: e.id, uploadedIndex: index, uploadedTerm: first, existingTerm: termsOf(e, disjoint[0].name).map((t) => t.value).join(', '), language: disjoint[0].name, note: 'The same term with other translations and another context: possibly another meaning', actions: ['keep', 'addAsNewEntry', 'addTerm'], action: 'keep' });
      return;
    }
    if (byNumber && overlapping.length === 0 && shared.length > 0) {
      push({ kind: 'conflict', existingId: e.id, uploadedIndex: index, uploadedTerm: first, existingTerm: termsOf(e, shared[0].name)[0]?.value, language: shared[0].name, note: `Entry ${e.id} of the termbase has none of these terms: check the entry number`, actions: ['keep', 'addAsNewEntry'], action: 'keep' });
      return;
    }
    matched.add(e);
    const place = { existingId: e.id!, uploadedIndex: index };
    let changes = fieldRows(e.fields, u.fields, { ...place, level: 'entry' });
    for (const l of u.languages) {
      const have = termsOf(e, l.name);
      const existingLanguage = e.languages.find((x) => x.name === l.name);
      changes += fieldRows(existingLanguage?.fields ?? {}, l.fields, { ...place, language: l.name, level: 'language' });
      for (const t of l.terms) {
        const same = have.find((x) => norm(x.value, l.name) === norm(t.value, l.name));
        if (!same) {
          changes++;
          const possible = updating && Boolean(existingLanguage);
          push({ kind: 'newTerm', ...place, language: l.name, uploadedTerm: t.value, existingTerm: have.map((x) => x.value).join(', ') || undefined, note: have.length ? 'Another term for this language: a synonym or alternative translation' : 'A language the entry does not have yet: added in Trados’ termbase editor or MultiTerm', actions: possible ? ['addTerm', 'skip'] : ['skip'], action: possible ? 'addTerm' : 'skip' });
        } else changes += fieldRows(same.fields, t.fields, { ...place, language: l.name, existingTerm: same.value, level: 'term' });
      }
      if (removing && scope.has(l.name)) {
        // A language keeps at least one term: its last term is removed with the language (MultiTerm) or the entry.
        const kept = have.some((y) => l.terms.some((t) => norm(t.value, l.name) === norm(y.value, l.name)));
        for (const x of have) {
          if (l.terms.some((t) => norm(t.value, l.name) === norm(x.value, l.name))) continue;
          changes++;
          push({ kind: 'missingTerm', ...place, language: l.name, existingTerm: x.value, note: kept ? 'Not in the uploaded file' : 'Not in the uploaded file; the entry has no other term in this language', actions: ['keep', ...(options.obsolete ? (['markObsolete'] as SyncAction[]) : []), ...(kept ? (['removeTerm'] as SyncAction[]) : [])], action: 'keep' });
        }
      }
    }
    if (changes === 0) push({ kind: 'unchanged', ...place, uploadedTerm: first, language: u.languages[0]?.name, actions: ['keep'], action: 'keep' });
  });

  if (removing) {
    for (const e of existing) {
      if (matched.has(e) || !e.languages.some((l) => scope.has(l.name))) continue;
      const l = e.languages.find((x) => scope.has(x.name))!;
      push({ kind: 'missingEntry', existingId: e.id, existingTerm: l.terms.map((t) => t.value).join(', '), language: l.name, note: 'No entry of the uploaded file is this one', actions: ['keep', ...(options.obsolete ? (['markObsolete'] as SyncAction[]) : []), 'deleteEntry'], action: 'keep' });
    }
  }
  return { rows, warnings };
}

export interface PlanTotals {
  found: Record<ChangeKind, number>;
  added: number;
  updated: number;
  obsolete: number;
  removedTerms: number;
  deletedEntries: number;
}

/** Totals of a plan: what was found, by kind, and what the chosen actions would do (added and updated entries, removals). */
export function planTotals(plan: SyncPlan): PlanTotals {
  const found = Object.fromEntries(CHANGE_KINDS.map((k) => [k, 0])) as Record<ChangeKind, number>;
  const updated = new Set<number>();
  let added = 0;
  let obsolete = 0;
  let removedTerms = 0;
  let deletedEntries = 0;
  for (const r of plan.rows) {
    found[r.kind]++;
    if (r.action === 'add' || r.action === 'addAsNewEntry') added++;
    else if (r.action === 'deleteEntry') deletedEntries++;
    else if (r.action === 'removeTerm') removedTerms++;
    else if (r.action === 'markObsolete') obsolete++;
    else if ((r.action === 'replace' || r.action === 'merge' || r.action === 'addTerm') && r.existingId) updated.add(r.existingId);
  }
  return { found, added, updated: updated.size, obsolete, removedTerms, deletedEntries };
}

export const DESTRUCTIVE: SyncAction[] = ['removeTerm', 'deleteEntry'];

// ---------------------------------------------------------------- applying

export interface SyncPayload {
  edits: TermbaseSyncEdit[];
  additions: ExchangeEntry[];
}

/**
 * The changes the plug-in applies for the chosen actions: per termbase entry, its changes (fields set and terms added,
 * removals last, each naming its term by text) or its deletion, with the terms it has now (an entry changed since is
 * skipped); and the new entries.
 */
export function buildPayload(plan: SyncPlan, existing: ExchangeEntry[], uploaded: ExchangeEntry[], options: Pick<SyncOptions, 'obsolete'>): SyncPayload {
  const byId = new Map(existing.filter((e) => e.id).map((e) => [e.id!, e]));
  const edits = new Map<number, SyncPayload['edits'][number]>();
  const removals = new Map<number, { op: 'removeTerm'; language: string; index: number; term: string }[]>();
  const editOf = (id: number) => {
    let edit = edits.get(id);
    if (!edit) {
      const e = byId.get(id)!;
      edit = { entryId: id, terms: Object.fromEntries(e.languages.map((l) => [l.name, l.terms.map((t) => t.value)])), changes: [] };
      edits.set(id, edit);
    }
    return edit;
  };
  const additions: ExchangeEntry[] = [];
  for (const r of plan.rows) {
    if ((r.action === 'add' || r.action === 'addAsNewEntry') && r.uploadedIndex !== undefined) {
      if (!additions.includes(uploaded[r.uploadedIndex])) additions.push(uploaded[r.uploadedIndex]);
      continue;
    }
    if (!r.existingId || !byId.has(r.existingId)) continue;
    const e = byId.get(r.existingId)!;
    const indexOf = (language: string, term?: string) => Math.max(0, e.languages.find((l) => l.name === language)?.terms.findIndex((t) => t.value === term) ?? 0);
    if (r.action === 'deleteEntry') editOf(r.existingId).delete = true;
    else if ((r.action === 'replace' || r.action === 'merge') && r.field && r.proposedValue !== undefined) {
      const value = r.action === 'merge' && r.existingValue ? `${r.existingValue}; ${r.proposedValue}` : r.proposedValue;
      editOf(r.existingId).changes.push(
        r.level === 'term'
          ? { op: 'setField', level: 'term', language: r.language, term: r.existingTerm, index: indexOf(r.language!, r.existingTerm), name: r.field, value }
          : r.level === 'language'
            ? { op: 'setField', level: 'language', language: r.language, name: r.field, value }
            : { op: 'setField', level: 'entry', name: r.field, value },
      );
    } else if (r.action === 'addTerm' && r.language && r.uploadedTerm) {
      const term = uploaded[r.uploadedIndex!]?.languages.find((l) => l.name === r.language)?.terms.find((t) => t.value === r.uploadedTerm);
      const edit = editOf(r.existingId);
      edit.changes.push({ op: 'addTerm', language: r.language, value: r.uploadedTerm });
      for (const [name, value] of Object.entries(term?.fields ?? {})) edit.changes.push({ op: 'setField', level: 'term', language: r.language, term: r.uploadedTerm, name, value });
    } else if (r.action === 'markObsolete' && options.obsolete) {
      const targets = r.kind === 'missingEntry' ? e.languages.flatMap((l) => l.terms.map((t) => ({ language: l.name, term: t.value }))) : [{ language: r.language!, term: r.existingTerm! }];
      for (const t of targets) editOf(r.existingId).changes.push({ op: 'setField', level: 'term', language: t.language, term: t.term, index: indexOf(t.language, t.term), name: options.obsolete.field, value: options.obsolete.value });
    } else if (r.action === 'removeTerm' && r.language && r.existingTerm) {
      editOf(r.existingId);
      const list = removals.get(r.existingId) ?? [];
      list.push({ op: 'removeTerm', language: r.language, term: r.existingTerm, index: indexOf(r.language, r.existingTerm) });
      removals.set(r.existingId, list);
    }
  }
  // Removals last, from the last term of a language: the places of the terms before them stay right.
  for (const [id, list] of removals) editOf(id).changes.push(...list.sort((a, b) => b.index - a.index));
  return { edits: [...edits.values()].map((e) => (e.delete ? { ...e, changes: [] } : e)).filter((e) => e.delete || e.changes.length > 0), additions };
}

// ---------------------------------------------------------------- writing

const xml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const mtfFields = (fields: Fields) =>
  Object.entries(fields)
    .filter(([, v]) => v.trim())
    .map(([k, v]) => `<descripGrp><descrip type="${xml(k)}">${xml(v)}</descrip></descripGrp>`)
    .join('');

/** The language codes of a termbase by language name, as its export writes them. */
export function languageCodes(entries: ExchangeEntry[]): Map<string, string> {
  const codes = new Map<string, string>();
  for (const e of entries) for (const l of e.languages) if (l.code && !codes.has(l.name)) codes.set(l.name, l.code);
  return codes;
}

const mtfHistory = (history: ExchangeHistory[] | undefined) =>
  (history ?? []).map((h) => `<transacGrp><transac type="${xml(h.type)}">${xml(h.name)}</transac>${h.date ? `<date>${xml(h.date)}</date>` : ''}</transacGrp>`).join('');

/**
 * MultiTerm XML (MTF). codes: the termbase's own language codes by language name (from its export), when known.
 * withIds: an export (entry numbers and history kept); without, new entries for an import.
 */
export function toMtf(entries: ExchangeEntry[], languages: LanguageInfo[], codes = new Map<string, string>(), withIds = true): string {
  const code = (l: ExchangeLanguage) => codes.get(l.name) ?? (languages.find((x) => x.name === l.name)?.locale ?? l.code ?? '').toUpperCase();
  const kept = (history: ExchangeHistory[] | undefined) => (withIds ? mtfHistory(history) : '');
  const body = entries
    .map(
      (e) =>
        `<conceptGrp>${withIds && e.id ? `<concept>${e.id}</concept>` : ''}${kept(e.history)}${mtfFields(e.fields)}${e.languages
          .map((l) => `<languageGrp><language type="${xml(l.name)}" lang="${xml(code(l))}"></language>${mtfFields(l.fields)}${l.terms.map((t) => `<termGrp><term>${xml(t.value)}</term>${kept(t.history)}${mtfFields(t.fields)}</termGrp>`).join('')}</languageGrp>`)
          .join('')}</conceptGrp>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-16"?>\n<mtf>\n${body}\n</mtf>\n`;
}

/** TBX (TBX-Basic style, v2 martif): fields as descrip (entry, language) and termNote (term), by their termbase names. */
export function toTbx(entries: ExchangeEntry[], languages: LanguageInfo[], title: string): string {
  const lang = (l: ExchangeLanguage) => languages.find((x) => x.name === l.name)?.locale ?? l.code ?? l.name;
  const typed = (tag: string, fields: Fields) =>
    Object.entries(fields)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `<${tag} type="${xml(k)}">${xml(v)}</${tag}>`)
      .join('');
  // TBX-Basic: transactionType origination / modification, the person as responsibility, the day as an ISO date.
  const transactions = (history: ExchangeHistory[] | undefined) =>
    (history ?? [])
      .map((h) => `<transacGrp><transac type="transactionType">${xml(h.type)}</transac>${h.name ? `<transacNote type="responsibility">${xml(h.name)}</transacNote>` : ''}${h.date ? `<date>${xml(h.date.slice(0, 10))}</date>` : ''}</transacGrp>`)
      .join('');
  const body = entries
    .map(
      (e, i) =>
        `<termEntry id="c${e.id ?? i + 1}">${typed('descrip', e.fields)}${transactions(e.history)}${e.languages
          .map((l) => `<langSet xml:lang="${xml(lang(l))}">${typed('descrip', l.fields)}${l.terms.map((t) => `<tig><term>${xml(t.value)}</term>${typed('termNote', t.fields)}${transactions(t.history)}</tig>`).join('')}</langSet>`)
          .join('')}</termEntry>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<martif type="TBX" xml:lang="${xml(languages[0]?.locale ?? 'en')}"><martifHeader><fileDesc><sourceDesc><p>${xml(title)}</p></sourceDesc></fileDesc></martifHeader><text><body>\n${body}\n</body></text></martif>\n`;
}

export type ExportColumn = { kind: 'id' } | { kind: 'term'; language: string } | { kind: 'field'; name: string; level: Level; language?: string };

export function columnHeader(column: ExportColumn): string {
  if (column.kind === 'id') return 'Entry ID';
  if (column.kind === 'term') return column.language;
  return column.language ? `${column.name} (${column.language})` : column.name;
}

/** The columns of a spreadsheet export: entry number, each language's terms with its term and language fields, entry fields. */
export function defaultColumns(languages: string[], fields: FieldInfo[]): ExportColumn[] {
  return [
    { kind: 'id' },
    ...languages.flatMap((language): ExportColumn[] => [{ kind: 'term', language }, ...fields.filter((f) => f.level !== 'entry').map((f): ExportColumn => ({ kind: 'field', name: f.name, level: f.level, language }))]),
    ...fields.filter((f) => f.level === 'entry').map((f): ExportColumn => ({ kind: 'field', name: f.name, level: 'entry' })),
  ];
}

/**
 * Spreadsheet rows: one per entry (synonyms joined with the separator; term fields of the first term), or one per term
 * of the first term column's language (each with its own fields).
 */
export function exportTable(entries: ExchangeEntry[], columns: ExportColumn[], options: { separator: string; rowPerTerm: boolean }): { header: string[]; rows: string[][] } {
  const header = columns.map(columnHeader);
  const rows: string[][] = [];
  const firstTermLanguage = columns.find((c): c is { kind: 'term'; language: string } => c.kind === 'term')?.language;
  for (const e of entries) {
    const variants: (string | null)[] = options.rowPerTerm && firstTermLanguage ? (e.languages.find((l) => l.name === firstTermLanguage)?.terms ?? []).map((t) => t.value) : [];
    for (const only of variants.length ? variants : [null]) {
      rows.push(
        columns.map((c) => {
          if (c.kind === 'id') return e.id ? String(e.id) : '';
          if (c.kind === 'field' && c.level === 'entry') return e.fields[c.name] ?? '';
          const language = e.languages.find((l) => l.name === c.language);
          if (!language) return '';
          const narrowed = only !== null && c.language === firstTermLanguage;
          const terms = narrowed ? language.terms.filter((t) => t.value === only) : language.terms;
          if (c.kind === 'term') return terms.map((t) => t.value).join(options.separator);
          if (c.level === 'language') return language.fields[c.name] ?? '';
          return (narrowed ? terms : terms.slice(0, 1)).map((t) => t.fields[c.name] ?? '').join(options.separator);
        }),
      );
    }
  }
  return { header, rows };
}

export function csvCell(value: string): string {
  return /[",\r\n;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(header: string[], rows: string[][]): string {
  return `﻿${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Entries limited to the languages and fields chosen, and to a field value (e.g. Status: Approved), for an export. */
export function filterEntries(entries: ExchangeEntry[], options: { languages: string[]; fields?: string[]; filter?: { field: string; value: string } }): ExchangeEntry[] {
  const keep = (fields: Fields) => (options.fields ? Object.fromEntries(Object.entries(fields).filter(([k]) => options.fields!.includes(k))) : fields);
  const hasValue = (e: ExchangeEntry, f: { field: string; value: string }) =>
    e.fields[f.field] === f.value || e.languages.some((l) => l.fields[f.field] === f.value || l.terms.some((t) => t.fields[f.field] === f.value));
  return entries
    .filter((e) => !options.filter || hasValue(e, options.filter))
    .map((e) => ({
      ...e,
      fields: keep(e.fields),
      languages: e.languages.filter((l) => options.languages.includes(l.name)).map((l) => ({ ...l, fields: keep(l.fields), terms: l.terms.map((t) => ({ ...t, fields: keep(t.fields) })) })),
    }))
    .filter((e) => e.languages.length > 0);
}

/** The change report of a plan (before applying), or of its result (after): one line per row. */
export function planReport(plan: SyncPlan, results?: Map<number, { outcome: string; message?: string | null }>, addition?: { added: number; requested: number; message?: string | null }): { header: string[]; rows: string[][] } {
  const header = ['Change type', 'Language', 'Entry', 'Existing term', 'Uploaded term', 'Field', 'Existing value', 'Proposed value', 'Action', ...(results ? ['Result'] : []), 'Note'];
  const rows = plan.rows.map((r) => {
    let result: string[] = [];
    if (results) {
      if (r.action === 'keep' || r.action === 'skip') result = ['not changed'];
      else if (r.action === 'add' || r.action === 'addAsNewEntry') result = [addition ? `${addition.added} of ${addition.requested} new entries added${addition.message ? `: ${addition.message}` : ''}` : ''];
      else {
        const outcome = r.existingId !== undefined ? results.get(r.existingId) : undefined;
        result = [outcome ? `${outcome.outcome}${outcome.message ? `: ${outcome.message}` : ''}` : 'not sent'];
      }
    }
    return [r.kind, r.language ?? '', r.existingId ? String(r.existingId) : '', r.existingTerm ?? '', r.uploadedTerm ?? '', r.field ?? '', r.existingValue ?? '', r.proposedValue ?? '', r.action, ...result, r.note ?? ''];
  });
  return { header, rows };
}

// ---------------------------------------------------------------- profiles

export type ExportFormat = 'mtf' | 'tbx' | 'xlsx' | 'csv' | 'sdltb';

/** A saved synchronization profile. It holds settings only: no credentials, no terminology. */
export interface SyncProfile {
  id: string;
  name: string;
  client?: string;
  project?: string;
  termbase?: string;
  languages?: string[];
  /** Column mappings by header text (the file's columns may come in another order). */
  mapping?: { header: string; role: ColumnRole }[];
  separator: string;
  mode: SyncMode;
  caseSensitive: boolean;
  contextFields: string[];
  fieldRule: FieldRule;
  /** What terms and entries missing from a complete file default to. Never removal: a removal is always chosen in the review. */
  missingDefault: 'keep' | 'markObsolete';
  export?: { format: ExportFormat; separator: string; rowPerTerm: boolean; languages?: string[]; fields?: string[] };
  /** Default for these projects (ids) and termbases (names). */
  defaultFor?: { projects: string[]; termbases: string[] };
}

export const NEW_PROFILE: Omit<SyncProfile, 'id' | 'name'> = { separator: ';', mode: 'addOnly', caseSensitive: false, contextFields: ['Definition', 'Subject'], fieldRule: 'fillEmpty', missingDefault: 'keep' };

const MODES: SyncMode[] = ['addOnly', 'addUpdate', 'full'];
const RULES: FieldRule[] = ['replace', 'keep', 'fillEmpty', 'merge'];
const FORMATS: ExportFormat[] = ['mtf', 'tbx', 'xlsx', 'csv', 'sdltb'];
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
const roleOf = (v: unknown): ColumnRole => {
  const r = v as Partial<{ role: string; language: string; name: string; level: string }> | null;
  if (r?.role === 'id') return { role: 'id' };
  if (r?.role === 'term' && typeof r.language === 'string') return { role: 'term', language: r.language };
  if (r?.role === 'field' && typeof r.name === 'string' && ['entry', 'language', 'term'].includes(r.level ?? '')) return { role: 'field', name: r.name, level: r.level as Level, language: typeof r.language === 'string' ? r.language : undefined };
  return { role: 'ignore' };
};

/** A profile from an imported file or storage, with only the known settings (anything else, credentials included, is dropped). */
export function sanitizeProfile(value: unknown, id: string): SyncProfile | null {
  const p = value as (Partial<SyncProfile> & Record<string, unknown>) | null;
  if (!p || typeof p !== 'object' || typeof p.name !== 'string' || !p.name.trim()) return null;
  const exp = p.export as SyncProfile['export'] | undefined;
  return {
    id,
    name: p.name.trim().slice(0, 120),
    client: typeof p.client === 'string' ? p.client.slice(0, 120) : undefined,
    project: typeof p.project === 'string' ? p.project.slice(0, 200) : undefined,
    termbase: typeof p.termbase === 'string' ? p.termbase.slice(0, 200) : undefined,
    languages: strings(p.languages),
    mapping: Array.isArray(p.mapping) ? p.mapping.filter((m) => m && typeof m.header === 'string').map((m) => ({ header: m.header, role: roleOf(m.role) })) : undefined,
    separator: typeof p.separator === 'string' ? p.separator.slice(0, 3) : ';',
    mode: MODES.includes(p.mode as SyncMode) ? (p.mode as SyncMode) : 'addOnly',
    caseSensitive: p.caseSensitive === true,
    contextFields: strings(p.contextFields) ?? [],
    fieldRule: RULES.includes(p.fieldRule as FieldRule) ? (p.fieldRule as FieldRule) : 'fillEmpty',
    missingDefault: p.missingDefault === 'markObsolete' ? 'markObsolete' : 'keep',
    export: exp && FORMATS.includes(exp.format) ? { format: exp.format, separator: typeof exp.separator === 'string' ? exp.separator.slice(0, 3) : '; ', rowPerTerm: exp.rowPerTerm === true, languages: strings(exp.languages), fields: strings(exp.fields) } : undefined,
    defaultFor: p.defaultFor ? { projects: strings(p.defaultFor.projects) ?? [], termbases: strings(p.defaultFor.termbases) ?? [] } : undefined,
  };
}

/** The mapping a profile gives a table's columns (by header text); the suggestion for the others. */
export function mappingFromProfile(header: string[], profile: SyncProfile | undefined, suggested: ColumnRole[]): ColumnRole[] {
  if (!profile?.mapping?.length) return suggested;
  return header.map((h, i) => profile.mapping!.find((m) => m.header.trim().toLowerCase() === h.trim().toLowerCase())?.role ?? suggested[i]);
}
