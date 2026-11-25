import type { CheckOptionValue, RelatedSegment } from '../../models';
import { MASK, hasLetters, languageOf as codeLanguage, maskTags, plainText, usesSpacesBetweenWords } from './text';
import type { EngineText, Finding, QaSegment } from './types';

/**
 * Checks that compare segments with each other (consistency across all files
 * of a language) or look at a whole cell/paragraph (length limits).
 */

export interface LocatedFinding extends Finding {
  segment: QaSegment;
}

type Options = Record<string, CheckOptionValue>;

const bool = (options: Options, id: string, fallback: boolean) => (typeof options[id] === 'boolean' ? (options[id] as boolean) : fallback);
const num = (options: Options, id: string, fallback: number) => (typeof options[id] === 'number' && Number.isFinite(options[id]) ? (options[id] as number) : fallback);

function normalize(text: EngineText, ignoreTags: boolean, ignoreCase: boolean): string {
  const value = (ignoreTags ? plainText(text) : text.text).replace(/\s+/g, ' ').trim();
  return ignoreCase ? value.toLowerCase() : value;
}

function related(segment: QaSegment): RelatedSegment {
  return { fileName: segment.fileName, segmentNumber: segment.number, source: segment.source.text, target: segment.target.text, fileId: segment.fileId, paragraphUnitId: segment.paragraphUnitId, segmentId: segment.id };
}

// The end punctuation of a source sentence does not make it another source text ("{0} minute(s)" and "{0} minute(s).").
const withoutEndPunctuation = (text: string) => text.replace(/[\s.!?;:。！？：；…។៕]+$/u, '');

// Languages that do not mark the plural on nouns: "Day left" and "Days left" are one translation (剩餘天數).
const NO_PLURAL = new Set(['zh', 'ja', 'ko', 'th', 'vi', 'km', 'lo', 'my', 'id', 'ms', 'fil', 'tl']);

/**
 * A source text as the consistency check compares it: without a list marker ("a.", "c)", "11.", "-"), quotes and end
 * punctuation; for an English source also without articles ("a refund" / "the refund") and, for a target language
 * without plural, plural endings ("Days left" / "Day left"): in another source language "a" or "s" is no article or
 * plural ("Il a mangé", "las casas").
 */
function sourceVariant(text: string, targetLanguage: string, sourceLanguage: string): string {
  const english = !sourceLanguage || codeLanguage(sourceLanguage) === 'en';
  const unmarked = text.replace(/^(?:[-–•*]|\(?[\p{L}\d]{1,3}[.)])\s+/u, '').replace(/["“”„«»]/gu, '');
  const value = english ? unmarked.replace(/(?<![\p{L}])(?:a|an|the)\s+/giu, '') : unmarked;
  const singular = english && NO_PLURAL.has(codeLanguage(targetLanguage)) ? value.replace(/(?<=\p{L}{2})(?:\(s\)|s)(?![\p{L}])/gu, '') : value;
  return withoutEndPunctuation(singular.trim());
}

function addTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Offset in the (tag-masked) text after `chars` visible characters, skipping leading spaces. */
function offsetAfter(masked: string, chars: number): number {
  let seen = 0;
  let offset = /^\s*/.exec(masked)?.[0].length ?? 0;
  for (const ch of masked.slice(offset)) {
    if (seen >= chars) break;
    if (ch !== MASK) seen++;
    offset += ch.length;
  }
  return offset;
}

const hasTranslation = (segment: QaSegment) => plainText(segment.target).trim() !== '';

/**
 * Groups segments by a key and reports the members whose other side differs.
 * When one variant is used most often, only the deviating segments are reported.
 */
function inconsistencies(
  groups: Map<string, QaSegment[]>,
  variantOf: (segment: QaSegment) => string,
  build: (segment: QaSegment, group: QaSegment[], variants: number, others: QaSegment[]) => Finding,
): LocatedFinding[] {
  const findings: LocatedFinding[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const counts = new Map<string, number>();
    for (const segment of group) counts.set(variantOf(segment), (counts.get(variantOf(segment)) ?? 0) + 1);
    if (counts.size < 2) continue;
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const majority = ranked[0][1] > 1 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
    for (const segment of group) {
      if (variantOf(segment) === majority) continue;
      // Every other occurrence, so the reviewer sees all of them (and can open each one).
      findings.push({ ...build(segment, group, counts.size, group.filter((s) => s !== segment)), segment });
    }
  }
  return findings;
}

/** The same source translated differently (per target language). */
export function inconsistentTargets(segments: QaSegment[], languageOf: (s: QaSegment) => string, options: Options): LocatedFinding[] {
  const ignoreCase = bool(options, 'ignoreCase', true);
  const ignoreTags = bool(options, 'ignoreTags', true);
  const keyOf = (segment: QaSegment) => `${languageOf(segment)}\u0001${normalize(segment.source, ignoreTags, ignoreCase)}`;
  const groups = new Map<string, QaSegment[]>();
  // Occurrences not translated yet are no variant, but they are listed with the others (every occurrence).
  const untranslated = new Map<string, QaSegment[]>();
  const order = new Map(segments.map((s, i) => [s, i]));
  for (const segment of segments) {
    if (!hasLetters(plainText(segment.source))) continue;
    addTo(hasTranslation(segment) ? groups : untranslated, keyOf(segment), segment);
  }
  // The wording counts: not the end punctuation (the punctuation checks report it) nor, in a language written
  // without spaces between words (Khmer, Thai, Chinese), a space next to a tag.
  const variantOf = (s: QaSegment) => {
    const target = withoutEndPunctuation(normalize(s.target, ignoreTags, ignoreCase));
    return usesSpacesBetweenWords(languageOf(s)) ? target : target.replace(/\s+/g, '');
  };
  return inconsistencies(
    groups,
    variantOf,
    (segment, group, variants, others) => {
      const blank = untranslated.get(keyOf(segment)) ?? [];
      const all = [...others, ...blank].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
      return {
        checkId: 'terminology.inconsistentTarget',
        message: 'Inconsistent translation',
        detail: `This source text occurs ${group.length + blank.length} times in the project and is translated ${variants} different ways${blank.length > 0 ? ` (${blank.length} not translated yet)` : ''}.`,
        expected: 'Use the same translation for the same source text, unless the context requires otherwise.',
        relatedSegments: all.map(related),
      };
    },
  );
}

/** The same translation used for different source texts (per target language). */
/** sourceLanguageOf: the segment's source language (English rules for articles and plurals only for English); unknown: English. */
export function inconsistentSources(segments: QaSegment[], languageOf: (s: QaSegment) => string, options: Options, sourceLanguageOf: (s: QaSegment) => string = () => ''): LocatedFinding[] {
  const ignoreCase = bool(options, 'ignoreCase', true);
  const groups = new Map<string, QaSegment[]>();
  for (const segment of segments) {
    const target = normalize(segment.target, true, ignoreCase);
    if (target.length < 3 || !hasLetters(target)) continue;
    addTo(groups, `${languageOf(segment)}\u0001${target}`, segment);
  }
  return inconsistencies(
    groups,
    (s) => sourceVariant(normalize(s.source, true, ignoreCase), languageOf(s), sourceLanguageOf(s)),
    (_segment, group, variants, others) => ({
      checkId: 'terminology.inconsistentSource',
      message: 'Same translation for different sources',
      detail: `This translation is used for ${variants} different source texts (${group.length} segments).`,
      expected: 'Check that different source texts are not merged into one translation by mistake.',
      relatedSegments: others.map(related),
    }),
  );
}

/**
 * Character limit per cell: the "Length Limit" column of the source workbook
 * when filled (and enabled), otherwise the profile limit. Segments of the same
 * Excel cell (or paragraph) are measured together.
 */
export function maxCharacters(segments: QaSegment[], options: Options): LocatedFinding[] {
  const useWorkbook = bool(options, 'useWorkbookLimits', true);
  const profileLimit = bool(options, 'useProfileLimit', true) ? num(options, 'limit', 120) : undefined;
  const cells = new Map<string, QaSegment[]>();
  for (const segment of segments) {
    addTo(cells, `${segment.fileId}\u0001${segment.sourceRef?.targetCell ?? segment.paragraphUnitId}`, segment);
  }
  const findings: LocatedFinding[] = [];
  for (const cell of cells.values()) {
    const workbookLimit = useWorkbook ? cell.find((s) => s.sourceRef?.lengthLimit)?.sourceRef?.lengthLimit : undefined;
    const limit = workbookLimit ?? profileLimit;
    if (limit === undefined) continue;
    const texts = cell.map((s) => plainText(s.target).trim()).filter(Boolean);
    const length = [...texts.join(' ')].length;
    if (length <= limit) continue;
    const last = cell[cell.length - 1];
    const where = last.sourceRef?.targetCell ? `cell ${last.sourceRef.targetCell}` : cell.length > 1 ? `this paragraph (${cell.length} segments)` : 'this segment';
    const overflowStart = cell.length === 1 ? offsetAfter(maskTags(last.target), limit) : undefined;
    findings.push({
      segment: last,
      checkId: 'length.maxCharacters',
      message: `Over the ${limit}-character limit`,
      detail: `The translation of ${where} has ${length} characters; the limit is ${limit}${workbookLimit ? ' (Length Limit column of the source workbook)' : ' (QA profile)'}.`,
      expected: `Shorten the translation to ${limit} characters or fewer.`,
      targetHighlights: overflowStart !== undefined && overflowStart < last.target.text.length ? [{ start: overflowStart, end: last.target.text.length }] : [],
    });
  }
  return findings;
}
