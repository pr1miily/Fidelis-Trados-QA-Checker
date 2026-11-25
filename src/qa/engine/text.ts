import { NO_WORD_SPACES, endMarksOf, numberSeparators, ruleLanguage, scriptOf } from '../markets';
import type { TextRange } from '../../models';
import type { EngineTag, EngineText, QaSegment } from './types';

/** Private-use character that replaces tags when text is analysed (keeps offsets stable). */
export const MASK = '';

/** Variables: {0}, {{name}}, #{0}, ${name}, %s, %d, %1$s, %(name)s. */
export const PLACEHOLDER_TEXT = /\$?#?\{\{[^{}]+\}\}|\$?#?\{[^{}\s][^{}]*\}|%\d+\$[sdif@]|%\([A-Za-z_]\w*\)[sd]|%[sdif@](?![A-Za-z])/g;

const URL_OR_EMAIL = /\b(?:https?|ftp|file):\/\/[^\s<>"]+|\bwww\.[^\s<>"]+|[\w.+-]+@[\w-]+\.[\w.-]+/gi;

export function isPlaceholderText(text: string): boolean {
  PLACEHOLDER_TEXT.lastIndex = 0;
  const match = PLACEHOLDER_TEXT.exec(text);
  return Boolean(match && match.index === 0 && match[0].length === text.length);
}

/**
 * A placeholder tag that stands for whitespace only, e.g. a space the file type's embedded content rules
 * turned into a tag (sdlxliff: <ph> " " with OriginalEmbeddedContent " ").
 */
export function isWhitespaceTag(tag: EngineTag): boolean {
  return tag.kind === 'standalone' && tag.text.length > 0 && /^\s+$/u.test(tag.text);
}

/** A whitespace tag that is a space (ordinary, no-break, ideographic...): spacing, not structure. Line breaks and tabs are structure. */
export function isSpaceTag(tag: EngineTag): boolean {
  return isWhitespaceTag(tag) && !/[\n\r\t\v\f\u2028\u2029]/.test(tag.text);
}

// Dozens of checks read each segment's text, and a segment's text does not change while it is checked: worked out
// once per text. Copies are handed out where callers change the result (compareNumbers takes from its lists).
const masked = new WeakMap<EngineText, string>();
const maskedUrls = new WeakMap<EngineText, string>();
const numbersOf = new WeakMap<EngineText, NumberToken[]>();
const gluedRunsOf = new WeakMap<EngineText, string[]>();

/**
 * Text with tag ranges replaced by MASK characters (same length, same offsets). Space tags keep their
 * whitespace: they come out as spaces in the target file, so spacing checks must see them.
 */
export function maskTags(segment: EngineText): string {
  if (segment.tags.length === 0) return segment.text;
  const known = masked.get(segment);
  if (known !== undefined) return known;
  let out = '';
  let cursor = 0;
  for (const tag of [...segment.tags].sort((a, b) => a.start - b.start)) {
    if (tag.start < cursor) continue;
    out += segment.text.slice(cursor, tag.start) + (isSpaceTag(tag) ? tag.text : MASK.repeat(tag.end - tag.start));
    cursor = tag.end;
  }
  out += segment.text.slice(cursor);
  masked.set(segment, out);
  return out;
}

/**
 * Masks URLs and e-mail addresses too (for number and symbol checks), and character references written as text
 * (&#x1f5a4;): one character, not a number sign and digits.
 */
export function maskTagsAndUrls(segment: EngineText): string {
  const known = maskedUrls.get(segment);
  if (known !== undefined) return known;
  const out = maskTags(segment)
    .replace(URL_OR_EMAIL, (m) => MASK.repeat(m.length))
    .replace(/&#(?:x[0-9a-f]+|\d+);/gi, (m) => MASK.repeat(m.length));
  maskedUrls.set(segment, out);
  return out;
}

/** Text without tags (for lengths and comparisons). */
export function plainText(segment: EngineText): string {
  return maskTags(segment).split(MASK).join('');
}

const KEYWORD_RUN = 3;
/**
 * Marks runs of at least three consecutive short segments of one paragraph (one or two words, no sentence
 * punctuation), as a hashtag list becomes when Trados segments it at every # ("shopnow", "shoppinghaul", "Tech").
 */
export function markKeywordLists(segments: QaSegment[]): void {
  const keyword = (s: QaSegment) => {
    const text = plainText(s.source).trim();
    return text.length > 0 && text.length <= 40 && hasLetters(text) && text.split(/\s+/).length <= 2 && !/[.!?:;,。！？：；，、]/u.test(text);
  };
  let run: QaSegment[] = [];
  const close = () => {
    if (run.length >= KEYWORD_RUN) for (const s of run) s.inKeywordList = true;
    run = [];
  };
  segments.forEach((s, i) => {
    if (i > 0 && s.paragraphUnitId !== segments[i - 1].paragraphUnitId) close();
    if (keyword(s)) run.push(s);
    else close();
  });
  close();
}

export function hasLetters(text: string): boolean {
  return /\p{L}/u.test(text);
}

export function isEmptyTarget(segment: EngineText): boolean {
  return segment.tags.length === 0 && segment.text.trim() === '';
}

// ------------------------------------------------------------------ digits

const DIGIT_ZEROS = [0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090, 0x17e0, 0x1810, 0xff10];

/** Converts digits of other scripts (Khmer ០-៩, Thai, Arabic-Indic, full-width...) to ASCII. Keeps length. */
export function normalizeDigits(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9);
    out += zero !== undefined && ch.length === 1 ? String(code - zero) : ch;
  }
  return out;
}

export interface NumberToken {
  /** As written (after digit normalization). */
  text: string;
  /** Digits only, so 1,299.99 and 1 299,99 compare equal. */
  key: string;
  start: number;
  end: number;
}

// A number may directly follow a tag (e.g. a protected space after "Last updated:"). It does not start inside a
// decimal glued to letters ("PD3.1" is not the number 1).
const NUMBER = /(?<![\p{L}\p{N}_]|\d[.,])[-+−]?\d+(?:(?:[.,]|[    '’](?=\d{3}(?!\d)))\d{3})*(?:[.,]\d+)?(?![\p{N}])/gu;

/** The key a number is matched by: its digits, marked when it has a separator ("3.1" is not "31"). */
export const runKey = (text: string) => `${/[.,]/.test(text) ? 'd:' : ''}${text.replace(/\D/g, '').replace(/^0+(?=\d)/, '')}`;

/** Digit runs glued to letters that are not number tokens themselves ("Iphone17promax", "PD3.1"), as runKey keys. */
export function gluedDigitRuns(segment: EngineText): string[] {
  const known = gluedRunsOf.get(segment);
  if (known) return [...known];
  const text = normalizeDigits(maskTagsAndUrls(segment)).replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length));
  const tokens = extractNumbers(segment);
  const runs: string[] = [];
  for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const end = match.index + match[0].length;
    const before = text[match.index - 1] ?? '';
    const after = text[end] ?? '';
    // "2D" is already the number 2: counting it again would hide a missing one.
    if (tokens.some((t) => t.start >= match.index && t.start < end)) continue;
    if (/\p{L}/u.test(before) || /\p{L}/u.test(after)) runs.push(runKey(match[0]));
  }
  gluedRunsOf.set(segment, runs);
  return [...runs];
}

/** Numbers in a segment, ignoring tags, placeholders, URLs and e-mail addresses. */
export function extractNumbers(segment: EngineText): NumberToken[] {
  const known = numbersOf.get(segment);
  if (known) return [...known];
  const text = normalizeDigits(maskTagsAndUrls(segment)).replace(PLACEHOLDER_TEXT, (m) => MASK.repeat(m.length));
  const tokens: NumberToken[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const value = match[0].replace(/^[-+−]/, '');
    tokens.push({ text: value, key: value.replace(/\D/g, '').replace(/^0+(?=\d)/, ''), start: match.index + (match[0].length - value.length), end: match.index + match[0].length });
  }
  numbersOf.set(segment, tokens);
  return [...tokens];
}

// ------------------------------------------------------------- languages

/** The language whose rules apply (markets.ts ruleLanguage: a Trados private-use code is its real language). */
export function languageOf(code: string): string {
  return ruleLanguage(code);
}

/** Same language in the same script (en-US and en-GB, pt-PT and pt-BR; not zh-Hans and zh-Hant): text may stay as it is. */
export function sameWriting(sourceLanguage: string, targetLanguage: string): boolean {
  return languageOf(sourceLanguage) === languageOf(targetLanguage) && scriptOf(sourceLanguage) === scriptOf(targetLanguage);
}

export function usesSpacesBetweenWords(languageCode: string): boolean {
  return !NO_WORD_SPACES.has(languageOf(languageCode));
}

/** Written in Latin script by default (CLDR: es-US, uz-UZ, cnr-ME yes; sr-RS, kk-KZ no). */
export function isLatinScript(languageCode: string): boolean {
  return scriptOf(languageCode) === 'Latn';
}

/** Writes 1 299,99 rather than 1,299.99 (CLDR, per market: es-ES yes, es-US and es-MX no). */
export function usesDecimalComma(languageCode: string): boolean {
  return numberSeparators(languageCode).decimal === ',';
}

/**
 * Typical target/source length ratio in visible characters (grapheme clusters).
 * km and fil were measured on the projects in "Reference Files" (median 0.62 and 1.35).
 */
const LENGTH_RATIO: Record<string, number> = { ja: 0.45, zh: 0.32, ko: 0.55, fr: 1.15, de: 1.2, es: 1.15, it: 1.12, pt: 1.15, nl: 1.15, fil: 1.3, tl: 1.3, el: 1.1, ru: 1.1, vi: 1.1, km: 0.62, th: 0.85 };

const segmenters = new Map<string, Intl.Segmenter | null>();

/** Visible length: grapheme clusters, so scripts with combining marks (Khmer, Thai...) are measured fairly. */
export function visibleLength(text: string, languageCode: string): number {
  let segmenter = segmenters.get(languageCode);
  if (segmenter === undefined) {
    try {
      segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(languageCode, { granularity: 'grapheme' }) : null;
    } catch {
      segmenter = null;
    }
    segmenters.set(languageCode, segmenter);
  }
  return segmenter ? Array.from(segmenter.segment(text)).length : [...text].length;
}

export function expectedLengthRatio(sourceLanguage: string, targetLanguage: string): number {
  const source = LENGTH_RATIO[languageOf(sourceLanguage)] ?? 1;
  const target = LENGTH_RATIO[languageOf(targetLanguage)] ?? 1;
  return languageOf(sourceLanguage) === 'en' ? target : target / source;
}

// ------------------------------------------------------------ punctuation

export type EndClass = 'period' | 'question' | 'exclamation' | 'colon' | 'semicolon' | 'ellipsis' | 'comma';

// The sentence marks of each writing system, by type: Devanagari । ॥, Myanmar ။, Urdu ۔, Ethiopic ። ፧ ፥ ፤ ፣,
// Armenian ։, Khmer ។ ៕ ៖, Tibetan །, Arabic ؟ ؛ ،, full-width CJK forms.
const END_CHARS: [EndClass, string][] = [
  ['ellipsis', '…'],
  ['period', '.。।॥။۔።։។៕།'],
  ['question', '?？؟፧'],
  ['exclamation', '!！'],
  ['colon', ':：៖፥'],
  ['semicolon', ';；؛፤'],
  ['comma', ',，、،၊፣'],
];

const TRAILING_CLOSERS = /[\s"'”’»)\]}）】」』》›]+$/u;

export interface EndPunctuation {
  cls: EndClass | null;
  /** The punctuation as written (e.g. "." or "..."). */
  mark: string;
  /** Where the mark starts in the text. */
  index: number;
  /** Where the text content ends (before closing quotes, tags and spaces). */
  contentEnd: number;
  /** The period belongs to an abbreviation ("Sale: Min.", "fietsen, enz."): it is not the end of a sentence. */
  abbreviation?: boolean;
}

const ABBREVIATION_END = /(?<![\p{L}])(?:min|max|approx|incl|excl|etc|enz|usw|bzw|ecc|ca|nr|vs|pcs|qty|pkg|ltd|inc|corp|dept|ext|tel|fig|vol|evtl|ggf|mín|máx|aprox|cf|resp|cca|tzn|itd|itp|e\.g|i\.e|z\.\s?b|d\.\s?h|u\.\s?a|p\.\s?ej)\.$/iu;

export function endPunctuation(masked: string, languageCode: string): EndPunctuation {
  const closers = TRAILING_CLOSERS.exec(masked);
  const contentEnd = closers ? closers.index : masked.length;
  const body = masked.slice(0, contentEnd);
  if (body.endsWith('...')) return { cls: 'ellipsis', mark: '...', index: contentEnd - 3, contentEnd };
  const last = body.slice(-1);
  if (!last) return { cls: null, mark: '', index: contentEnd, contentEnd };
  // In Greek ";" is the question mark.
  if (last === ';' && languageOf(languageCode) === 'el') return { cls: 'question', mark: last, index: contentEnd - 1, contentEnd };
  for (const [cls, chars] of END_CHARS) {
    if (chars.includes(last)) return { cls, mark: last, index: contentEnd - 1, contentEnd, abbreviation: last === '.' && ABBREVIATION_END.test(body) };
  }
  return { cls: null, mark: '', index: contentEnd, contentEnd };
}

/** The usual end mark of a sentence type in a target language (markets.ts endMarksOf: its own, else its script's). */
export function localEndMark(cls: EndClass, languageCode: string, sourceMark: string): string {
  const local = cls === 'ellipsis' || cls === 'comma' ? undefined : endMarksOf(languageCode)[cls];
  // A source mark of another writing system (。 in a Japanese source) is not suggested for an English target.
  return local ?? (cls === 'period' ? '.' : cls === 'question' ? '?' : cls === 'exclamation' ? '!' : cls === 'colon' ? ':' : cls === 'semicolon' ? ';' : sourceMark);
}

// ----------------------------------------------------------------- misc

/** Approximate Trados word count: runs of letters/digits; each Chinese/Japanese character counts as a word. */
export function countWords(text: string): number {
  return [...text.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}][\p{L}\p{M}\p{N}'’._-]*/gu)].length;
}

export function rangesOf(text: string, pattern: RegExp): TextRange[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  return [...text.matchAll(regex)].filter((m) => m[0].length > 0).map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

export function tagRange(tag: EngineTag): TextRange {
  return { start: tag.start, end: tag.end };
}

/** The code points of a text: "+" -> "U+002B", "＋" -> "U+FF0B", "⚠️" -> "U+26A0 U+FE0F". */
export function codePointsOf(text: string): string {
  return [...text].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');
}

/** "{0}" -> "{0}", " " -> "␣ (protected space)", "&#x26a0;" -> "&#x26a0; (⚠ U+26A0)". */
export function describeTag(text: string): string {
  if (text.trim() === '') return `“${text.replace(/ /g, '␣').replace(/\n/g, '↵').replace(/\t/g, '⇥')}” (whitespace tag)`;
  const entity = /^&#(x[0-9a-f]+|\d+);$/i.exec(text);
  if (entity) {
    const code = entity[1][0].toLowerCase() === 'x' ? parseInt(entity[1].slice(1), 16) : Number(entity[1]);
    if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
      const char = String.fromCodePoint(code);
      const visible = /[\p{Cf}\p{Mn}\p{Cc}]|[︀-️]/u.test(char) ? '' : `${char} `;
      return `“${text}” (${visible}U+${code.toString(16).toUpperCase().padStart(4, '0')})`;
    }
  }
  return `“${text}”`;
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function quote(text: string, max = 40): string {
  const trimmed = text.length > max ? `${text.slice(0, max - 1)}…` : text;
  return `“${trimmed}”`;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
