import type { ProjectFile } from '../models';
import type { DocumentSegment } from '../services/types';
import { ENTITY_TAG_PATTERN, stripTags } from '../lib/segmentText';
import { segmentEditKey } from './recheck';

/**
 * Same Source (Translation): every segment of the project whose source text occurs more than once among the files
 * of its target language, grouped by that source text, with or without findings. It does not depend on the selected
 * segment: selecting one only goes to it.
 */

/**
 * A text as Same Source compares it: Unicode NFC (a composed and a decomposed "é" are one text), invisible format
 * characters dropped (soft hyphen, zero-width space, word joiner, BOM), every run of spaces (no-break, narrow
 * no-break and ideographic ones too) as one space, the ends trimmed. Case, punctuation, digits and tags count:
 * "Save" and "save", or "Save" and "Save.", are different source texts.
 */
export function sameTextKey(text: string): string {
  return text.normalize('NFC').replace(/[­​⁠﻿]/g, '').replace(/\s+/g, ' ').trim();
}

/** An occurrence's translation against its group's most used one. */
export type RepeatMatch = 'same' | 'different' | 'untranslated';

export interface RepeatedOccurrence {
  /** segmentEditKey of the segment, the row id of the Translation table. */
  key: string;
  file: ProjectFile;
  segment: DocumentSegment;
  /** Place in its file (the segment number when the id is not a number, e.g. a split segment). */
  index: number;
  match: RepeatMatch;
  group: RepeatedGroup;
}

export interface RepeatedGroup {
  /** Target language and source text as compared. */
  id: string;
  /** Place among the groups, in the order of their first occurrence. */
  order: number;
  count: number;
  /** Different translations among the occurrences (untranslated ones aside); more than one: inconsistent. */
  translations: number;
  untranslated: number;
  occurrences: RepeatedOccurrence[];
}

// Text that is only markup, numbers or symbols ("{0}", "100%", "•") is no source text to compare.
const hasLetters = (text: string) => /\p{L}/u.test(stripTags(text).replace(ENTITY_TAG_PATTERN, ''));

/**
 * The repeated source texts of the project: groups in the order of their first occurrence (file order, then
 * document order); in a group, file and document order; each segment once. Per target language: the same source in
 * a French and a German file is no repetition. "same": the group's most used translation (the first used on a tie).
 */
export function findRepeatedSources(files: { file: ProjectFile; segments: DocumentSegment[] }[]): RepeatedGroup[] {
  const bySource = new Map<string, Omit<RepeatedOccurrence, 'match' | 'group'>[]>();
  const seen = new Set<string>();
  for (const { file, segments } of files) {
    for (const [index, segment] of segments.entries()) {
      const source = sameTextKey(segment.source);
      if (!hasLetters(source)) continue;
      const key = segmentEditKey(file.id, segment.paragraphUnitId, segment.id);
      // A segment is listed once, even if a reader returned it twice.
      if (seen.has(key)) continue;
      seen.add(key);
      const id = `${file.targetLanguage}\u0001${source}`;
      const list = bySource.get(id);
      if (list) list.push({ key, file, segment, index });
      else bySource.set(id, [{ key, file, segment, index }]);
    }
  }
  const groups: RepeatedGroup[] = [];
  for (const [id, list] of bySource) {
    if (list.length < 2) continue;
    const targetOf = (o: (typeof list)[number]) => sameTextKey(o.segment.target);
    const translated = (target: string) => stripTags(target).trim() !== '';
    const counts = new Map<string, number>();
    for (const o of list) if (translated(targetOf(o))) counts.set(targetOf(o), (counts.get(targetOf(o)) ?? 0) + 1);
    let majority: string | undefined;
    for (const [target, n] of counts) if (majority === undefined || n > (counts.get(majority) ?? 0)) majority = target;
    const group: RepeatedGroup = { id, order: groups.length, count: list.length, translations: counts.size, untranslated: list.filter((o) => !translated(targetOf(o))).length, occurrences: [] };
    group.occurrences = list.map((o) => ({ ...o, group, match: !translated(targetOf(o)) ? 'untranslated' : targetOf(o) === majority ? 'same' : 'different' }));
    groups.push(group);
  }
  return groups;
}
