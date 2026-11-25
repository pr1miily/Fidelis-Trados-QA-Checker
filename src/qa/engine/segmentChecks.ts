import { FRENCH_OPTIONAL_BEFORE, IN_WORD_MARKS, LOWERCASE_ACRONYMS, NO_CAPITALS, OPENING_MARKS, OPTIONAL_FULL_STOP, scriptOf, toMarketLower, toMarketUpper } from '../markets';
import type { CheckOptionValue, TextRange } from '../../models';
import {
  MASK,
  codePointsOf,
  PLACEHOLDER_TEXT,
  countWords,
  describeTag,
  endPunctuation,
  escapeRegex,
  expectedLengthRatio,
  extractNumbers,
  gluedDigitRuns,
  hasLetters,
  isLatinScript,
  isSpaceTag,
  languageOf,
  localEndMark,
  maskTags,
  maskTagsAndUrls,
  normalizeDigits,
  plainText,
  plural,
  quote,
  rangesOf,
  runKey,
  sameWriting,
  tagRange,
  usesDecimalComma,
  usesSpacesBetweenWords,
  visibleLength,
  type NumberToken,
} from './text';
import type { CheckContext, EngineTag, EngineText, Finding, QaSegment, SegmentCheck } from './types';

/**
 * Rule-based checks that look at one segment at a time. Each returns zero or
 * more findings with highlight ranges in the source/target text. Checks only
 * read the segment; suggestions are shown to the user, never applied.
 */

type Options = Record<string, CheckOptionValue>;

const bool = (options: Options, id: string, fallback: boolean) => (typeof options[id] === 'boolean' ? (options[id] as boolean) : fallback);
const num = (options: Options, id: string, fallback: number) => (typeof options[id] === 'number' && Number.isFinite(options[id]) ? (options[id] as number) : fallback);
const str = (options: Options, id: string, fallback: string) => (typeof options[id] === 'string' ? (options[id] as string) : fallback);

/** Applies replacements (sorted, non-overlapping) to a string. */
function applyEdits(text: string, edits: { start: number; end: number; insert: string }[]): string {
  let out = '';
  let cursor = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    if (edit.start < cursor) continue;
    out += text.slice(cursor, edit.start) + edit.insert;
    cursor = edit.end;
  }
  return out + text.slice(cursor);
}

function count(text: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) n++;
  return n;
}

// ---------------------------------------------------------------- spacing

const doubleSpaces: SegmentCheck = (segment) => {
  const run = /(?<=\S)[   ]{2,}(?=\S)/g;
  const targetRuns = rangesOf(maskTags(segment.target), run);
  if (targetRuns.length === 0 || targetRuns.length <= rangesOf(maskTags(segment.source), run).length) return [];
  // One finding per occurrence: each has its own range and a suggestion that fixes only that place.
  return targetRuns.map((r) => ({
    checkId: 'spacing.doubleSpaces',
    message: 'Double space',
    detail: `The translation contains ${r.end - r.start} consecutive spaces.`,
    expected: 'Use a single space between words.',
    targetHighlights: [r],
    suggestion: applyEdits(segment.target.text, [{ ...r, insert: ' ' }]),
  }));
};

const leadingTrailing: SegmentCheck = (segment) => {
  const source = maskTags(segment.source);
  const target = maskTags(segment.target);
  // The spaces at the very start or end, and the spaces there with the tags at that end skipped. A side has extra
  // spaces only when its own outnumber the other side's counted past the tags: " Text" is not "extra" against
  // "<p1> Text" (the translation lost the tag, not added a space), and a space kept inside a dropped tag is not missing.
  const lead = (s: string) => /^\s*/u.exec(s)![0];
  const trail = (s: string) => /\s*$/u.exec(s)![0];
  const past = (s: string, end: boolean) => ((end ? new RegExp(`[\\s${MASK}]*$`, 'u') : new RegExp(`^[\\s${MASK}]*`, 'u')).exec(s)![0].match(/\s/gu) ?? []).length;
  const [sl, tl, st, tt] = [lead(source), lead(target), trail(source), trail(target)];
  const text = segment.target.text;
  // The start and the end are separate findings; each suggestion fixes only its own end.
  const finding = (problem: string, highlights: Pick<Finding, 'sourceHighlights' | 'targetHighlights'>, suggestion: string): Finding => ({
    checkId: 'spacing.leadingTrailing',
    message: problem[0].toUpperCase() + problem.slice(1),
    detail: `The translation has ${problem} compared with the source.`,
    expected: 'Leading and trailing spaces should match the source.',
    ...highlights,
    suggestion,
  });
  const findings: Finding[] = [];
  if (tl.length > past(source, false)) findings.push(finding('extra space at the start', { targetHighlights: [{ start: 0, end: tl.length }] }, sl + text.slice(tl.length)));
  else if (sl.length > past(target, false)) findings.push(finding('missing space at the start', { sourceHighlights: [{ start: 0, end: sl.length }] }, sl + text.slice(tl.length)));
  if (tt.length > past(source, true)) findings.push(finding('extra space at the end', { targetHighlights: [{ start: target.length - tt.length, end: target.length }] }, text.slice(0, text.length - tt.length) + st));
  else if (st.length > past(target, true)) findings.push(finding('missing space at the end', { sourceHighlights: [{ start: source.length - st.length, end: source.length }] }, text.slice(0, text.length - tt.length) + st));
  return findings;
};

/** Latin words the source separates by whitespace and the translation glues together ("Apple Watch" → "AppleWatch"). */
function gluedLatinWords(segment: QaSegment): { found: string; words: string; start: number; end: number }[] {
  const source = maskTagsAndUrls(segment.source);
  const target = maskTagsAndUrls(segment.target);
  const hits: { found: string; words: string; start: number; end: number }[] = [];
  const pair = /(?<![\p{L}\p{N}])(\p{Script=Latin}[\p{Script=Latin}\p{N}]*)\s+(?=(\p{Script=Latin}[\p{Script=Latin}\p{N}]*)(?![\p{L}\p{N}]))/gu;
  for (const m of source.matchAll(pair)) {
    const [first, second] = [m[1], m[2]];
    const glued = new RegExp(`(?<![\\p{Script=Latin}\\p{N}])${escapeRegex(first + second)}(?![\\p{Script=Latin}\\p{N}])`, 'iu').exec(target);
    if (!glued || new RegExp(`${escapeRegex(first)}\\s+${escapeRegex(second)}`, 'iu').test(target)) continue;
    if (hits.some((h) => h.start === glued.index)) continue;
    hits.push({ found: glued[0], words: `${first} ${second}`, start: glued.index, end: glued.index + glued[0].length });
  }
  return hits;
}

const missingSpaces: SegmentCheck = (segment, context) => {
  if (!usesSpacesBetweenWords(context.targetLanguage)) {
    // No spaces between words in the target script; Latin words (product names, brands) keep theirs.
    return gluedLatinWords(segment).map((g) => ({
      checkId: 'spacing.missingSpaces',
      message: 'Missing space between Latin words',
      detail: `${quote(g.found)} is written without the space of the source (${quote(g.words)}).`,
      expected: `Keep the space between Latin words. ${context.targetLanguage} text needs no spaces between its own words, but names such as “Apple Watch” keep theirs.`,
      targetHighlights: [{ start: g.start, end: g.end }],
    }));
  }
  const target = maskTagsAndUrls(segment.target);
  const source = maskTags(segment.source);
  const patterns = [/(?<=\p{Ll}{2})[.!?](?=\p{Lu}\p{Ll})/gu, /(?<=\p{L}{2}),(?=\p{L}{2})/gu];
  const hits: TextRange[] = [];
  for (const pattern of patterns) {
    for (const match of target.matchAll(pattern)) {
      const around = target.slice(Math.max(0, match.index - 2), match.index + 3);
      if (!source.includes(around)) hits.push({ start: match.index, end: match.index + 1 });
    }
  }
  return hits.map((h) => ({
    checkId: 'spacing.missingSpaces',
    message: 'Missing space after punctuation',
    detail: `No space after ${quote(target[h.start])} before the next word.`,
    expected: 'Put a space after sentence punctuation and commas.',
    targetHighlights: [h],
    suggestion: applyEdits(segment.target.text, [{ start: h.end, end: h.end, insert: ' ' }]),
  }));
};

/** Space characters as the Trados QA Checker counts them (PunctGroups.Spaces). */
const SPACE_CHARS = '   ᠎             　';
const isAnySpace = (ch: string | undefined) => ch !== undefined && ch !== '' && SPACE_CHARS.includes(ch);
/** French "double" punctuation that takes a space before it. */
const FRENCH_MARKS = ';:!?%»';

/**
 * Like the QA Checker's CheckPunctuationSpace: for French targets (option on) a space
 * is required before ; : ! ? (and the other listed marks); for other languages any
 * space before the listed characters is reported. Fidelis's typography mode ("either",
 * "nbsp", "narrow") additionally asks for a no-break space and checks « ».
 */
const beforePunctuation: SegmentCheck = (segment, context) => {
  const options = context.options;
  // Placeholders (%d, %1$s, {0}) are masked: their % is not a percent sign. Markup written as text
  // (<span style="font-size: 13px">) is code, not a sentence.
  const target = maskTagsAndUrls(segment.target)
    .replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length))
    .replace(/<\/?[a-z][^<>]*>?/giu, (m) => MASK.repeat(m.length));
  const source = maskTags(segment.source);
  const characters = [...str(options, 'characters', ',.;:!?')].filter((c) => !/\s/.test(c));
  const french = languageOf(context.targetLanguage) === 'fr' && bool(options, 'frenchTypography', true);
  // One finding per place, each with its own range, problem and edit.
  const hits: { range: TextRange; problem: string; edit: { start: number; end: number; insert: string } }[] = [];

  if (french) {
    const nbspType = str(options, 'nbspType', 'either');
    const tradosMode = nbspType === 'any';
    const accepted = tradosMode ? SPACE_CHARS : nbspType === 'nbsp' ? ' ' : nbspType === 'narrow' ? ' ' : '  ';
    const preferred = nbspType === 'narrow' ? ' ' : ' ';
    const marks = tradosMode ? characters.filter((c) => FRENCH_MARKS.includes(c)) : [...FRENCH_MARKS];
    const optional = FRENCH_OPTIONAL_BEFORE.has(context.targetLanguage.toLowerCase()) ? ';!?' : '';
    for (let i = 1; i < target.length; i++) {
      const ch = target[i];
      if (!marks.includes(ch)) continue;
      const prev = target[i - 1];
      if (prev === MASK || /[!?;:]/.test(prev) || prev === '\n') continue;
      if (ch === ':' && /\d/.test(prev) && /\d/.test(target[i + 1] ?? '')) continue; // 10:30
      if (ch === '%' && !/\d/.test(prev) && !isAnySpace(prev)) continue;
      if (accepted.includes(prev)) continue;
      if (optional.includes(ch) && !isAnySpace(prev)) continue;
      if (isAnySpace(prev)) hits.push({ range: { start: i - 1, end: i + 1 }, problem: 'a normal space instead of a no-break space', edit: { start: i - 1, end: i, insert: preferred } });
      else hits.push({ range: { start: i, end: i + 1 }, problem: 'no space', edit: { start: i, end: i, insert: preferred } });
    }
    if (!tradosMode) {
      for (let i = 0; i < target.length - 1; i++) {
        if (target[i] !== '«' || accepted.includes(target[i + 1])) continue;
        const space = isAnySpace(target[i + 1]);
        hits.push({
          range: { start: i, end: i + 1 },
          problem: space ? 'a normal space instead of a no-break space' : 'no space',
          edit: space ? { start: i + 1, end: i + 2, insert: preferred } : { start: i + 1, end: i + 1, insert: preferred },
        });
      }
    }
    return hits.map(({ range, problem, edit }) => ({
      checkId: 'spacing.beforePunctuation',
      message: problem === 'no space' ? 'Missing space before punctuation (French)' : 'Normal space before punctuation (French)',
      detail: `French typography: found ${problem} before ${quote(target.slice(range.start, range.end).trim() || 'punctuation')}.`,
      expected: tradosMode ? `Put a space before ${marks.join(' ')} as required in French.` : 'Use a no-break space before : ; ! ? % and inside « », as required in French.',
      targetHighlights: [range],
      suggestion: applyEdits(segment.target.text, [edit]),
    }));
  }

  for (let i = 1; i < target.length; i++) {
    const ch = target[i];
    if (!characters.includes(ch) || !isAnySpace(target[i - 1])) continue;
    if (ch === '.' && (target[i + 1] === '.' || /[\p{L}\p{N}]/u.test(target[i + 1] ?? ''))) continue; // " ...", " .5", " .jpg"
    // Written so in the source too ("heat input: Qn , in kW"): a symbol or code, kept as it is.
    const word = /[\p{L}\p{N}]+$/u.exec(target.slice(0, i - 1))?.[0];
    if (word && source.includes(`${word}${target[i - 1]}${ch}`)) continue;
    hits.push({ range: { start: i - 1, end: i + 1 }, problem: 'space', edit: { start: i - 1, end: i, insert: '' } });
  }
  return hits.map(({ range, edit }) => ({
    checkId: 'spacing.beforePunctuation',
    message: 'Space before punctuation',
    detail: `The translation has a space before ${quote(target[range.end - 1])}.`,
    expected: `No space before ${quote(target[range.end - 1])} in ${context.targetLanguage}.`,
    targetHighlights: [range],
    suggestion: applyEdits(segment.target.text, [edit]),
  }));
};

/** No-break space, narrow no-break space, figure space (as characters, or as space tags). */
const NO_BREAK_SPACE = /[\u00A0\u202F\u2007]/g;

/**
 * Non-breaking spaces of the source (number and unit, French punctuation, names) missing in a translation
 * written with spaces between words. In Chinese, Japanese, Thai... the parts are usually written together.
 */
const nonBreakingSpaces: SegmentCheck = (segment, context) => {
  if (!usesSpacesBetweenWords(context.targetLanguage)) return [];
  // French typography (before : ; ! ? % » and after «) is the before-punctuation check's; 1 299 is number grouping.
  const joining = (text: string) =>
    rangesOf(text, NO_BREAK_SPACE).filter(({ start }) => {
      const [before, after] = [text[start - 1] ?? '', text[start + 1] ?? ''];
      if (/[;:!?%»]/.test(after) || before === '«') return false;
      return !(/\p{N}/u.test(before) && /\p{N}/u.test(after));
    });
  const source = joining(maskTags(segment.source));
  const target = joining(maskTags(segment.target));
  if (target.length >= source.length) return [];
  const missing = source.length - target.length;
  return [
    {
      checkId: 'spacing.nonBreaking',
      message: missing === 1 ? 'Non-breaking space missing' : `Non-breaking spaces missing (${missing})`,
      detail: `The source has ${plural(source.length, 'non-breaking space')}, the translation ${target.length}. A normal space (or none) lets the line break there or joins the parts.`,
      expected: 'Keep a non-breaking space where the source has one (for example between a number and its unit), as the target language requires.',
      sourceHighlights: source,
    },
  ];
};

// ---------------------------------------------------------------- numbers

interface NumberComparison {
  missing: NumberToken[];
  added: NumberToken[];
  changed: [NumberToken, NumberToken][];
  matched: [NumberToken, NumberToken][];
}

// English number words ("Five-port design", "Second Generation") that a translation writes as digits.
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, dozen: 12,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  single: 1, double: 2, triple: 3,
};

// "16 Million colours" is "1,600만" in Korean and "1600万" in Chinese: the value counts, not the digits.
const SOURCE_SCALE = /^\s?(thousand|million|billion|trillion)(?![\p{L}])/iu;
const SOURCE_SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const TARGET_SCALE = /^\s?([千천万萬만亿億억兆조])/u;
const TARGET_SCALES: Record<string, number> = { 千: 1e3, 천: 1e3, 万: 1e4, 萬: 1e4, 만: 1e4, 亿: 1e8, 億: 1e8, 억: 1e8, 兆: 1e12, 조: 1e12 };

// A unit right after a number, or after a chain of dimensions ("23.62 x 19.69 Inches", "60 X 50cm").
const CHAIN = String.raw`\s?-?\s?(?:[xX×*]\s?\d+(?:[.,]\d+)?\s?-?\s?)*`;
const IMPERIAL = new RegExp(`^${CHAIN}(inch(?:es)?|in(?![-\\p{L}\\p{N}]|\\s*\\d)|"|''|″|ft|feet|foot|yards?|yd|miles?|mi(?!\\p{L})|fl\\.?\\s?oz|oz|ounces?|lbs?|pounds?|gallons?|gal|°F|℉)`, 'iu');
const METRIC = new RegExp(`^${CHAIN}(mm|cm|km|ml|m(?![\\p{L}])|l(?![\\p{L}])|kg|g(?![\\p{L}])|°C|℃|公分|厘米|釐米|毫米|公尺|米|毫升|公升|升|公克|克|公斤|千克)`, 'iu');
const METRIC_NAME: Record<string, string> = { 公分: 'cm', 厘米: 'cm', 釐米: 'cm', 毫米: 'mm', 公尺: 'm', 米: 'm', 毫升: 'ml', 公升: 'l', 升: 'l', 公克: 'g', 克: 'g', 公斤: 'kg', 千克: 'kg', '℃': '°c' };
const imperialName = (unit: string) => {
  const u = unit.toLowerCase();
  if (/^(inch|inches|in|"|''|″)$/.test(u)) return 'in';
  if (/^(ft|feet|foot)$/.test(u)) return 'ft';
  if (/^(yards?|yd)$/.test(u)) return 'yd';
  if (/^(miles?|mi)$/.test(u)) return 'mi';
  if (/oz|ounce/.test(u)) return 'oz';
  if (/^(lbs?|pounds?)$/.test(u)) return 'lb';
  if (/^(gallons?|gal)$/.test(u)) return 'gal';
  return 'f';
};
// Metric value of one imperial unit: inches to cm, ounces to ml or g, °F to °C (as a function).
const CONVERSIONS: Record<string, Record<string, number | ((v: number) => number)>> = {
  in: { cm: 2.54, mm: 25.4, m: 0.0254 },
  ft: { cm: 30.48, m: 0.3048, mm: 304.8 },
  yd: { m: 0.9144, cm: 91.44 },
  mi: { km: 1.609344, m: 1609.344 },
  oz: { ml: 29.5735, g: 28.3495, l: 0.0295735 },
  lb: { kg: 0.45359237, g: 453.59237 },
  gal: { l: 3.78541, ml: 3785.41 },
  f: { '°c': (v) => ((v - 32) * 5) / 9 },
};

/** The value of a number token, read with the decimal separator of its language. */
function numericValue(text: string, decimalComma: boolean): number {
  const decimal = decimalComma ? ',' : '.';
  const cleaned = text.replace(/[\s  '’]/g, '');
  const parts = cleaned.split(decimal);
  return Number(parts[0].replace(/[.,]/g, '') + (parts.length > 1 ? `.${parts.slice(1).join('')}` : ''));
}

/**
 * Numbers a translation writes another way, which are not missing or changed: a number word of the source as digits,
 * an imperial measure converted to metric (78.8 inches → 200.15 cm, about 60 cm), a percentage off written as the
 * Chinese 折 or Japanese 割 (35% off → 65 折), a double-day festival (11.11 → 雙 11).
 */
function equivalentNumbers(segment: QaSegment, context: CheckContext | undefined, unmatched: NumberToken[], pool: NumberToken[], matchedTargets: NumberToken[]) {
  if (!context) return;
  const source = segment.source.text;
  const target = segment.target.text;
  const sourceComma = usesDecimalComma(context.sourceLanguage);
  const targetComma = usesDecimalComma(context.targetLanguage);
  const drop = (list: NumberToken[], token: NumberToken) => list.splice(list.indexOf(token), 1);
  const lang = languageOf(context.targetLanguage);

  if (languageOf(context.sourceLanguage) === 'en') {
    for (const match of source.toLowerCase().matchAll(/(?<![\p{L}])([a-z]+)(?![\p{L}])/gu)) {
      const value = NUMBER_WORDS[match[1]];
      const written = value === undefined ? undefined : pool.find((t) => numericValue(t.text, targetComma) === value);
      if (written) drop(pool, written);
    }
  }
  // Every measure of the source, also one glued to its unit ("40Oz") that is not a number token of its own.
  for (const match of source.matchAll(/(?<![\p{L}\p{N}_]|\d[.,])\d+(?:[.,]\d+)?/gu)) {
    const unit = IMPERIAL.exec(source.slice(match.index + match[0].length))?.[1];
    if (!unit) continue;
    const value = numericValue(match[0], sourceComma);
    const conversions = CONVERSIONS[imperialName(unit)];
    const hit = [...pool, ...matchedTargets].find((t) => {
      const metric = METRIC.exec(target.slice(t.end))?.[1];
      if (!metric) return false;
      const factor = conversions[METRIC_NAME[metric] ?? metric.toLowerCase()];
      if (factor === undefined) return false;
      const converted = typeof factor === 'function' ? factor(value) : value * factor;
      const written = numericValue(t.text, targetComma);
      return Math.abs(converted - written) <= Math.max(0.6, 0.05 * Math.abs(converted));
    });
    if (!hit) continue;
    const token = unmatched.find((t) => t.start === match.index);
    if (token) drop(unmatched, token);
    if (pool.includes(hit)) drop(pool, hit);
  }
  for (const token of [...unmatched]) {
    const value = numericValue(token.text, sourceComma);
    const after = source.slice(token.end);
    const sourceScale = SOURCE_SCALE.exec(after)?.[1];
    const scaled = pool.find((t) => {
      const targetScale = TARGET_SCALE.exec(target.slice(t.end))?.[1];
      if (!sourceScale && !targetScale) return false;
      const expected = value * (sourceScale ? SOURCE_SCALES[sourceScale.toLowerCase()] : 1);
      return Math.abs(numericValue(t.text, targetComma) * (targetScale ? TARGET_SCALES[targetScale] : 1) - expected) < 1e-6 * expected;
    });
    if (scaled) {
      drop(unmatched, token);
      drop(pool, scaled);
      continue;
    }
    if ((lang === 'zh' || lang === 'ja') && /^\s?%/.test(after)) {
      const discount = pool.find((t) => {
        const mark = /^\s?(折|割)/.exec(target.slice(t.end))?.[1];
        const written = numericValue(t.text, targetComma);
        if (mark === '折') return Math.abs(written - (100 - value)) < 0.01 || Math.abs(written * 10 - (100 - value)) < 0.01;
        return mark === '割' && Math.abs(written * 10 - value) < 0.01;
      });
      if (discount) {
        drop(unmatched, token);
        drop(pool, discount);
        continue;
      }
    }
    const day = /^(\d{1,2})\.(\d{1,2})$/.exec(token.text);
    if (lang === 'zh' && day && day[1] === day[2]) {
      const festival = pool.find((t) => t.text === day[1] && /[雙双]\s?$/.test(target.slice(0, t.start)));
      if (festival) {
        drop(unmatched, token);
        drop(pool, festival);
      }
    }
  }
}

function compareNumbers(segment: QaSegment, context?: CheckContext): NumberComparison {
  const source = extractNumbers(segment.source);
  const pool = extractNumbers(segment.target);
  const unmatched: NumberToken[] = [];
  const matched: [NumberToken, NumberToken][] = [];
  for (const token of source) {
    const index = pool.findIndex((t) => t.key === token.key);
    if (index >= 0) matched.push([token, pool.splice(index, 1)[0]]);
    else unmatched.push(token);
  }
  // Accept a number written as part of a word on the other side ("Iphone17promax" / "iPhone 17", "PD3.1" / "PD 3.1").
  const take = (runs: string[], key: string) => {
    const index = runs.indexOf(key);
    if (index < 0) return false;
    runs.splice(index, 1);
    return true;
  };
  const targetRuns = gluedDigitRuns(segment.target);
  const sourceRuns = gluedDigitRuns(segment.source);
  const stillUnmatched = unmatched.filter((token) => !take(targetRuns, runKey(token.text)));
  const stillPool = pool.filter((token) => !take(sourceRuns, runKey(token.text)));
  equivalentNumbers(segment, context, stillUnmatched, stillPool, matched.map(([, t]) => t));
  // A number of the source written once more ("150 brushes (150 pieces)") keeps its value: not added, not changed.
  const sourceKeys = new Set(source.map((t) => t.key));
  const added = stillPool.filter((t) => !sourceKeys.has(t.key));
  const pairs = Math.min(stillUnmatched.length, added.length);
  return {
    changed: stillUnmatched.slice(0, pairs).map((s, i) => [s, added[i]] as [NumberToken, NumberToken]),
    missing: stillUnmatched.slice(pairs),
    added: added.slice(pairs),
    matched,
  };
}

/** How often a number occurs on each side, when it occurs on both (a repeated number written fewer times). */
function occurrences(segment: QaSegment, key: string): [number, number] | undefined {
  const count = (text: EngineText) => extractNumbers(text).filter((t) => t.key === key).length;
  const counts: [number, number] = [count(segment.source), count(segment.target)];
  return counts[0] > 0 && counts[1] > 0 ? counts : undefined;
}

const times = (n: number) => (n === 1 ? 'once' : `${n} times`);

const numbersMissing: SegmentCheck = (segment, context) => {
  return compareNumbers(segment, context).missing.map((n) => {
    const counts = occurrences(segment, n.key);
    return {
      checkId: 'numbers.missing',
      message: counts ? 'Number written fewer times' : 'Missing number',
      detail: counts ? `${quote(n.text)} occurs ${times(counts[0])} in the source and ${times(counts[1])} in the translation.` : `The number ${quote(n.text)} from the source is not in the translation.`,
      expected: 'Every number in the source must appear in the translation (localized formatting is fine).',
      sourceHighlights: [{ start: n.start, end: n.end }],
    };
  });
};

const numbersChanged: SegmentCheck = (segment, context) => {
  const { changed, added } = compareNumbers(segment, context);
  return [
    ...changed.map(([s, t]) => ({
      checkId: 'numbers.changed',
      message: 'Number mismatch',
      detail: `${quote(s.text)} in the source appears as ${quote(t.text)} in the translation.`,
      expected: 'Numbers must have the same value as in the source.',
      sourceHighlights: [{ start: s.start, end: s.end }],
      targetHighlights: [{ start: t.start, end: t.end }],
      suggestion: applyEdits(segment.target.text, [{ start: t.start, end: t.end, insert: s.text }]),
    })),
    ...added.map((n) => ({
      checkId: 'numbers.changed',
      message: 'Number not in source',
      detail: `${quote(n.text)} in the translation does not appear in the source.`,
      expected: 'The translation should not add numbers that are not in the source.',
      targetHighlights: [{ start: n.start, end: n.end }],
    })),
  ];
};

/** A currency, percent sign or unit right before or after the number: it is a quantity, not a date or a name. */
const QUANTITY_BEFORE = /(?:\p{Sc}|\b(?:USD|EUR|GBP|VND|JPY|CNY|RMB|KRW|THB|IDR|PHP|MYR|SGD|AUD|CAD|CHF|BRL|MXN|PLN|CZK|HUF|RON|TRY|ZAR|INR|RUB|UAH|KZT|SEK|NOK|DKK)\s?)$/u;
const QUANTITY_AFTER = /^\s?(?:\p{Sc}|%|‰|°|(?:USD|EUR|GBP|VND|JPY|CNY|RMB|KRW|THB|IDR|PHP|MYR|SGD|AUD|CAD|CHF|BRL|MXN|PLN|CZK|HUF|RON|TRY|ZAR|INR|RUB|UAH|KZT|SEK|NOK|DKK|kg|g|mg|lbs?|oz|km|cm|mm|m|ft|yd|ml|gal|GB|MB|KB|TB|mAh|Wh|kW|W|V|Hz|kHz|MHz|GHz|px|cal|kcal)(?![\p{L}\p{N}]))/u;

/** Versions and standards keep their dot in every language: Version 2.0, v2.0, iOS 17.4, USB 3.0, Bluetooth 5.3. */
const VERSION_BEFORE = /(?:\bv|\bver\.|\bversion|\bversi[oó]n|\bvers[aã]o|\bversione|\brelease|\bbuild|\biOS|\bAndroid|\bmacOS|\bWindows|\bfirmware|\bUSB|\bBluetooth|\bWi-?Fi|\bHDMI|\bPCIe|\bHTTP|\bHTML)\s?$/i;

/**
 * Is this number clearly a quantity whose separators must follow the market? Grouped numbers (1,299 or
 * 1,299.99) and numbers next to a currency, % or unit are. A plain decimal is, unless it can be a date
 * written day.month or month.day (11.11, 12.12, 6.18, 9.9: shopping festivals, dates). A number that is part
 * of a longer dotted sequence (version 1.2.3, date 11.11.2026, IP address) is not a quantity.
 */
function isQuantity(text: string, token: NumberToken, sourceDecimalComma: boolean): boolean {
  const before = text.slice(Math.max(0, token.start - 6), token.start);
  const after = text.slice(token.end, token.end + 8);
  if (/\d[.,:/]$/.test(before) || /^[.,:/]\d/.test(after)) return false;
  if (VERSION_BEFORE.test(text.slice(Math.max(0, token.start - 12), token.start))) return false;
  if (QUANTITY_BEFORE.test(before) || QUANTITY_AFTER.test(after)) return true;
  const group = sourceDecimalComma ? '.' : ',';
  const decimal = sourceDecimalComma ? ',' : '.';
  if (token.text.includes(group) || /\s/.test(token.text)) return true;
  const plain = new RegExp(`^(\\d{1,2})\\${decimal}(\\d{1,2})$`).exec(token.text);
  if (!plain) return true;
  const [a, b] = [Number(plain[1]), Number(plain[2])];
  const dateLike = (a >= 1 && a <= 31 && b >= 1 && b <= 12) || (a >= 1 && a <= 12 && b >= 1 && b <= 31);
  return !dateLike;
}

const numberFormatting: SegmentCheck = (segment, context) => {
  if (!bool(context.options, 'localeAware', true)) return [];
  const decimalComma = usesDecimalComma(context.targetLanguage);
  const sourceDecimalComma = usesDecimalComma(context.sourceLanguage);
  if (decimalComma === sourceDecimalComma) return [];
  const bad: [NumberToken, NumberToken][] = [];
  const sourceText = normalizeDigits(maskTagsAndUrls(segment.source));
  for (const [s, t] of compareNumbers(segment).matched) {
    if (!/[.,]/.test(s.text)) continue;
    if (!isQuantity(sourceText, s, sourceDecimalComma)) continue;
    const pointDecimal = /\d\.\d{1,2}$/.test(t.text) || /\d,\d{3}/.test(t.text);
    const commaDecimal = /\d,\d{1,2}$/.test(t.text) || /\d\.\d{3}/.test(t.text);
    if ((decimalComma && pointDecimal && s.text === t.text) || (!decimalComma && commaDecimal && s.text === t.text)) bad.push([s, t]);
  }
  if (bad.length === 0) return [];
  const format = (token: NumberToken) => {
    const decimals = /[.,](\d{1,2})$/.exec(token.text)?.[1]?.length ?? 0;
    const value = Number(sourceDecimalComma ? token.text.replace(/[.\s  ]/g, '').replace(',', '.') : token.text.replace(/[,\s  ]/g, ''));
    try {
      return Number.isFinite(value) ? new Intl.NumberFormat(context.targetLanguage, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value) : token.text;
    } catch {
      return token.text;
    }
  };
  return bad.map(([s, t]) => ({
    checkId: 'numbers.formatting',
    message: 'Number format not localized',
    detail: `${quote(t.text)} keeps the ${context.sourceLanguage} separators.`,
    expected: `Use ${context.targetLanguage} number formatting, e.g. ${quote(format(s))}.`,
    targetHighlights: [{ start: t.start, end: t.end }],
    suggestion: applyEdits(segment.target.text, [{ start: t.start, end: t.end, insert: format(s) }]),
  }));
};

// ------------------------------------------------------------ punctuation

function endPair(segment: QaSegment, context: CheckContext) {
  return {
    source: endPunctuation(maskTags(segment.source), context.sourceLanguage),
    target: endPunctuation(maskTags(segment.target), context.targetLanguage),
  };
}

/** Armenian ՞ / ՜ on a word of the translation stands for the source's ? / !. */
function markedInWord(segment: QaSegment, context: CheckContext, cls: string | null): boolean {
  const mark = cls === 'question' || cls === 'exclamation' ? IN_WORD_MARKS[languageOf(context.targetLanguage)]?.[cls] : undefined;
  return mark !== undefined && maskTags(segment.target).includes(mark);
}

const punctuationMissing: SegmentCheck = (segment, context) => {
  const { source, target } = endPair(segment, context);
  if (!source.cls || target.cls || source.cls === 'comma' || source.abbreviation) return [];
  if (source.cls === 'period' && OPTIONAL_FULL_STOP.has(languageOf(context.targetLanguage))) return [];
  if (markedInWord(segment, context, source.cls)) return [];
  const mark = localEndMark(source.cls, context.targetLanguage, source.mark);
  return [
    {
      checkId: 'punctuation.missing',
      message: 'Missing end punctuation',
      detail: `The source ends with ${quote(source.mark)} but the translation has no end punctuation.`,
      expected: `End the translation with ${quote(mark)} like the source.`,
      sourceHighlights: [{ start: source.index, end: source.index + source.mark.length }],
      targetHighlights: target.contentEnd > 0 ? [{ start: Math.max(0, target.contentEnd - 1), end: target.contentEnd }] : [],
      suggestion: applyEdits(segment.target.text, [{ start: target.contentEnd, end: target.contentEnd, insert: mark }]),
    },
  ];
};

const punctuationExtra: SegmentCheck = (segment, context) => {
  const findings: Finding[] = [];
  const { source, target } = endPair(segment, context);
  if (!source.cls && target.cls && !target.abbreviation) {
    findings.push({
      checkId: 'punctuation.extra',
      message: 'Extra end punctuation',
      detail: `The translation ends with ${quote(target.mark)} but the source has no end punctuation.`,
      expected: 'Match the end punctuation of the source (none).',
      targetHighlights: [{ start: target.index, end: target.index + target.mark.length }],
      suggestion: applyEdits(segment.target.text, [{ start: target.index, end: target.index + target.mark.length, insert: '' }]),
    });
  }
  const masked = maskTags(segment.target);
  const sourceMasked = maskTags(segment.source);
  const patterns: RegExp[] = [/([!?,;:])\1+/g];
  if (bool(context.options, 'multipleDots', true)) patterns.push(bool(context.options, 'ignoreEllipsis', true) ? /(?<!\.)\.\.(?!\.)|\.{4,}/g : /\.{2,}/g);
  for (const pattern of patterns) {
    for (const match of masked.matchAll(pattern)) {
      if (sourceMasked.includes(match[0])) continue;
      const r = { start: match.index, end: match.index + match[0].length };
      findings.push({
        checkId: 'punctuation.extra',
        message: 'Repeated punctuation',
        detail: `The translation contains ${quote(match[0])}, which the source does not have.`,
        expected: 'Use a single punctuation mark (or a proper ellipsis).',
        targetHighlights: [r],
        suggestion: applyEdits(segment.target.text, [{ ...r, insert: masked[r.start] }]),
      });
    }
  }
  return findings;
};

/** Spanish: a ? or ! whose sentence has no opening ¿ or ¡. */
function missingOpeningMarks(segment: QaSegment): TextRange[] {
  const target = maskTagsAndUrls(segment.target);
  const hits: TextRange[] = [];
  let sentenceStart = 0;
  for (let i = 0; i < target.length; i++) {
    const ch = target[i];
    if (ch === '?' || ch === '!') {
      if (target[i - 1] !== '?' && target[i - 1] !== '!' && !target.slice(sentenceStart, i).includes(ch === '?' ? '¿' : '¡')) hits.push({ start: i, end: i + 1 });
      sentenceStart = i + 1;
    } else if ((ch === '.' || ch === '…') && !/\d/.test(target[i + 1] ?? '')) {
      sentenceStart = i + 1;
    }
  }
  return hits;
}

const punctuationMismatch: SegmentCheck = (segment, context) => {
  const findings: Finding[] = [];
  if (OPENING_MARKS.has(languageOf(context.targetLanguage)) && bool(context.options, 'openingMarks', true)) {
    for (const hit of missingOpeningMarks(segment)) {
      const question = segment.target.text[hit.start] === '?';
      findings.push({
        checkId: 'punctuation.mismatch',
        message: `Missing opening ${question ? '¿' : '¡'} (Spanish)`,
        detail: `${question ? 'A question' : 'An exclamation'} in the translation has no opening ${question ? '¿' : '¡'}.`,
        expected: 'Open Spanish questions with ¿ and exclamations with ¡.',
        targetHighlights: [hit],
      });
    }
  }
  const { source, target } = endPair(segment, context);
  if (!source.cls || !target.cls || source.abbreviation || target.abbreviation) return findings;
  // A salutation ends with a colon in Chinese, Japanese or Spanish ("Dear Valued Customer," / "親愛的消費者：").
  if (source.cls === 'comma' && target.cls === 'colon') return findings;
  const equivalents = bool(context.options, 'allowLocaleEquivalents', true);
  if (equivalents ? source.cls === target.cls : source.mark === target.mark) return findings;
  if (target.cls === 'period' && markedInWord(segment, context, source.cls)) return findings;
  const mark = localEndMark(source.cls, context.targetLanguage, source.mark);
  return [
    ...findings,
    {
      checkId: 'punctuation.mismatch',
      message: 'Different end punctuation',
      detail: `The source ends with ${quote(source.mark)}, the translation with ${quote(target.mark)}.`,
      expected: `End the translation with ${quote(mark)}.`,
      sourceHighlights: [{ start: source.index, end: source.index + source.mark.length }],
      targetHighlights: [{ start: target.index, end: target.index + target.mark.length }],
      suggestion: applyEdits(segment.target.text, [{ start: target.index, end: target.index + target.mark.length, insert: mark }]),
    },
  ];
};

const BRACKETS: [string, string, string][] = [
  ['round', '(（', ')）'],
  ['square', '[［【', ']］】'],
];

const brackets: SegmentCheck = (segment) => {
  const prepare = (text: EngineText) => maskTagsAndUrls(text).replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length));
  const source = prepare(segment.source);
  const target = prepare(segment.target);
  // One finding per bracket kind: an imbalance is a count, so its brackets are highlighted together.
  const findings: Finding[] = [];
  for (const [name, opens, closes] of BRACKETS) {
    const countIn = (text: string, chars: string) => [...text].filter((c) => chars.includes(c)).length;
    const [so, sc, to, tc] = [countIn(source, opens), countIn(source, closes), countIn(target, opens), countIn(target, closes)];
    // A segment may legitimately split inside brackets: only an imbalance the source does not have is reported.
    // A translation with every bracket paired has none unpaired, even when the source has a list marker ("c) …").
    if (to - tc === so - sc || to === tc) continue;
    findings.push({
      checkId: 'punctuation.brackets',
      message: `Unpaired ${name} bracket`,
      detail: `The translation has ${plural(to, `opening ${name} bracket`)} and ${plural(tc, 'closing one', 'closing ones')}${so - sc !== 0 ? ` (source: ${so} and ${sc})` : ''}.`,
      expected: 'Every opening bracket needs a closing bracket, as in the source.',
      targetHighlights: rangesOf(target, new RegExp(`[${escapeRegex(opens + closes)}]`, 'g')),
    });
  }
  return findings;
};

// ------------------------------------------------------------------- tags

/**
 * Tags that must match between source and translation. Formatting tags (bold, a font: Trados shows them as formatting,
 * not as tags) are left out with `ignoreFormatting`, as Trados' Tag Verifier does by default (Ignore formatting tags).
 */
function markupTags(text: EngineText, ignoreFormatting = false): EngineTag[] {
  // The pieces of a pair Trados cloned at segment boundaries (SDL:AutoCloned, same id) are one tag: a translation may
  // join two pieces or split one, and Trados writes them back as the one original tag.
  const pieces = new Set<string>();
  return text.tags.filter((t) => {
    if (t.placeholder || isSpaceTag(t) || (ignoreFormatting && t.formatting)) return false;
    if (!t.cloned) return true;
    const piece = `${t.kind}\u0001${t.key}`;
    if (pieces.has(piece)) return false;
    pieces.add(piece);
    return true;
  });
}

/** Where tags are, to find them in the Trados Editor: formatting or not, their Trados id, and the text before them. */
function tagPlace(text: EngineText, group: EngineTag[]): string {
  const masked = maskTags(text);
  const before = masked.slice(0, group[0].start).split(MASK).join('').trimEnd();
  const after = masked.slice(group[group.length - 1].end).split(MASK).join('').trim();
  const ids = group.filter((t) => t.key !== t.text).map((t) => t.key);
  return [
    group.some((t) => t.formatting) ? 'a formatting tag: the Trados Editor shows its formatting, not the tag' : '',
    ids.length > 0 ? `Trados tag id ${ids.join(', ')}` : '',
    !before ? 'at the start' : !after ? 'at the end' : `after “${[...before].slice(-24).join('').trimStart()}”`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function diffTags(source: EngineTag[], target: EngineTag[]) {
  const pool = [...target];
  const unmatched: EngineTag[] = [];
  for (const tag of source) {
    const index = pool.findIndex((t) => t.key === tag.key && t.kind === tag.kind);
    if (index >= 0) pool.splice(index, 1);
    else unmatched.push(tag);
  }
  // The same standalone tag under another id: Bilingual Excel numbers the line-break tags of source and target
  // separately, so "↵" in both is not a changed tag.
  const missing: EngineTag[] = [];
  for (const tag of unmatched) {
    const index = tag.kind === 'standalone' ? pool.findIndex((t) => t.kind === 'standalone' && t.text === tag.text) : -1;
    if (index >= 0) pool.splice(index, 1);
    else missing.push(tag);
  }
  // A standalone tag replaced by another (an emoji changed, 🖤 → 👀) is one change, not a missing and an extra tag.
  // A second copy of a source tag is not a change: <p1> twice where the source has <p1> and </p1> is a missing </p1>
  // and a duplicated <p1> (Trados tag ids 115 missing, 114 twice).
  const sourceKeys = new Set(source.map((t) => t.key));
  const changed: { from: EngineTag; to: EngineTag }[] = [];
  for (const from of missing.filter((t) => t.kind === 'standalone')) {
    const at = pool.findIndex((t) => t.kind === 'standalone' && !sourceKeys.has(t.key));
    if (at < 0) break;
    changed.push({ from, to: pool[at] });
    pool.splice(at, 1);
    missing.splice(missing.indexOf(from), 1);
  }
  return { missing, extra: pool, changed };
}

// Parts of one emoji written as tags of their own: variation selector, zero-width joiner, skin tone, keycap, tag characters.
const EMOJI_PART = /^&#x(fe0[ef]|200d|1f3f[b-f]|20e3|e00[2-7][0-9a-f]);$/i;

/** Adjacent tags that form one emoji (⚠ + U+FE0F) as one group: one finding, not one per part. */
function emojiGroups(tags: EngineTag[]): EngineTag[][] {
  const groups: EngineTag[][] = [];
  for (const tag of [...tags].sort((a, b) => a.start - b.start)) {
    const last = groups[groups.length - 1]?.at(-1);
    const joins = last && tag.kind === 'standalone' && last.kind === 'standalone' && last.end === tag.start && (EMOJI_PART.test(tag.text) || /^&#x200d;$/i.test(last.text));
    if (joins) groups[groups.length - 1].push(tag);
    else groups.push([tag]);
  }
  return groups;
}

/** One tag as describeTag shows it; an emoji of several tags with its character and code points. */
function describeTags(group: EngineTag[]): string {
  if (group.length === 1) return describeTag(group[0].text);
  const text = group.map((t) => t.text).join('');
  const chars = group.map((t) => /&#x([0-9a-f]+);/i.exec(t.text)).map((m) => (m ? String.fromCodePoint(parseInt(m[1], 16)) : '')).join('');
  return `“${text}” (${chars} ${codePointsOf(chars)})`;
}

const spanOf = (group: EngineTag[]): TextRange => ({ start: group[0].start, end: group[group.length - 1].end });

const tagsMissing: SegmentCheck = (segment, context) => {
  const ignoreFormatting = bool(context.options, 'ignoreFormatting', true);
  const { missing, changed } = diffTags(markupTags(segment.source, ignoreFormatting), markupTags(segment.target, ignoreFormatting));
  return [
    ...emojiGroups(missing).map((group) => ({
      checkId: 'tags.missing',
      message: 'Missing tag',
      detail: `The tag ${describeTags(group)} from the source (${tagPlace(segment.source, group)}) is not in the translation.`,
      expected: 'Every tag in the source must be kept in the translation.',
      sourceHighlights: [spanOf(group)],
    })),
    ...changed.map((c) => ({
      checkId: 'tags.missing',
      message: 'Tag changed',
      detail: `${describeTag(c.from.text)} of the source (${tagPlace(segment.source, [c.from])}) is ${describeTag(c.to.text)} in the translation (${tagPlace(segment.target, [c.to])}).`,
      expected: 'Keep the tags of the source; a placeholder such as an emoji must not be replaced.',
      sourceHighlights: [tagRange(c.from)],
      targetHighlights: [tagRange(c.to)],
    })),
  ];
};

const tagsExtra: SegmentCheck = (segment, context) => {
  const ignoreFormatting = bool(context.options, 'ignoreFormatting', true);
  const source = markupTags(segment.source, ignoreFormatting);
  const target = markupTags(segment.target, ignoreFormatting);
  const same = (tag: EngineTag) => (t: EngineTag) => t.key === tag.key && t.kind === tag.kind;
  return emojiGroups(diffTags(source, target).extra).map((group) => {
    const inSource = group.length === 1 ? source.filter(same(group[0])).length : 0;
    // A source tag the translation has more often (a <p1> inserted twice): named as a copy, not as a foreign tag.
    if (inSource > 0)
      return {
        checkId: 'tags.extra',
        message: 'Duplicated tag',
        detail: `${describeTag(group[0].text)} is in the translation ${times(target.filter(same(group[0])).length)} (this copy: ${tagPlace(segment.target, group)}), in the source ${times(inSource)}.`,
        expected: 'Keep each tag as often as the source has it: delete the extra copy, and put in the tag that belongs there.',
        targetHighlights: [spanOf(group)],
      };
    return {
      checkId: 'tags.extra',
      message: 'Extra tag',
      detail: `${describeTags(group)} in the translation (${tagPlace(segment.target, group)}) is not in the source.`,
      expected: 'The translation should only contain the tags of the source.',
      targetHighlights: [spanOf(group)],
    };
  });
};

// Embedded markup that Trados keeps as two placeholders (<p1> and </p1>, Bilingual Excel and other embedded content):
// one opens and one closes, so their order matters like a tag pair's.
const OPENING_MARKUP = /^<[a-z][\w:.-]*(?:\s[^<>]*)?(?<!\/)>$/i;
const CLOSING_MARKUP = /^<\/[a-z][\w:.-]*\s*>$/i;
const opensOrCloses = (t: EngineTag) => t.kind === 'standalone' && (OPENING_MARKUP.test(t.text) || CLOSING_MARKUP.test(t.text));

const tagsOrder: SegmentCheck = (segment, context) => {
  const ignoreStandalone = bool(context.options, 'ignoreStandalone', true);
  const ignoreFormatting = bool(context.options, 'ignoreFormatting', true);
  const relevant = (tags: EngineTag[]) => markupTags({ text: '', tags }, ignoreFormatting).filter((t) => !(ignoreStandalone && t.kind === 'standalone' && !opensOrCloses(t)));
  const source = relevant(segment.source.tags);
  const target = relevant(segment.target.tags);
  const { missing, extra, changed } = diffTags(source, target);
  if (missing.length > 0 || extra.length > 0 || changed.length > 0 || source.length < 2) return [];
  const sequence = (tags: EngineTag[]) => tags.map((t) => `${t.kind}:${t.key}`).join(' ');
  if (sequence(source) === sequence(target)) return [];
  return [
    {
      checkId: 'tags.order',
      message: 'Tag order changed',
      detail: `Source order: ${source.map((t) => t.text).join(' ')} · translation: ${target.map((t) => t.text).join(' ')}.`,
      expected: 'Paired tags must open and close in a valid order, like the source.',
      sourceHighlights: source.map(tagRange),
      targetHighlights: target.map(tagRange),
    },
  ];
};

const tagsAttributes: SegmentCheck = (segment) => {
  const source = markupTags(segment.source);
  const changed: [EngineTag, EngineTag][] = [];
  for (const tag of markupTags(segment.target)) {
    const match = source.find((s) => s.key === tag.key && s.kind === tag.kind);
    if (match && match.text !== tag.text && /\s\w+=/.test(match.text)) changed.push([match, tag]);
  }
  return changed.map(([s, t]) => ({
    checkId: 'tags.attributes',
    message: 'Tag attributes changed',
    detail: `${quote(s.text, 60)} became ${quote(t.text, 60)}.`,
    expected: 'Attribute values (links, classes) must be identical to the source.',
    sourceHighlights: [tagRange(s)],
    targetHighlights: [tagRange(t)],
  }));
};

// ---------------------------------------------------------- placeholders

interface PlaceholderToken {
  text: string;
  start: number;
  end: number;
}

/** "{name}, {{name}}, %s, %1$s, ${name}" -> one regular expression. */
function patternFromOption(option: string): RegExp | null {
  const parts = option
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) =>
      escapeRegex(p)
        .replace(/\\\{\\\{name\\\}\\\}/g, '\\{\\{[^{}]+\\}\\}')
        .replace(/\\\{name\\\}/g, '\\{[^{}\\s]+\\}')
        .replace(/%1\\\$s/g, '%\\d+\\$[sd@]')
        .replace(/name/g, '[^{}\\s]+'),
    );
  if (parts.length === 0) return null;
  try {
    return new RegExp(parts.join('|'), 'g');
  } catch {
    return null;
  }
}

function placeholders(text: EngineText, custom: RegExp | null): PlaceholderToken[] {
  const tokens: PlaceholderToken[] = text.tags.filter((t) => t.placeholder).map((t) => ({ text: t.text, start: t.start, end: t.end }));
  const masked = maskTags(text);
  const covered = (start: number, end: number) => tokens.some((t) => start < t.end && end > t.start);
  for (const pattern of [PLACEHOLDER_TEXT, custom]) {
    if (!pattern) continue;
    for (const match of masked.matchAll(new RegExp(pattern.source, 'g'))) {
      const end = match.index + match[0].length;
      if (match[0].length > 0 && !match[0].includes(MASK) && !covered(match.index, end)) tokens.push({ text: match[0], start: match.index, end });
    }
  }
  return tokens.sort((a, b) => a.start - b.start);
}

function comparePlaceholders(segment: QaSegment, context: CheckContext) {
  const custom = patternFromOption(str(context.options, 'patterns', ''));
  const source = placeholders(segment.source, custom);
  const pool = placeholders(segment.target, custom);
  const missing: PlaceholderToken[] = [];
  for (const token of source) {
    const index = pool.findIndex((t) => t.text === token.text);
    if (index >= 0) pool.splice(index, 1);
    else missing.push(token);
  }
  const loose = (s: string) => s.toLowerCase().replace(/\s+/g, '').replace(/o/g, '0');
  const modified: [PlaceholderToken, PlaceholderToken][] = [];
  for (const token of [...missing]) {
    const index = pool.findIndex((t) => loose(t.text) === loose(token.text));
    if (index >= 0) {
      modified.push([token, pool.splice(index, 1)[0]]);
      missing.splice(missing.indexOf(token), 1);
    }
  }
  return { missing, modified, added: pool };
}

const placeholdersMissing: SegmentCheck = (segment, context) => {
  return comparePlaceholders(segment, context).missing.map((p) => ({
    checkId: 'placeholders.missing',
    message: `Missing placeholder ${p.text}`,
    detail: `${quote(p.text)} from the source is not in the translation. The value is inserted at runtime, so the text breaks without it.`,
    expected: 'Copy every placeholder exactly as in the source.',
    sourceHighlights: [{ start: p.start, end: p.end }],
  }));
};

const placeholdersModified: SegmentCheck = (segment, context) => {
  const { modified, added } = comparePlaceholders(segment, context);
  return [
    ...modified.map(([s, t]) => ({
      checkId: 'placeholders.modified',
      message: 'Placeholder modified',
      detail: `${quote(s.text)} was changed to ${quote(t.text)}.`,
      expected: 'Placeholders must be identical to the source (same case, no spaces).',
      sourceHighlights: [{ start: s.start, end: s.end }],
      targetHighlights: [{ start: t.start, end: t.end }],
      suggestion: applyEdits(segment.target.text, [{ start: t.start, end: t.end, insert: s.text }]),
    })),
    ...added.map((p) => ({
      checkId: 'placeholders.modified',
      message: 'Placeholder not in source',
      detail: `${quote(p.text)} in the translation is not in the source.`,
      expected: 'The translation should only use the placeholders of the source.',
      targetHighlights: [{ start: p.start, end: p.end }],
    })),
  ];
};

// ---------------------------------------------------- special characters

const SYMBOL_EQUIVALENTS: Record<string, string[]> = { '©': ['(c)'], '®': ['(r)'], '™': ['(tm)'] };

const specialMissing: SegmentCheck = (segment, context) => {
  const symbols = str(context.options, 'symbols', '®, ©, ™, °').split(',').map((s) => s.trim()).filter(Boolean);
  const sourceMasked = maskTagsAndUrls(segment.source);
  const source = sourceMasked.toLowerCase();
  const target = maskTagsAndUrls(segment.target).toLowerCase();
  const done = new Set<string>();
  // One finding per symbol: a count difference, so the symbol's places in the source are highlighted together.
  const findings: Finding[] = [];
  for (const symbol of symbols) {
    const canonical = Object.keys(SYMBOL_EQUIVALENTS).find((k) => k === symbol || SYMBOL_EQUIVALENTS[k].includes(symbol.toLowerCase())) ?? symbol;
    if (done.has(canonical)) continue;
    done.add(canonical);
    const variants = [canonical.toLowerCase(), ...(SYMBOL_EQUIVALENTS[canonical] ?? [])];
    const inSource = variants.reduce((n, v) => n + count(source, v), 0);
    const inTarget = variants.reduce((n, v) => n + count(target, v), 0);
    if (inTarget >= inSource) continue;
    findings.push({
      checkId: 'specialCharacters.missing',
      message: `Missing ${canonical}`,
      detail: `${quote(canonical)} in the source is missing from the translation${inSource > 1 ? ` (${inSource} in the source, ${inTarget} in the translation)` : ''}.`,
      expected: 'Keep trademark and special symbols of the source.',
      sourceHighlights: variants.flatMap((v) => rangesOf(sourceMasked, new RegExp(escapeRegex(v), 'giu'))),
    });
  }
  return findings;
};

const UNEXPECTED: [RegExp, string][] = [
  [/�/g, 'replacement character (�)'],
  [/Ã[\u0080-¿]|Â[ -¿]|â€[\u0080-¿™œ˜š“”’‘–—]?/g, 'mis-encoded text'],
  [/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, 'control character'],
  [/﻿/g, 'byte-order mark'],
];

const specialUnexpected: SegmentCheck = (segment) => {
  const findings: Finding[] = [];
  for (const [pattern, label] of UNEXPECTED) {
    const inTarget = rangesOf(segment.target.text, pattern);
    const inSource = rangesOf(segment.source.text, pattern).length;
    if (inTarget.length <= inSource) continue;
    // Each place is its own finding, unless the source has some too (then which ones are extra is unknown).
    for (const highlights of inSource === 0 ? inTarget.map((r) => [r]) : [inTarget]) {
      findings.push({
        checkId: 'specialCharacters.unexpected',
        message: 'Unexpected characters',
        detail: `The translation contains ${label === 'mis-encoded text' ? label : `a ${label}`}, which usually means an encoding or copy-paste problem.`,
        expected: 'Retype the affected characters in Trados Studio.',
        targetHighlights: highlights,
      });
    }
  }
  return findings;
};

// The x or * of a dimension ("8*30", "8.8 X 6.4in", "60cm x 50cm") is the multiplication sign ×.
const SYMBOL = /[\p{Sc}%+=#×±÷％＋＝＃٪]|(?<=\d[\p{L}"″]{0,4}\s?)[xX*](?=\s?\d)/gu;
// NFKC: full-width forms used in Chinese and Japanese (５０％, ＄) count as % and $; the Arabic percent sign ٪ is %.
const symbolKey = (symbol: string) => (/^[xX*]$/.test(symbol) ? '×' : symbol === '٪' ? '%' : symbol.normalize('NFKC'));

const specialSymbols: SegmentCheck = (segment, context) => {
  const allowCurrency = bool(context.options, 'allowCurrencyLocalization', false);
  const prepare = (text: EngineText) => maskTagsAndUrls(text).replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length));
  // "Code + Campaign Benefit", "product + 30% off": a plus between words (letters with their marks, as in Khmer or
  // Hindi, or a word and a number) is a conjunction, often written as a word ("i", "et"). Between two numbers it is math.
  const conjunction = (text: string, at: number) => {
    const before = /[\p{L}\p{M}\p{N}]\s*$/u.exec(text.slice(0, at))?.[0];
    const after = /^\s*[\p{L}\p{M}\p{N}]/u.exec(text.slice(at + 1))?.[0];
    return Boolean(before && after) && !(/\p{N}/u.test(before!) && /\p{N}/u.test(after!));
  };
  // "Ages 3+", "Add {0}+ to cart": "or more", often written as a word (이상, 以上). "#1 Summer Apple": a number sign.
  const orMore = (text: string, at: number) => new RegExp(`[\\p{N}${MASK}]$`, 'u').test(text.slice(0, at)) && !/^\s*\p{N}/u.test(text.slice(at + 1));
  const numberSign = (text: string, at: number) => /^\p{N}/u.test(text.slice(at + 1));
  // A letter x of the source ("1 X 4.5L Air Fryer", "4m X 3 Rolls") is often a count the translation writes as words.
  const letterTimes = (text: string, at: number) => /[xX*]/.test(text[at]);
  const isOptional = (key: string, text: string, at: number) => (key === '+' && (conjunction(text, at) || orMore(text, at))) || (key === '#' && numberSign(text, at)) || (key === '×' && letterTimes(text, at));
  const tally = (text: string, optional: Map<string, number>, optionalIf: (key: string, at: number) => boolean) => {
    const counts = new Map<string, number>();
    for (const match of text.matchAll(SYMBOL)) {
      const key = allowCurrency && /\p{Sc}/u.test(match[0]) ? 'currency' : symbolKey(match[0]);
      const into = optionalIf(key, match.index) ? optional : counts;
      into.set(key, (into.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const sourceText = prepare(segment.source);
  const targetText = prepare(segment.target);
  // A conjunction, "or more" plus or number sign of the source may be kept or written as a word.
  const optional = new Map<string, number>();
  const source = tally(sourceText, optional, (key, at) => isOptional(key, sourceText, at));
  // A plus of the translation between words may stand for an "and" of the source ("8 backgrounds + 8 stickers").
  const sourceAnds = (plainText(segment.source).match(/(?<![\p{L}])(?:and|plus|with)(?![\p{L}])|&/giu) ?? []).length;
  const targetConjunctions = new Map<string, number>();
  const target = tally(targetText, targetConjunctions, (key, at) => key === '+' && conjunction(targetText, at));
  // "35% off" is "65 折" in Chinese and "3割引" in Japanese: the percent sign becomes the word.
  const discounts = ['zh', 'ja'].includes(languageOf(context.targetLanguage)) ? (targetText.match(/\d\s?[折割]/gu) ?? []).length : 0;
  // One finding per symbol whose count differs ($ replaced by € is one: currencies form one group); its places
  // on both sides are highlighted together.
  const groups = new Map<string, Finding>();
  for (const key of new Set([...source.keys(), ...target.keys(), ...optional.keys(), ...targetConjunctions.keys()])) {
    const extra = targetConjunctions.get(key) ?? 0;
    const t = (target.get(key) ?? 0) + extra;
    const s = (source.get(key) ?? 0) + (optional.get(key) ?? 0);
    const required = Math.max(0, (source.get(key) ?? 0) - (key === '%' ? discounts : 0));
    if (t >= required && t <= s + Math.min(extra, sourceAnds)) continue;
    const currency = key === 'currency' || /\p{Sc}/u.test(key);
    const label = key === 'currency' ? 'currency symbols' : `${quote(key)} (${codePointsOf(key)})`;
    const of = (text: string) => [...text.matchAll(SYMBOL)].filter((m) => (key === 'currency' ? /\p{Sc}/u.test(m[0]) : symbolKey(m[0]) === key)).map((m) => ({ start: m.index, end: m.index + m[0].length }));
    const group = groups.get(currency ? 'currency' : key);
    if (group) {
      group.detail = `${group.detail.slice(0, -1)}; ${label}: ${s} in the source, ${t} in the translation.`;
      group.sourceHighlights!.push(...of(sourceText));
      group.targetHighlights!.push(...of(targetText));
      continue;
    }
    groups.set(currency ? 'currency' : key, {
      checkId: 'specialCharacters.symbols',
      message: 'Symbol mismatch',
      detail: `${label}: ${s} in the source, ${t} in the translation.`,
      expected: allowCurrency ? 'Keep percent and math symbols of the source.' : 'Keep currency, percent and math symbols of the source.',
      sourceHighlights: of(sourceText),
      targetHighlights: of(targetText),
    });
  }
  return [...groups.values()];
};

// --------------------------------------------------------- capitalization

const isCased = (ch: string) => ch.toLowerCase() !== ch.toUpperCase();

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’_-]*/gu;

// Like the QA Checker (GetFirstLetterCategory): the first word decides, so a leading
// quantity such as "1pc", "49pcs" or "4-in-1" is skipped.
function firstWord(masked: string): { ch: string; index: number } | null {
  for (const match of masked.matchAll(WORD)) {
    if (/\p{L}/u.test(match[0][0])) return { ch: match[0][0], index: match.index };
  }
  return null;
}

/**
 * One side starts with a variable and the other does not ("{0} credit applied." / "Đã áp dụng {0} tín dụng."):
 * the translation moved the variable, so its first word starts the sentence and the source's does not.
 */
function movedLeadingVariable(segment: QaSegment): boolean {
  const before = (text: EngineText) => {
    const masked = maskTags(text);
    const first = firstWord(masked);
    if (!first) return false;
    return text.tags.some((tag) => tag.placeholder && tag.start < first.index) || [...masked.slice(0, first.index).matchAll(PLACEHOLDER_TEXT)].length > 0;
  };
  return before(segment.source) !== before(segment.target);
}

// Scripts with sentence case. In Korean, Chinese or Thai a Latin first word is a name ("iPhone 17 시리즈와 호환").
export const CASED_SCRIPTS = new Set(['Latn', 'Cyrl', 'Grek', 'Armn']);

const initialCaps: SegmentCheck = (segment, context) => {
  if (NO_CAPITALS.has(languageOf(context.targetLanguage)) || !CASED_SCRIPTS.has(scriptOf(context.targetLanguage))) return [];
  const maskedSource = maskTags(segment.source);
  const maskedTarget = maskTags(segment.target);
  const source = firstWord(maskedSource);
  const target = firstWord(maskedTarget);
  if (!source || !target || !isCased(source.ch) || !isCased(target.ch) || movedLeadingVariable(segment)) return [];
  // The first word starts the sentence only after nothing but spaces, tags and opening marks: after a quantity
  // ("1 set of toilet brush kit" / "Kit scopino per WC, 1 set"), a list marker ("a.", "12.", "f)") or a comma of a
  // continued sentence (", Puzzle Toy"), its case says nothing about the sentence.
  const opens = new RegExp(`^[\\s${MASK}"'“‘„«‹(\\[¡¿]*$`, 'u');
  const wordAt = (masked: string, index: number) => masked.slice(index).match(/^[\p{L}\p{M}\p{N}]+/u)?.[0] ?? '';
  const sourceWord = wordAt(maskedSource, source.index);
  const targetWord = wordAt(maskedTarget, target.index);
  if (!opens.test(maskedSource.slice(0, source.index)) || !opens.test(maskedTarget.slice(0, target.index))) return [];
  if (/^\p{L}[.)](\s|$)/u.test(maskedSource.slice(source.index)) || /^\p{L}[.)](\s|$)/u.test(maskedTarget.slice(target.index))) return [];
  // A name with a capital inside ("iPhone", "eBay") keeps its own case.
  if (/^\p{Ll}+\p{Lu}/u.test(sourceWord) || /^\p{Ll}+\p{Lu}/u.test(targetWord)) return [];
  // An acronym ("DIY craft creators") is in capitals for itself, not because it starts the sentence.
  if ([...sourceWord].filter((c) => /\p{L}/u.test(c)).length >= 2 && sourceWord === sourceWord.toUpperCase()) return [];
  const sourceUpper = source.ch === source.ch.toUpperCase();
  const targetUpper = target.ch === target.ch.toUpperCase();
  if (sourceUpper === targetUpper) return [];
  const fixed = sourceUpper ? toMarketUpper(target.ch, context.targetLanguage) : toMarketLower(target.ch, context.targetLanguage);
  return [
    {
      checkId: 'capitalization.initial',
      message: sourceUpper ? 'Translation starts in lowercase' : 'Translation starts in uppercase',
      detail: `The source starts with ${quote(source.ch)}, the translation with ${quote(target.ch)}.`,
      expected: 'Match the initial capitalization of the source unless the target language requires otherwise.',
      sourceHighlights: [{ start: source.index, end: source.index + source.ch.length }],
      targetHighlights: [{ start: target.index, end: target.index + target.ch.length }],
      suggestion: applyEdits(segment.target.text, [{ start: target.index, end: target.index + target.ch.length, insert: fixed }]),
    },
  ];
};

const uppercaseWords: SegmentCheck = (segment, context) => {
  if (NO_CAPITALS.has(languageOf(context.targetLanguage))) return [];
  const upper = (text: string) => toMarketUpper(text, context.targetLanguage);
  const lower = (text: string) => toMarketLower(text, context.targetLanguage);
  const source = maskTags(segment.source);
  const target = maskTags(segment.target);
  const tokens = [...source.matchAll(/(?<![\p{L}\p{N}])\p{Lu}{2,}[\p{Lu}\p{N}]*(?![\p{L}\p{N}])/gu)];
  const changed: { word: string; found: string; index: number }[] = [];
  // Several capitalized words in a row are emphasis ("WITHIN 30 DAYS"), not acronyms.
  const adjacent = (a: RegExpExecArray | RegExpMatchArray | undefined, b: RegExpExecArray | RegExpMatchArray | undefined) =>
    Boolean(a && b) && /^[\s\d]*$/.test(source.slice((a!.index ?? 0) + a![0].length, b!.index ?? 0));
  const lowercaseAcronyms = LOWERCASE_ACRONYMS[languageOf(context.targetLanguage)];
  tokens.forEach((token, i) => {
    if (adjacent(tokens[i - 1], token) || adjacent(token, tokens[i + 1])) return;
    const word = token[0];
    // "APP" is the word app in capitals, not an acronym.
    if (/^APPS?$/.test(word)) return;
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(word)}(?![\\p{L}\\p{N}])`, 'u').test(target)) return;
    // Not inside a domain or file name ("shop.example.uk").
    const variant = new RegExp(`(?<![\\p{L}\\p{N}.])${escapeRegex(word)}(?![\\p{L}\\p{N}]|\\.[\\p{L}\\p{N}])`, 'iu').exec(target);
    if (!variant) return;
    // A brand spelled with its own capitals ("IOS" / "iOS"), or an acronym the language writes in lowercase ("led" in Dutch).
    if (/^\p{Ll}+\p{Lu}/u.test(variant[0]) || (lowercaseAcronyms?.has(variant[0].toLowerCase()) && variant[0] !== upper(variant[0]))) return;
    changed.push({ word, found: variant[0], index: variant.index });
  });
  const findings: Finding[] = [];

  // Whole-segment case, like the QA Checker's CheckGlobalCaps (only for scripts with letter case).
  const sourcePlain = plainText(segment.source);
  const targetPlain = plainText(segment.target);
  const hasCase = (s: string) => /[\p{Lu}\p{Ll}]/u.test(s);
  // A lone acronym of up to three letters ("CTA", "FAQ") is not a heading written in capitals.
  const loneAcronym = /^\p{Lu}{1,3}$/u.test(sourcePlain.trim());
  if (hasCase(sourcePlain) && hasCase(targetPlain) && !loneAcronym) {
    const allUpper = sourcePlain === sourcePlain.toUpperCase();
    const allLower = sourcePlain === sourcePlain.toLowerCase();
    // In a lowercase source, the first word of each sentence of the translation may start with a capital (the
    // initial-capital check reports the first letter), and an acronym of the translation ("WC") keeps its capitals.
    const firstIndex = firstWord(target)?.index;
    const startsSentence = (index: number) => index === firstIndex || /[.!?]\s+$/u.test(target.slice(0, index));
    const wrong = [...target.matchAll(WORD)].filter((w) => {
      if (allUpper) return w[0] !== upper(w[0]);
      if (!allLower || /^\p{Lu}{2,}[\p{Lu}\p{N}]*$/u.test(w[0])) return false;
      const word = startsSentence(w.index) ? lower(w[0][0]) + w[0].slice(1) : w[0];
      return word !== lower(word);
    });
    if (wrong.length > 0) {
      findings.push({
        checkId: 'capitalization.uppercase',
        message: allUpper ? 'Source in capitals, translation is not' : 'Source in lowercase, translation is not',
        detail: allUpper ? 'The whole source is written in capital letters but the translation is not.' : 'The whole source is written in lowercase but the translation is not.',
        expected: allUpper ? 'Write the translation in capitals too (e.g. buttons and headings).' : 'Keep the translation in lowercase like the source.',
        // The words in the other case, not the whole segment.
        targetHighlights: wrong.map((w) => ({ start: w.index, end: w.index + w[0].length })),
        suggestion: allUpper ? upper(segment.target.text) : undefined,
      });
    }
  }

  for (const c of changed) {
    findings.push({
      checkId: 'capitalization.uppercase',
      message: 'Uppercase word changed',
      detail: `${quote(c.word)} is written ${quote(c.found)}.`,
      expected: 'Keep acronyms and uppercase words exactly as in the source.',
      targetHighlights: [{ start: c.index, end: c.index + c.found.length }],
      suggestion: applyEdits(segment.target.text, [{ start: c.index, end: c.index + c.found.length, insert: c.word }]),
    });
  }
  return findings;
};

// --------------------------------------------------------- repeated words

// Grammatical repeats: "nous nous", "had had", Sinhala "එක් එක්" (each), Hindi "धीरे धीरे" (slowly), "अलग अलग" (different).
const ALLOWED_REPEATS: Record<string, string[]> = {
  fr: ['nous', 'vous'], en: ['that', 'had'], de: ['die', 'der', 'das', 'den', 'dem'], nl: ['dat', 'die'],
  si: ['එක්'], hi: ['धीरे', 'अलग', 'साथ', 'बार', 'कभी', 'जगह', 'घर'],
};

const repeatedWords: SegmentCheck = (segment, context) => {
  const ignoreNumbers = bool(context.options, 'ignoreNumbers', true);
  const ignoreCase = bool(context.options, 'ignoreCase', true);
  const target = maskTags(segment.target);
  const source = maskTags(segment.source).toLowerCase();
  const allowed = ALLOWED_REPEATS[languageOf(context.targetLanguage)] ?? [];
  const hits: { word: string; start: number; end: number; dupStart: number }[] = [];
  const pattern = new RegExp('(?<![\\p{L}\\p{N}])([\\p{L}\\p{M}\\p{N}]+)([ \\u00A0]+)\\1(?![\\p{L}\\p{M}\\p{N}])', ignoreCase ? 'giu' : 'gu');
  for (const match of target.matchAll(pattern)) {
    const word = match[1];
    if (ignoreNumbers && /^\p{N}+$/u.test(word)) continue;
    if (allowed.includes(word.toLowerCase()) || source.includes(match[0].toLowerCase())) continue;
    // Different case mid-sentence is a different word ("nova Nova kolekcija": "new", then the brand Nova); "The the" still counts.
    const second = match[0].slice(word.length + match[2].length);
    if (second !== word && !(second === word.toLowerCase() && word[0] !== word[0].toLowerCase())) continue;
    hits.push({ word, start: match.index, end: match.index + match[0].length, dupStart: match.index + word.length });
  }
  return hits.map((h) => ({
    checkId: 'repeatedWords.repeated',
    message: `Repeated word ${quote(h.word)}`,
    detail: `${quote(h.word)} appears twice in a row.`,
    expected: 'Remove the duplicated word.',
    targetHighlights: [{ start: h.start, end: h.end }],
    suggestion: applyEdits(segment.target.text, [{ start: h.dupStart, end: h.end, insert: '' }]),
  }));
};

// ----------------------------------------------------------------- length

const codePoints = (text: string) => [...text].length;

const lengthDeviation: SegmentCheck = (segment, context) => {
  const source = plainText(segment.source).trim();
  const target = plainText(segment.target).trim();
  const sourceLength = visibleLength(source, context.sourceLanguage);
  const targetLength = visibleLength(target, context.targetLanguage);
  if (sourceLength === 0 || targetLength === 0 || sourceLength < num(context.options, 'minSourceLength', 20)) return [];
  if (countWords(source) < num(context.options, 'minSourceWords', 0)) return [];
  const expected = expectedLengthRatio(context.sourceLanguage, context.targetLanguage);
  const ratio = targetLength / sourceLength;
  const longer = num(context.options, 'maxLongerPercent', 60);
  const shorter = num(context.options, 'maxShorterPercent', 50);
  const percent = Math.round(ratio * 100);
  // A few characters of tolerance: ratios are unreliable for short UI strings.
  const slack = 8;
  if (bool(context.options, 'flagLonger', true) && targetLength > expected * sourceLength * (1 + longer / 100) + slack) {
    return [
      {
        checkId: 'length.deviation',
        message: 'Translation much longer than source',
        detail: `The translation has ${targetLength} characters, the source ${sourceLength} (${percent}% of the source length; expected about ${Math.round(expected * 100)}% for ${context.targetLanguage}).`,
        expected: `Check for added content. Flagged when more than ${longer}% longer than expected.`,
      },
    ];
  }
  if (bool(context.options, 'flagShorter', true) && targetLength < expected * sourceLength * (1 - shorter / 100) - slack) {
    return [
      {
        checkId: 'length.deviation',
        message: 'Translation much shorter than source',
        detail: `The translation has ${targetLength} characters, the source ${sourceLength} (${percent}% of the source length; expected about ${Math.round(expected * 100)}% for ${context.targetLanguage}).`,
        expected: `Check for missing content. Flagged when more than ${shorter}% shorter than expected.`,
      },
    ];
  }
  return [];
};

// ------------------------------------------------------------ untranslated

const emptyTranslation: SegmentCheck = (segment) => {
  if (plainText(segment.target).trim() !== '') return [];
  if (segment.target.tags.length === 0) {
    if (segment.source.text.trim() === '' && segment.source.tags.length === 0) return [];
    return [
      {
        checkId: 'untranslated.empty',
        message: 'Empty translation',
        detail: `Segment ${segment.number} has no translation${segment.status === 'notTranslated' ? ' (status: Not translated)' : ''}.`,
        expected: 'Translate the segment in Trados Studio.',
      },
    ];
  }
  // Only tags (e.g. copied from the source): untranslated when the source has text between its tags.
  if (!/[\p{L}\p{N}]/u.test(plainText(segment.source))) return [];
  return [
    {
      checkId: 'untranslated.empty',
      message: 'Translation has only tags',
      detail: `Segment ${segment.number} contains the tags but none of the text of the source.`,
      expected: 'Translate the text between the tags in Trados Studio.',
      targetHighlights: [{ start: 0, end: segment.target.text.length }],
    },
  ];
};

// NFC: a composed and a decomposed "é" (or Vietnamese ệ) are the same text.
function normalizeForIdentity(text: EngineText, ignoreTags: boolean) {
  const value = ignoreTags ? plainText(text) : text.text;
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

// Nothing to translate: hashtags, @mentions, standard and model codes (EN 13899, ISO 9001) and numbers with units (360 mm).
const NOT_TRANSLATABLE = /[#@][\p{L}\p{N}_.]+|(?<![\p{L}\p{N}])\p{Lu}{1,6}[-\s]?\p{N}[\p{N}\s.\-/:]*|\p{N}+(?:[.,]\p{N}+)?\s?(?:mm|cm|km|m|mg|kg|g|ml|l|kW|W|V|mAh|Ah|kHz|Hz|GB|MB|TB|°C|°F|in|ft|oz|lb)(?![\p{L}])/gu;

const identical: SegmentCheck = (segment, context) => {
  // Same language, same script (en-US → en-GB): most text stays as it is.
  if (sameWriting(context.sourceLanguage, context.targetLanguage)) return [];
  const source = normalizeForIdentity(segment.source, true);
  if (codePoints(source) < num(context.options, 'minLength', 4) || !hasLetters(source)) return [];
  if (segment.inKeywordList || !hasLetters(source.replace(NOT_TRANSLATABLE, ' '))) return [];
  const target = normalizeForIdentity(segment.target, true);
  const ignoreCase = bool(context.options, 'ignoreCase', true);
  if (ignoreCase ? source.toLowerCase() !== target.toLowerCase() : source !== target) return [];
  return [
    {
      checkId: 'untranslated.identical',
      message: 'Translation identical to source',
      detail: 'The translation is the same as the source text.',
      expected: 'Translate the segment, or confirm that it must stay in the source language (e.g. a product name).',
      targetHighlights: [{ start: 0, end: segment.target.text.length }],
    },
  ];
};

// Function words of the source languages the check knows: a run of words copied from the source counts as
// untranslated only with one of them (names and terms are copied without). A source language not listed here: the
// check looks only at Latin words left in a translation in another script (see below).
const wordSet = (list: string) => new Set(list.split(' '));
const STOPWORDS: Record<string, Set<string>> = {
  en: wordSet('the a an and or of to in on at for with from by your you our we us this that these those is are was be will can not if please have has it its as more all any about when which who than then'),
  de: wordSet('der die das den dem des ein eine einen einem einer und oder nicht mit von zu für auf ist sind wird werden bei aus nach wie auch nur noch ihr ihre sie wir uns diese dieser dieses'),
  fr: wordSet('le la les un une des du et ou pour avec sur dans par est sont pas plus vous nous votre vos ce cette ces qui que au aux'),
  es: wordSet('el la los las un una unos unas del y o para con por es son no más su sus que este esta estos estas al'),
  it: wordSet('il lo la gli le un una di del della dei e o per con su è sono non più che questo questa questi nel nella al alla'),
  pt: wordSet('o a os as um uma do da dos das e ou para com por em é são não mais seu sua que este esta no na ao'),
  nl: wordSet('de het een en of voor met op is zijn niet van te aan bij uw je we dit dat deze wordt worden'),
};

/** Source languages "Untranslated words" knows the function words of (the language compatibility matrix). */
export const FUNCTION_WORD_LANGUAGES = Object.keys(STOPWORDS);

// English small words that are also words of the target language ("Deze zachte mat is perfect" is Dutch): they do
// not show that a phrase is still in English. For other source languages, the target's own function words.
const STOPWORD_HOMOGRAPHS: Record<string, string[]> = {
  nl: ['in', 'is', 'of', 'was', 'we', 'as'], de: ['in', 'an', 'was', 'will'], it: ['a', 'in'], es: ['a'], pt: ['a', 'as'],
  fr: ['a', 'on', 'as', 'or'], ro: ['a'], ca: ['a'], fil: ['at'], tl: ['at'], vi: ['an', 'to', 'than', 'can'],
  sv: ['in', 'is', 'all', 'be'], da: ['at', 'for', 'is'], nb: ['at', 'for', 'is'], no: ['at', 'for', 'is'],
  cs: ['a', 'to', 'on', 'by'], sk: ['a', 'to', 'on', 'by'], pl: ['a', 'to', 'on', 'by', 'we'], hr: ['a', 'to', 'on'], bs: ['a', 'to', 'on'],
  sr: ['a', 'to', 'on'], sl: ['a', 'to', 'on'], hu: ['a', 'is'], tr: ['on', 'an', 'at'],
};

// Kept in every language: "4 in 1", "plug and play", "all in one" are compounds, like "4-in-1".
const KEPT_COMPOUNDS = /\d+\s+in\s+\d+|\b(?:plug\s+and\s+play|all\s+in\s+one)\b/giu;

const partialUntranslated: SegmentCheck = (segment, context) => {
  // Same language, same script (en-US → en-GB): words of the source are words of the translation.
  if (sameWriting(context.sourceLanguage, context.targetLanguage)) return [];
  if (normalizeForIdentity(segment.source, true).toLowerCase() === normalizeForIdentity(segment.target, true).toLowerCase()) return [];
  // Hashtags, @mentions and markup written as text (<span style="font-size: …">) are kept, not translated.
  const prepare = (text: EngineText) =>
    maskTagsAndUrls(text)
      .replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length))
      .replace(/[#@][\p{L}\p{N}_.]+|<\/?[a-z][^<>]*>?/giu, (m) => MASK.repeat(m.length));
  const target = prepare(segment.target);
  const source = prepare(segment.source);
  const hits: TextRange[] = [];

  if (!isLatinScript(context.targetLanguage)) {
    // Latin words of any Latin-script source (für, déjà), lowercase as common words are.
    const sourceWords = new Set([...source.toLowerCase().matchAll(/\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]{2,}/gu)].map((m) => m[0]));
    for (const match of target.matchAll(/(?<![\p{L}\p{N}])\p{Ll}(?<=\p{Script=Latin})[\p{Script=Latin}\p{M}'’-]{2,}(?![\p{L}\p{N}])/gu)) {
      if (!sourceWords.has(match[0].toLowerCase())) continue;
      // A dummy value (xxx) or the small word of a name ("Dia das Criancas", "Bank of America") stays as it is.
      if (/^(.)\1+$/i.test(match[0])) continue;
      if (/\p{Lu}[\p{L}'’-]*\s+$/u.test(target.slice(0, match.index)) && /^\s+\p{Lu}/u.test(target.slice(match.index + match[0].length))) continue;
      const last = hits[hits.length - 1];
      // Words of one Latin phrase ("add to cart") are one finding.
      if (last && /^[\s\p{Script=Latin}'’-]*$/u.test(target.slice(last.end, match.index))) last.end = match.index + match[0].length;
      else hits.push({ start: match.index, end: match.index + match[0].length });
    }
  } else {
    // A hyphenated compound ("back-to-school", "4-in-1", "clip-on") is one word: loanwords many languages keep.
    const compounds = (text: string) => text.replace(KEPT_COMPOUNDS, (m) => m.replace(/\s/g, '-'));
    const words = (text: string) =>
      [...compounds(text).matchAll(/[\p{L}\p{N}'’]+(?:[-‐][\p{L}\p{N}'’]+)*/gu)].map((m) => ({ word: m[0], lower: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }));
    const sourceWords = words(source).map((w) => w.lower);
    const trigrams = new Set(sourceWords.slice(0, -2).map((_, i) => sourceWords.slice(i, i + 3).join(' ')));
    const targetWords = words(target);
    const sourceLanguage = languageOf(context.sourceLanguage);
    const stopwords = STOPWORDS[sourceLanguage];
    // A source language without a function word list: copied runs say nothing (names, terms, a related language).
    if (!stopwords) return [];
    const homographs = new Set([...(sourceLanguage === 'en' ? (STOPWORD_HOMOGRAPHS[languageOf(context.targetLanguage)] ?? []) : []), ...(STOPWORDS[languageOf(context.targetLanguage)] ?? [])]);
    // A small word of the source language, in lowercase, that is not the unit of a number ("59 in") or a word of the target language.
    const sourceStopword = (w: (typeof targetWords)[number]) =>
      stopwords.has(w.lower) && w.word === w.lower && !homographs.has(w.lower) && !(w.lower === 'in' && /\d\s*$/.test(target.slice(0, w.start)));
    let run: typeof targetWords = [];
    const flush = () => {
      if (run.length >= 3 && run.some(sourceStopword)) hits.push({ start: run[0].start, end: run[run.length - 1].end });
      run = [];
    };
    for (let i = 0; i < targetWords.length; i++) {
      const gram = targetWords.slice(i, i + 3).map((w) => w.lower).join(' ');
      if (i + 3 <= targetWords.length && trigrams.has(gram)) {
        for (const w of targetWords.slice(i, i + 3)) if (!run.includes(w)) run.push(w);
      } else if (run.length > 0 && !run.includes(targetWords[i])) {
        flush();
      }
    }
    flush();
  }
  return hits.map((h) => ({
    checkId: 'untranslated.partial',
    message: 'Untranslated words',
    detail: `${quote(target.slice(h.start, h.end))} is still in ${context.sourceLanguage}.`,
    expected: 'Translate all text except names, brands and terms that must stay in the source language.',
    targetHighlights: [h],
  }));
};

/** Per-segment checks by check id. Checks not listed here run at file or project level. */
export const SEGMENT_CHECKS: Record<string, SegmentCheck> = {
  'spacing.doubleSpaces': doubleSpaces,
  'spacing.leadingTrailing': leadingTrailing,
  'spacing.missingSpaces': missingSpaces,
  'spacing.beforePunctuation': beforePunctuation,
  'spacing.nonBreaking': nonBreakingSpaces,
  'numbers.missing': numbersMissing,
  'numbers.changed': numbersChanged,
  'numbers.formatting': numberFormatting,
  'punctuation.missing': punctuationMissing,
  'punctuation.extra': punctuationExtra,
  'punctuation.mismatch': punctuationMismatch,
  'punctuation.brackets': brackets,
  'tags.missing': tagsMissing,
  'tags.extra': tagsExtra,
  'tags.order': tagsOrder,
  'tags.attributes': tagsAttributes,
  'placeholders.missing': placeholdersMissing,
  'placeholders.modified': placeholdersModified,
  'specialCharacters.missing': specialMissing,
  'specialCharacters.unexpected': specialUnexpected,
  'specialCharacters.symbols': specialSymbols,
  'capitalization.initial': initialCaps,
  'capitalization.uppercase': uppercaseWords,
  'repeatedWords.repeated': repeatedWords,
  'length.deviation': lengthDeviation,
  'untranslated.empty': emptyTranslation,
  'untranslated.identical': identical,
  'untranslated.partial': partialUntranslated,
};
