import type { TermbaseEntryChange, TradosEntryField, TradosTermbase, TradosTermbaseEntry, TradosTermbaseField } from '../services/trados/types';

/*
 * Termbase Management (TermbasesScreen): entries as the plug-in reads them, the fields Fidelis can change, and the
 * changes from an entry as read to the user's draft, sent to TermbaseManagement.cs (TermbaseEntryXml).
 */

export type Level = 'entry' | 'language' | 'term';
export const LEVEL_OF: Record<TradosTermbaseField['level'], Level> = { EntryLevel: 'entry', LanguageLevel: 'language', TermLevel: 'term' };

const firstValue = (fields: TradosEntryField[], name: string) => fields.find((f) => f.name.toLowerCase() === name.toLowerCase())?.value ?? '';
const countOf = (fields: TradosEntryField[], name: string) => fields.filter((f) => f.name.toLowerCase() === name.toLowerCase()).length;

/** The status field of the termbase: a picklist named Status (or Usage), as most termbases have one. */
export function statusField(termbase: TradosTermbase | undefined): TradosTermbaseField | undefined {
  const picklists = (termbase?.fields ?? []).filter((f) => f.type === 'PickList' && f.picklist.length > 0);
  return picklists.find((f) => /status/i.test(f.name)) ?? picklists.find((f) => /usage/i.test(f.name));
}

export function statusesOf(entry: TradosTermbaseEntry, field: TradosTermbaseField | undefined): string[] {
  if (!field) return [];
  const values = new Set<string>();
  const add = (fields: TradosEntryField[]) => fields.filter((f) => f.name.toLowerCase() === field.name.toLowerCase() && f.value).forEach((f) => values.add(f.value));
  add(entry.fields);
  for (const language of entry.languages) {
    add(language.fields);
    language.terms.forEach((t) => add(t.fields));
  }
  return [...values];
}

export function lastChange(entry: TradosTermbaseEntry): string | undefined {
  const dates = [...entry.transactions, ...entry.languages.flatMap((l) => l.terms.flatMap((t) => t.transactions))].map((t) => t.date).filter(Boolean);
  return dates.sort().at(-1);
}

export type DraftTerm = { value: string; original: number | null; fields: Record<string, string> };
/** A language of the entry being edited (languages are added to and removed from an entry in MultiTerm). */
export type DraftLanguage = { name: string; locale: string | null; fields: Record<string, string>; terms: DraftTerm[]; removed: number[] };

/** Fields Fidelis changes: text and picklist fields of the termbase's definition (other kinds are changed in MultiTerm). */
export const editableFields = (termbase: TradosTermbase, level: Level) => (termbase.fields ?? []).filter((f) => LEVEL_OF[f.level] === level && (f.type === 'String' || f.type === 'PickList'));

/** The values of the editable fields; a field that occurs more than once in its place is left to MultiTerm. */
export function fieldValues(definition: TradosTermbaseField[], fields: TradosEntryField[]): Record<string, string> {
  return Object.fromEntries(definition.filter((f) => countOf(fields, f.name) <= 1).map((f) => [f.name, firstValue(fields, f.name)]));
}

/** The changes from the entry as read to the draft, in an order that keeps the term positions right (removals last). */
export function entryChanges(entry: TradosTermbaseEntry, entryFields: Record<string, string>, languages: DraftLanguage[]): TermbaseEntryChange[] {
  const changes: TermbaseEntryChange[] = [];
  const blank = (draft: Record<string, string>) => Object.fromEntries(Object.keys(draft).map((name) => [name, '']));
  const before = (fields: TradosEntryField[], draft: Record<string, string>) => Object.fromEntries(Object.keys(draft).map((name) => [name, firstValue(fields, name)]));
  const setFields = (was: Record<string, string>, now: Record<string, string>, place: { level: Level; language?: string; index?: number; term?: string }) => {
    for (const [name, value] of Object.entries(now)) if ((was[name] ?? '') !== value.trim()) changes.push({ op: 'setField', ...place, name, value: value.trim() });
  };
  setFields(before(entry.fields, entryFields), entryFields, { level: 'entry' });
  for (const language of languages) {
    const read = entry.languages.find((l) => l.name === language.name);
    const count = read?.terms.length ?? 0;
    for (const term of language.terms) {
      if (term.original === null || !read) continue;
      const was = read.terms[term.original];
      // Each change names the term by its text as read (its fields first, while it still has that text).
      setFields(before(was.fields, term.fields), term.fields, { level: 'term', language: language.name, index: term.original, term: was.value });
      if (was.value !== term.value.trim()) changes.push({ op: 'setTerm', language: language.name, index: term.original, term: was.value, value: term.value.trim() });
    }
    const added = language.terms.filter((t) => t.original === null && t.value.trim());
    added.forEach((term, k) => {
      changes.push({ op: 'addTerm', language: language.name, value: term.value.trim() });
      setFields(blank(term.fields), term.fields, { level: 'term', language: language.name, index: count + k, term: term.value.trim() });
    });
    if (read || added.length > 0) setFields(read ? before(read.fields, language.fields) : blank(language.fields), language.fields, { level: 'language', language: language.name });
    for (const index of [...language.removed].sort((a, b) => b - a)) changes.push({ op: 'removeTerm', language: language.name, index, term: read!.terms[index].value });
  }
  return changes;
}

export function draftOf(termbase: TradosTermbase, entry: TradosTermbaseEntry): DraftLanguage[] {
  const termDefs = editableFields(termbase, 'term');
  const languageDefs = editableFields(termbase, 'language');
  return entry.languages.map((l) => ({
    name: l.name,
    locale: l.locale,
    fields: fieldValues(languageDefs, l.fields),
    terms: l.terms.map((t, i) => ({ value: t.value, original: i, fields: fieldValues(termDefs, t.fields) })),
    removed: [],
  }));
}

