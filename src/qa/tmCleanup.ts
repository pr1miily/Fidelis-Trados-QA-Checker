import type { TmEntry, TmExportFilter } from '../services/trados/types';
import { tokensText } from './segmentEditing';

/*
 * TM Cleanup: what a group of duplicate candidates is, how its entries differ, and how a cleanup's criteria read.
 * Nothing here deletes or selects anything by itself: it describes, and the user decides.
 */

const text = (entry: TmEntry, side: 'source' | 'target') => tokensText(entry[side]);
const fieldsKey = (entry: TmEntry) =>
  entry.fields
    .map((f) => `${f.name}=${[...f.values].sort().join('\u0002')}`)
    .sort()
    .join('\u0001');

export type GroupKind = 'exact' | 'translations' | 'near';

export interface EntryNote {
  /** Same source and translation (tags included) as an entry listed before it: its position in the group, from 0. */
  copyOf: number | null;
  /** A copy whose fields differ from the entry it copies. */
  fieldsDiffer: boolean;
  /** The entry changed last in the group. */
  newest: boolean;
  /** Same source, another translation that was changed later: possibly outdated, for the user to judge. */
  olderTranslation: boolean;
}

/**
 * A group of duplicate candidates: exact (some entries are copies: the same source and translation, tags included),
 * translations (the same source, only different translations: possibly intentional), or near (sources differing only in
 * tags, case, spaces or end punctuation). Each entry gets its notes; nothing is marked for deletion.
 */
export function classifyGroup(entries: TmEntry[]): { kind: GroupKind; notes: EntryNote[] } {
  const changed = (e: TmEntry) => e.changed ?? e.created ?? '';
  const newestAt = entries.reduce((best, e, i) => (changed(e) > changed(entries[best]) ? i : best), 0);
  const notes = entries.map((entry, i): EntryNote => {
    const copyOf = entries.findIndex((other, j) => j < i && text(other, 'source') === text(entry, 'source') && text(other, 'target') === text(entry, 'target'));
    const newer = entries.some((other) => text(other, 'source') === text(entry, 'source') && text(other, 'target') !== text(entry, 'target') && changed(other) > changed(entry));
    return { copyOf: copyOf >= 0 ? copyOf : null, fieldsDiffer: copyOf >= 0 && fieldsKey(entries[copyOf]) !== fieldsKey(entry), newest: i === newestAt, olderTranslation: newer };
  });
  const sameSource = entries.every((e) => text(e, 'source') === text(entries[0], 'source'));
  const kind: GroupKind = notes.some((n) => n.copyOf !== null) ? 'exact' : sameSource ? 'translations' : 'near';
  return { kind, notes };
}

export const GROUP_LABEL: Record<GroupKind, string> = {
  exact: 'Exact duplicates',
  translations: 'Different translations of one source',
  near: 'Near-identical sources',
};

/**
 * The words of a text, each marked when the other text does not have it at that place (a longest-common-subsequence
 * diff by word): what to highlight when two entries are compared.
 */
export function wordDiff(text: string, other: string): { word: string; changed: boolean }[] {
  const a = text.split(/(\s+)/).filter((w) => w !== '');
  const b = other.split(/(\s+)/).filter((w) => w !== '');
  // shortcut: quadratic table, fine for TM segments (a few hundred words); longer texts are compared as one block.
  if (a.length * b.length > 250_000) return [{ word: text, changed: text !== other }];
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: { word: string; changed: boolean }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (j < b.length && a[i] === b[j]) {
      out.push({ word: a[i++], changed: false });
      j++;
    } else if (j < b.length && lcs[i][j + 1] >= lcs[i + 1][j]) j++;
    else out.push({ word: a[i], changed: !/^\s+$/.test(a[i++]) });
  }
  return out;
}

/** The conditions of a filter in words, for the deletion preview and the cleanup history. */
export function criteriaText(filter: TmExportFilter): string {
  const parts = [
    filter.sourceContains && `source contains “${filter.sourceContains}”`,
    filter.targetContains && `translation contains “${filter.targetContains}”`,
    filter.createdFrom && `created on or after ${filter.createdFrom}`,
    filter.createdBefore && `created before ${filter.createdBefore}`,
    filter.changedFrom && `changed on or after ${filter.changedFrom}`,
    filter.changedBefore && `changed before ${filter.changedBefore}`,
    filter.usedBefore && `last used before ${filter.usedBefore}`,
    filter.maxUses !== undefined && `used at most ${filter.maxUses} time${filter.maxUses === 1 ? '' : 's'}`,
    ...(filter.fields ?? []).filter((f) => f.values[0]?.trim()).map((f) => `${f.name}: ${f.values[0].trim()}`),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'every entry';
}

/** The filter without empty conditions: what a request sends. */
export function cleanFilter(filter: TmExportFilter): TmExportFilter {
  const out: TmExportFilter = {};
  for (const key of ['sourceContains', 'targetContains', 'createdFrom', 'createdBefore', 'changedFrom', 'changedBefore', 'usedBefore'] as const) {
    const value = filter[key]?.trim();
    if (value) out[key] = value;
  }
  if (filter.maxUses !== undefined && Number.isFinite(filter.maxUses) && filter.maxUses >= 0) out.maxUses = Math.floor(filter.maxUses);
  const fields = (filter.fields ?? []).filter((f) => f.name && f.values[0]?.trim());
  if (fields.length > 0) out.fields = fields;
  return out;
}

/** True when a filter keeps entries by age or use: its entries are "old" (which does not make them obsolete). */
export const ageFilter = (filter: TmExportFilter) => Boolean(filter.createdBefore || filter.changedBefore || filter.usedBefore || filter.maxUses !== undefined);
