import type {
  CheckOptionValue,
  CustomCheckRule,
  ProjectFile,
  QaConfiguration,
  QaIssue,
  RelatedSegment,
  SegmentConfirmationLevel,
  Severity,
  TextRange,
  TradosProject,
} from '../../../models';
import { hashString } from '../../../lib/ids';
import { languageName } from '../../../lib/languages';
import { protectedRanges, isProtected, TAG_PATTERN, PLACEHOLDER_PATTERN } from '../../../lib/segmentText';
import { activeChecks, type ActiveCheck } from '../../../qa/configuration';
import { SEGMENT_CHECKS } from '../../../qa/engine/segmentChecks';
import type { QaSegment } from '../../../qa/engine/types';
import { createRng, type Rng } from '../rng';
import { poolFor, type LanguagePool, type PoolEntry } from './segmentPools';

/**
 * MOCK ONLY. Produces realistic findings by injecting known errors into correct
 * segment pairs. A real engine replaces this with actual checks on .sdlxliff
 * content. Output is deterministic for a given seed.
 */

export interface GenerationInput {
  runId: string;
  project: TradosProject;
  configuration: QaConfiguration;
  aiEnabled: boolean;
  seed: number;
  /** 1 = baseline issue density; earlier runs use higher values. */
  intensity: number;
}

interface Mutation {
  source?: string;
  target: string;
  sourceHighlights?: TextRange[];
  targetHighlights?: TextRange[];
  message: string;
  detail: string;
  expected: string;
  /** undefined = use the original target; null = no suggestion. */
  suggestion?: string | null;
  segmentStatus?: SegmentConfirmationLevel;
  related?: RelatedSegment[];
  /** Termbase findings: the demo termbase entry (as the demo term lookups return it). */
  reference?: QaIssue['reference'];
  confidence?: number;
  severity?: Severity;
}

interface MutationContext {
  rng: Rng;
  lang: string;
  pool: LanguagePool;
  options: Record<string, CheckOptionValue>;
  project: TradosProject;
  file: ProjectFile;
}

type Mutator = (entry: PoolEntry, ctx: MutationContext) => Mutation | null;

const NB = '\u00A0';
const SPACE_CHARS = /[ \u00A0\u202F]/;

/** Expected findings per 1,000 segments at intensity 1. */
const BASE_RATES: Record<string, number> = {
  'spacing.doubleSpaces': 16,
  'spacing.leadingTrailing': 9,
  'spacing.missingSpaces': 6,
  'spacing.beforePunctuation': 18,
  'numbers.missing': 4,
  'numbers.changed': 3,
  'numbers.formatting': 7,
  'punctuation.missing': 11,
  'punctuation.extra': 5,
  'punctuation.mismatch': 6,
  'tags.missing': 4,
  'tags.extra': 0.9,
  'tags.order': 0.8,
  'tags.attributes': 0.6,
  'specialCharacters.missing': 1.2,
  'specialCharacters.unexpected': 0.7,
  'specialCharacters.symbols': 2.5,
  'placeholders.missing': 2.5,
  'placeholders.modified': 1.1,
  'capitalization.initial': 8,
  'capitalization.uppercase': 1.2,
  'repeatedWords.repeated': 3,
  'length.deviation': 9,
  'length.maxCharacters': 6,
  'untranslated.identical': 4,
  'untranslated.empty': 1.5,
  'untranslated.partial': 4,
  'terminology.termbase': 8,
  'terminology.inconsistentTarget': 5,
  'terminology.inconsistentSource': 2,
  'ai.mistranslation': 2.5,
  'ai.omissionsAdditions': 2.5,
  'ai.terminology': 1.5,
  'ai.suspicious': 2,
  'ai.contextual': 1.5,
};

// ---------------------------------------------------------------------------
// String helpers

interface NumberMatch {
  value: string;
  digits: string;
  start: number;
  end: number;
}

const NUMBER_PATTERN = /\d+(?:[.,\u00A0\u202F]\d+)*/g;

function findNumbers(text: string): NumberMatch[] {
  const masked = maskProtected(text);
  const result: NumberMatch[] = [];
  for (const match of masked.matchAll(NUMBER_PATTERN)) {
    const value = text.slice(match.index, match.index + match[0].length);
    result.push({ value, digits: value.replace(/\D/g, ''), start: match.index, end: match.index + value.length });
  }
  return result;
}

/** Replaces tags and placeholders with spaces (same length) so text rules ignore them. */
function maskProtected(text: string): string {
  return text.replace(TAG_PATTERN, (m) => ' '.repeat(m.length)).replace(PLACEHOLDER_PATTERN, (m) => ' '.repeat(m.length));
}

function findTags(text: string): { text: string; start: number; end: number }[] {
  return [...text.matchAll(TAG_PATTERN)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
}

function findPlaceholders(text: string): { text: string; start: number; end: number }[] {
  const masked = text.replace(TAG_PATTERN, (m) => ' '.repeat(m.length));
  return [...masked.matchAll(PLACEHOLDER_PATTERN)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
}

function rangeOf(text: string, needle: string, from = 0): TextRange | undefined {
  if (!needle) return undefined;
  const index = text.indexOf(needle, from);
  return index < 0 ? undefined : { start: index, end: index + needle.length };
}

function rangeOfInsensitive(text: string, needle: string): TextRange | undefined {
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  return index < 0 ? undefined : { start: index, end: index + needle.length };
}

function replaceAt(text: string, start: number, end: number, insert: string): string {
  return text.slice(0, start) + insert + text.slice(end);
}

const END_PUNCT = /[.!?:。！？：]$/;

/** Index of the last visible character (skipping trailing tags). */
function lastTextIndex(text: string): number {
  let end = text.length;
  for (;;) {
    const trailing = /<\/?[a-zA-Z][^<>]*?\/?>$/.exec(text.slice(0, end));
    if (!trailing) break;
    end = trailing.index;
  }
  return end - 1;
}

function endPunctuation(text: string): { char: string; index: number } | null {
  const index = lastTextIndex(text);
  if (index < 0) return null;
  const char = text[index];
  return END_PUNCT.test(char) ? { char, index } : null;
}

function wordsOf(text: string): { word: string; start: number; end: number }[] {
  const masked = maskProtected(text);
  return [...masked.matchAll(/[\p{L}][\p{L}\p{M}’'-]*/gu)].map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
}

function quote(text: string): string {
  return `“${text}”`;
}

function isCjk(lang: string): boolean {
  return lang.startsWith('ja') || lang.startsWith('zh') || lang.startsWith('ko');
}

const UNICODE_NAMES: Record<string, string> = {
  '®': 'registered sign',
  '™': 'trade mark sign',
  '©': 'copyright sign',
  '°': 'degree sign',
  '–': 'en dash',
  '×': 'multiplication sign',
  '%': 'percent sign',
};

// ---------------------------------------------------------------------------
// Mutators: one per check. Each returns null when the entry does not fit.

const MUTATORS: Record<string, Mutator> = {
  'spacing.doubleSpaces': (e, { rng }) => {
    const prot = protectedRanges(e.t);
    const spaces = [...e.t.matchAll(/ /g)].map((m) => m.index).filter((i) => !isProtected(i, prot));
    if (spaces.length === 0) return null;
    const i = rng.pick(spaces);
    const before = wordsOf(e.t.slice(0, i)).pop()?.word ?? '';
    return {
      target: replaceAt(e.t, i, i + 1, '  '),
      targetHighlights: [{ start: i, end: i + 2 }],
      message: 'Double space detected',
      detail: before ? `Two consecutive spaces after ${quote(before)}.` : 'Two consecutive spaces in the translation.',
      expected: 'Words are separated by a single space, as in the source.',
    };
  },

  'spacing.leadingTrailing': (e, { rng }) => {
    const trailing = rng.chance(0.65);
    return {
      target: trailing ? `${e.t} ` : ` ${e.t}`,
      targetHighlights: [trailing ? { start: e.t.length, end: e.t.length + 1 } : { start: 0, end: 1 }],
      message: trailing ? 'Trailing space' : 'Leading space',
      detail: trailing
        ? 'The translation ends with a space that the source does not have.'
        : 'The translation starts with a space that the source does not have.',
      expected: 'Leading and trailing whitespace should match the source.',
    };
  },

  'spacing.missingSpaces': (e, { rng, lang }) => {
    if (isCjk(lang)) return null;
    const masked = maskProtected(e.t);
    const afterPunct = [...masked.matchAll(/[,.;] (?=\p{L})/gu)].map((m) => ({ index: m.index + 1, kind: 'punct' as const }));
    const unit = [...masked.matchAll(/\d[ \u00A0](?=\p{L})/gu)].map((m) => ({ index: m.index + 1, kind: 'unit' as const }));
    const candidates = [...afterPunct, ...unit];
    if (candidates.length === 0) return null;
    const { index, kind } = rng.pick(candidates);
    const target = replaceAt(e.t, index, index + 1, '');
    return {
      target,
      targetHighlights: [{ start: index - 1, end: index + 1 }],
      message: kind === 'punct' ? 'Missing space after punctuation' : 'Missing space between number and unit',
      detail:
        kind === 'punct'
          ? `No space after ${quote(e.t[index - 1])} in ${quote(target.slice(Math.max(0, index - 12), index + 12).trim())}.`
          : `${quote(target.slice(Math.max(0, index - 4), index + 8).trim())} has no space between the number and the word that follows.`,
      expected: kind === 'punct' ? 'Insert a space after the punctuation mark.' : `${languageName(lang)} separates numbers from units with a (non-breaking) space.`,
    };
  },

  'spacing.beforePunctuation': (e, { rng, lang, options }) => {
    if (lang === 'fr-FR' && options.frenchTypography !== false) {
      const spots = [...e.t.matchAll(/\u00A0(?=[:;!?%])/g)].map((m) => m.index);
      if (spots.length === 0) return null;
      const j = rng.pick(spots);
      const punct = e.t[j + 1];
      if (rng.chance(0.6)) {
        const target = replaceAt(e.t, j, j + 1, '');
        return {
          target,
          targetHighlights: [{ start: j - 1, end: j + 1 }],
          message: `Missing non-breaking space before ${quote(punct)}`,
          detail: `French typography requires a non-breaking space before ${quote(punct)}.`,
          expected: 'Insert a no-break space (U+00A0) or narrow no-break space (U+202F) before : ; ! ? and %.',
        };
      }
      return {
        target: replaceAt(e.t, j, j + 1, ' '),
        targetHighlights: [{ start: j, end: j + 1 }],
        message: `Breaking space before ${quote(punct)}`,
        detail: `A regular space before ${quote(punct)} lets the line break between the word and the punctuation mark.`,
        expected: 'Use a no-break space (U+00A0) or narrow no-break space (U+202F) instead of a regular space.',
      };
    }
    const masked = maskProtected(e.t);
    const spots = [...masked.matchAll(/[\p{L}\d](?=[?!:？！：])/gu)].map((m) => m.index + 1);
    if (spots.length === 0) return null;
    const j = rng.pick(spots);
    return {
      target: replaceAt(e.t, j, j, ' '),
      targetHighlights: [{ start: j, end: j + 1 }],
      message: `Space before ${quote(e.t[j])}`,
      detail: `${languageName(lang)} does not use a space before ${quote(e.t[j])}.`,
      expected: 'Remove the space before the punctuation mark.',
    };
  },

  'numbers.missing': (e, { rng }) => {
    const numbers = findNumbers(e.t);
    if (numbers.length === 0) return null;
    const n = rng.pick(numbers);
    let { start, end } = n;
    if (SPACE_CHARS.test(e.t[end] ?? '')) end++;
    else if (SPACE_CHARS.test(e.t[start - 1] ?? '')) start--;
    const source = findNumbers(e.s).find((x) => x.digits === n.digits);
    const shown = source?.value ?? n.value;
    return {
      target: replaceAt(e.t, start, end, ''),
      sourceHighlights: source ? [{ start: source.start, end: source.end }] : [],
      message: `Missing number ${quote(shown)}`,
      detail: `The source contains ${quote(shown)} but it does not appear in the translation.`,
      expected: 'Every number in the source must appear in the translation (localized formatting is allowed).',
    };
  },

  'numbers.changed': (e, { rng }) => {
    const numbers = findNumbers(e.t);
    if (numbers.length === 0) return null;
    const n = rng.pick(numbers);
    const changed = mutateNumber(n.value);
    const source = findNumbers(e.s).find((x) => x.digits === n.digits);
    return {
      target: replaceAt(e.t, n.start, n.end, changed),
      sourceHighlights: source ? [{ start: source.start, end: source.end }] : [],
      targetHighlights: [{ start: n.start, end: n.start + changed.length }],
      message: 'Number mismatch',
      detail: `Source has ${quote(source?.value ?? n.value)}, translation has ${quote(changed)}.`,
      expected: `The translation should contain ${quote(n.value)}.`,
    };
  },

  'numbers.formatting': (e, { rng, lang }) => {
    const numbers = findNumbers(e.t).filter((n) => /[.,\u00A0\u202F]/.test(n.value));
    if (numbers.length === 0) return null;
    const n = rng.pick(numbers);
    const european = lang === 'fr-FR' || lang === 'de-DE';
    const wrong = european ? toEnglishFormat(n.value) : toEuropeanFormat(n.value);
    if (wrong === n.value) return null;
    const source = findNumbers(e.s).find((x) => x.digits === n.digits);
    return {
      target: replaceAt(e.t, n.start, n.end, wrong),
      sourceHighlights: source ? [{ start: source.start, end: source.end }] : [],
      targetHighlights: [{ start: n.start, end: n.start + wrong.length }],
      message: european ? 'Number format not localized' : 'Unexpected number format',
      detail: `${quote(wrong)} does not use ${lang} separators; expected ${quote(n.value)}.`,
      expected: `Use ${languageName(lang)} number formatting: ${quote(n.value)}.`,
    };
  },

  'punctuation.missing': (e) => {
    const s = endPunctuation(e.s);
    const t = endPunctuation(e.t);
    if (!s || !t) return null;
    const target = replaceAt(e.t, t.index, t.index + 1, '');
    const last = Math.max(0, t.index - 1);
    return {
      target,
      sourceHighlights: [{ start: s.index, end: s.index + 1 }],
      targetHighlights: [{ start: last, end: last + 1 }],
      message: `Missing end punctuation ${quote(s.char)}`,
      detail: `The source ends with ${quote(s.char)} but the translation has no end punctuation.`,
      expected: `End the translation with ${quote(t.char)}.`,
    };
  },

  'punctuation.extra': (e, { lang }) => {
    const s = endPunctuation(e.s);
    const t = endPunctuation(e.t);
    if (s && t) {
      return {
        target: replaceAt(e.t, t.index, t.index + 1, t.char + t.char),
        targetHighlights: [{ start: t.index, end: t.index + 2 }],
        message: `Repeated punctuation ${quote(t.char + t.char)}`,
        detail: 'The translation repeats the end punctuation mark.',
        expected: 'Use a single punctuation mark, as in the source.',
      };
    }
    if (s || t) return null;
    const mark = isCjk(lang) ? '。' : '.';
    const at = lastTextIndex(e.t) + 1;
    return {
      target: replaceAt(e.t, at, at, mark),
      targetHighlights: [{ start: at, end: at + 1 }],
      message: 'Extra end punctuation',
      detail: `The translation ends with ${quote(mark)} but the source has no end punctuation.`,
      expected: 'Do not add end punctuation to labels, buttons or headings that have none in the source.',
    };
  },

  'punctuation.mismatch': (e, { lang }) => {
    const s = endPunctuation(e.s);
    const t = endPunctuation(e.t);
    if (!s || !t) return null;
    const cjk = isCjk(lang);
    const replacement =
      t.char === '?' || t.char === '？' || t.char === '!' || t.char === '！' || t.char === ':' || t.char === '：'
        ? cjk ? '。' : '.'
        : cjk ? '！' : '!';
    return {
      target: replaceAt(e.t, t.index, t.index + 1, replacement),
      sourceHighlights: [{ start: s.index, end: s.index + 1 }],
      targetHighlights: [{ start: t.index, end: t.index + 1 }],
      message: `End punctuation mismatch (${quote(s.char)} → ${quote(replacement)})`,
      detail: `The source ends with ${quote(s.char)}, the translation ends with ${quote(replacement)}.`,
      expected: `Use ${quote(t.char)} to match the source.`,
    };
  },

  'tags.missing': (e, { rng }) => {
    const tags = findTags(e.t);
    if (tags.length === 0) return null;
    const closing = tags.filter((t) => t.text.startsWith('</'));
    const tag = closing.length > 0 && rng.chance(0.75) ? rng.pick(closing) : rng.pick(tags);
    const target = replaceAt(e.t, tag.start, tag.end, '');
    const isClosing = tag.text.startsWith('</');
    const name = /<\/?([a-zA-Z]+)/.exec(tag.text)?.[1] ?? '';
    const partner = isClosing ? findTags(target).find((t) => new RegExp(`^<${name}[\\s>]`).test(t.text)) : undefined;
    const sourceTag = rangeOf(e.s, tag.text);
    return {
      target,
      sourceHighlights: sourceTag ? [sourceTag] : [],
      targetHighlights: partner ? [{ start: partner.start, end: partner.end }] : [],
      message: isClosing ? 'Missing closing tag' : tag.text.endsWith('/>') ? `Missing tag ${tag.text}` : 'Missing opening tag',
      detail: `${tag.text} is present in the source but missing from the translation${partner ? `; ${partner.text} is left unpaired` : ''}.`,
      expected: 'All tags in the source must be present in the translation so the file can be saved and rendered correctly.',
    };
  },

  'tags.extra': (e, { rng }) => {
    const prot = protectedRanges(e.t);
    const spaces = [...e.t.matchAll(/ /g)].map((m) => m.index).filter((i) => !isProtected(i, prot));
    if (spaces.length === 0) return null;
    const i = rng.pick(spaces);
    const tag = '<br/>';
    return {
      target: replaceAt(e.t, i, i + 1, tag),
      targetHighlights: [{ start: i, end: i + tag.length }],
      message: `Extra tag ${tag}`,
      detail: `The translation contains ${tag}, which is not in the source.`,
      expected: 'Remove tags that are not present in the source segment.',
    };
  },

  'tags.order': (e) => {
    const match = /<([a-zA-Z]+)([^<>]*)>(.*?)<\/\1>/.exec(e.t);
    if (!match) return null;
    const [whole, name, attrs, inner] = match;
    const open = `<${name}${attrs}>`;
    const close = `</${name}>`;
    const swapped = `${close}${inner}${open}`;
    const start = match.index;
    return {
      target: replaceAt(e.t, start, start + whole.length, swapped),
      targetHighlights: [
        { start, end: start + close.length },
        { start: start + close.length + inner.length, end: start + swapped.length },
      ],
      message: 'Tag order differs from source',
      detail: `${close} appears before ${open} in the translation.`,
      expected: 'Keep paired tags in the same order and nesting as the source.',
    };
  },

  'tags.attributes': (e, { pool }) => {
    const match = /href="([^"]+)"/.exec(e.t);
    if (!match) return null;
    const original = match[1];
    const changed = `${pool.linkPrefix}${original}`;
    const valueStart = match.index + 6;
    const sourceRange = rangeOf(e.s, original);
    return {
      target: replaceAt(e.t, valueStart, valueStart + original.length, changed),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: [{ start: valueStart, end: valueStart + changed.length }],
      message: 'Modified tag attribute (href)',
      detail: `href="${original}" was changed to href="${changed}".`,
      expected: 'Tag attributes must be identical to the source; links are localized by the build, not in the translation.',
    };
  },

  'specialCharacters.missing': (e, { rng }) => {
    const chars = ['®', '™', '©', '°', '–', '×'].filter((c) => e.s.includes(c) && e.t.includes(c));
    if (chars.length === 0) return null;
    const c = rng.pick(chars);
    const index = e.t.indexOf(c);
    const sourceRange = rangeOf(e.s, c);
    return {
      target: replaceAt(e.t, index, index + 1, ''),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      message: `Missing character ${quote(c)}`,
      detail: `${quote(c)} (${UNICODE_NAMES[c] ?? 'special character'}) is in the source but not in the translation.`,
      expected: `Keep ${quote(c)} in the translation.`,
    };
  },

  'specialCharacters.unexpected': (e, { rng }) => {
    if (e.t.includes('’')) {
      const index = e.t.indexOf('’');
      return {
        target: replaceAt(e.t, index, index + 1, 'â€™'),
        targetHighlights: [{ start: index, end: index + 3 }],
        message: 'Possible encoding error',
        detail: '“â€™” is a UTF-8 apostrophe that was decoded as Windows-1252.',
        expected: 'Replace it with the intended character “’”.',
      };
    }
    const accented = /[éèàç]/.exec(e.t);
    if (accented) {
      const map: Record<string, string> = { é: 'Ã©', è: 'Ã¨', à: 'Ã ', ç: 'Ã§' };
      const bad = map[accented[0]];
      return {
        target: replaceAt(e.t, accented.index, accented.index + 1, bad),
        targetHighlights: [{ start: accented.index, end: accented.index + bad.length }],
        message: 'Possible encoding error',
        detail: `${quote(bad)} is ${quote(accented[0])} encoded as UTF-8 but decoded as Windows-1252.`,
        expected: `Replace it with ${quote(accented[0])}.`,
      };
    }
    const words = wordsOf(e.t);
    const at = words.length > 0 ? rng.pick(words).end : Math.floor(e.t.length / 2);
    return {
      target: replaceAt(e.t, at, at, '�'),
      targetHighlights: [{ start: at, end: at + 1 }],
      message: 'Unexpected character U+FFFD',
      detail: 'The replacement character (�) usually indicates text lost during a file conversion.',
      expected: 'Remove the character and check the original text.',
    };
  },

  'specialCharacters.symbols': (e) => {
    if (e.s.includes('%') && e.t.includes('%')) {
      const index = e.t.indexOf('%');
      const start = SPACE_CHARS.test(e.t[index - 1] ?? '') ? index - 1 : index;
      const sourceRange = rangeOf(e.s, '%');
      return {
        target: replaceAt(e.t, start, index + 1, ''),
        sourceHighlights: sourceRange ? [sourceRange] : [],
        message: 'Missing symbol “%”',
        detail: 'The source contains a percent sign that is missing from the translation.',
        expected: 'Keep the percent sign next to the number.',
      };
    }
    if (e.s.includes('$') && e.t.includes('$')) {
      const index = e.t.indexOf('$');
      const sourceRange = rangeOf(e.s, '$');
      return {
        target: replaceAt(e.t, index, index + 1, '€'),
        sourceHighlights: sourceRange ? [sourceRange] : [],
        targetHighlights: [{ start: index, end: index + 1 }],
        message: 'Currency symbol changed (“$” → “€”)',
        detail: 'The amount is unchanged but the currency symbol differs from the source.',
        expected: 'Keep the source currency unless prices are converted.',
      };
    }
    return null;
  },

  'placeholders.missing': (e, { rng }) => {
    const items = findPlaceholders(e.t);
    if (items.length === 0) return null;
    const p = rng.pick(items);
    let { start, end } = p;
    if (e.t[end] === ' ' || e.t[end] === NB) end++;
    else if (e.t[start - 1] === ' ' || e.t[start - 1] === NB) start--;
    const sourceRange = rangeOf(e.s, p.text);
    return {
      target: replaceAt(e.t, start, end, ''),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      message: `Missing placeholder ${p.text}`,
      detail: `${p.text} is replaced with a value at runtime; without it the message will be incomplete.`,
      expected: `Include ${p.text} exactly as in the source.`,
    };
  },

  'placeholders.modified': (e, { rng, pool }) => {
    const items = findPlaceholders(e.t);
    if (items.length === 0) return null;
    const p = rng.pick(items);
    const modified = modifyPlaceholder(p.text, pool);
    if (modified === p.text) return null;
    const sourceRange = rangeOf(e.s, p.text);
    return {
      target: replaceAt(e.t, p.start, p.end, modified),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: [{ start: p.start, end: p.start + modified.length }],
      message: `Modified placeholder ${p.text} → ${modified}`,
      detail: 'Placeholders must be copied verbatim; translated or reformatted placeholders break variable substitution.',
      expected: `Use ${p.text}.`,
    };
  },

  'capitalization.initial': (e, { lang }) => {
    if (isCjk(lang)) return null;
    const s = wordsOf(e.s)[0];
    const t = wordsOf(e.t)[0];
    if (!s || !t || t.start > 4) return null;
    const sc = s.word[0];
    const tc = t.word[0];
    if (sc !== sc.toUpperCase() || tc !== tc.toUpperCase() || tc === tc.toLowerCase()) return null;
    const lower = tc.toLowerCase();
    return {
      target: replaceAt(e.t, t.start, t.start + 1, lower),
      sourceHighlights: [{ start: s.start, end: s.start + 1 }],
      targetHighlights: [{ start: t.start, end: t.start + 1 }],
      message: 'Initial capitalization mismatch',
      detail: `The source starts with an uppercase letter (${quote(sc)}), the translation with a lowercase letter (${quote(lower)}).`,
      expected: 'Match the capitalization of the source at the start of the segment.',
    };
  },

  'capitalization.uppercase': (e, { rng }) => {
    const upper = wordsOf(e.s)
      .map((w) => w.word)
      .filter((w) => w.length >= 2 && /^[A-Z]+[0-9]*$/.test(w) && e.t.includes(w));
    if (upper.length === 0) return null;
    const word = rng.pick(upper);
    const index = e.t.indexOf(word);
    const changed = rng.chance(0.5) ? word.toLowerCase() : word[0] + word.slice(1).toLowerCase();
    const sourceRange = rangeOf(e.s, word);
    return {
      target: replaceAt(e.t, index, index + word.length, changed),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: [{ start: index, end: index + changed.length }],
      message: `Uppercase term changed (${quote(word)} → ${quote(changed)})`,
      detail: 'Acronyms and product codes should keep their source capitalization.',
      expected: `Write ${quote(word)}.`,
    };
  },

  'repeatedWords.repeated': (e, { rng, lang }) => {
    if (isCjk(lang)) return null;
    const words = wordsOf(e.t).filter((w) => w.word.length >= 2);
    if (words.length < 2) return null;
    const w = rng.pick(words.slice(0, -1));
    const target = replaceAt(e.t, w.end, w.end, ` ${w.word}`);
    return {
      target,
      targetHighlights: [{ start: w.start, end: w.end + 1 + w.word.length }],
      message: `Repeated word ${quote(w.word)}`,
      detail: `${quote(`${w.word} ${w.word}`)} appears in the translation.`,
      expected: 'Remove the duplicated word.',
    };
  },

  'length.deviation': (e, { rng, pool, options }) => {
    const threshold = Number(options.maxLongerPercent ?? 60);
    let target = e.t;
    for (let i = 0; i < 3; i++) {
      const pad = rng.pick(pool.padding);
      const punct = endPunctuation(target);
      target = punct ? replaceAt(target, punct.index, punct.index, pad) : target + pad;
      if (percentLonger(e.s, target) > threshold) break;
    }
    const pct = Math.round(percentLonger(e.s, target));
    if (pct <= threshold) return null;
    return {
      target,
      message: `Translation ${pct}% longer than source`,
      detail: `Source: ${e.s.length} characters · Translation: ${target.length} characters · Limit: +${threshold}%.`,
      expected: 'Keep the translation within the length tolerance, especially for UI strings with limited space.',
    };
  },

  'length.maxCharacters': (e, { rng, pool, options }) => {
    const limit = Number(options.limit ?? 120);
    let target = e.t;
    for (let i = 0; i < 6 && target.length <= limit; i++) {
      const punct = endPunctuation(target);
      const pad = rng.pick(pool.padding);
      target = punct ? replaceAt(target, punct.index, punct.index, pad) : target + pad;
    }
    if (target.length <= limit) return null;
    return {
      target,
      message: `Exceeds maximum length (${target.length}/${limit})`,
      detail: `The translation has ${target.length} characters; the limit for this file is ${limit}.`,
      expected: 'Shorten the translation to fit the character limit.',
    };
  },

  'untranslated.identical': (e, { rng, options }) => {
    if (e.s.length < Number(options.minLength ?? 4)) return null;
    return {
      target: e.s,
      message: 'Untranslated segment',
      detail: 'The translation is identical to the source text.',
      expected: 'Translate the segment, or confirm that it must stay in the source language (brand names, codes).',
      suggestion: null,
      segmentStatus: rng.chance(0.5) ? 'draft' : 'translated',
    };
  },

  'untranslated.empty': () => ({
    target: '',
    message: 'Empty translation',
    detail: 'The segment has no translation.',
    expected: 'Translate and confirm the segment in Trados Studio.',
    suggestion: null,
    segmentStatus: 'notTranslated',
  }),

  'untranslated.partial': (e, { rng, pool }) => {
    const candidates = pool.untranslated.filter((d) => e.s.toLowerCase().includes(d.en) && e.t.includes(d.target));
    if (candidates.length === 0) return null;
    const d = rng.pick(candidates);
    const index = e.t.indexOf(d.target);
    const sourceRange = rangeOfInsensitive(e.s, d.en);
    return {
      target: replaceAt(e.t, index, index + d.target.length, d.en),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: [{ start: index, end: index + d.en.length }],
      message: `Possible untranslated word ${quote(d.en)}`,
      detail: `${quote(d.en)} is an English word; the expected translation is ${quote(d.target)}.`,
      expected: `Translate ${quote(d.en)}.`,
    };
  },

  'terminology.termbase': (e, { rng, pool, project }) => {
    const candidates = pool.termbase.filter((term) => e.s.toLowerCase().includes(term.en) && e.t.includes(term.approved));
    if (candidates.length === 0) return null;
    const term = rng.pick(candidates);
    const index = e.t.indexOf(term.approved);
    const sourceRange = rangeOfInsensitive(e.s, term.en);
    const termbase = project.termbases[0] ?? 'project termbase';
    return {
      target: replaceAt(e.t, index, index + term.approved.length, term.variant),
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: [{ start: index, end: index + term.variant.length }],
      message: `Termbase term not used (${quote(term.en)})`,
      detail: `${termbase} requires ${quote(term.approved)} for ${quote(term.en)}; the translation uses ${quote(term.variant)}.`,
      expected: `Use the approved term ${quote(term.approved)}.`,
      // The entry as the demo term lookups (mock/index.ts) know it: Bulk Termbase Correction can follow it.
      reference: { kind: 'termbase', resource: 'Demo termbase (fictional)', source: term.en, terms: [term.approved], forbidden: term.variant && term.variant !== term.approved ? [term.variant] : undefined, entryId: pool.termbase.indexOf(term) + 1 },
    };
  },

  'terminology.inconsistentTarget': (e, { rng, pool, project, file }) => {
    const candidates = pool.termbase.filter((term) => e.s.toLowerCase().includes(term.en) && e.t.includes(term.approved));
    if (candidates.length === 0) return null;
    const term = rng.pick(candidates);
    const index = e.t.indexOf(term.approved);
    const others = project.files.filter((f) => f.targetLanguage === file.targetLanguage);
    const related: RelatedSegment[] = Array.from({ length: rng.int(1, 3) }, () => {
      const other = rng.pick(others);
      return { fileName: other.name, segmentNumber: rng.int(1, other.segmentCount), source: e.s, target: e.t };
    });
    return {
      target: replaceAt(e.t, index, index + term.approved.length, term.variant),
      targetHighlights: [{ start: index, end: index + term.variant.length }],
      message: 'Inconsistent translation',
      detail: `The same source text is translated as ${quote(e.t)} in ${related.length} other segment${related.length === 1 ? '' : 's'}.`,
      expected: 'Use one translation for identical source segments unless the context requires otherwise.',
      related,
    };
  },

  'terminology.inconsistentSource': (e, { rng, pool, project, file }) => {
    const variant = pool.sourceVariants.find((v) => v.a === e.s);
    if (!variant) return null;
    const others = project.files.filter((f) => f.targetLanguage === file.targetLanguage);
    const other = rng.pick(others);
    return {
      target: e.t,
      message: 'Inconsistent source',
      detail: `The same translation is also used for a different source text: ${quote(variant.b)}.`,
      expected: 'Check that both source texts really have the same meaning.',
      suggestion: null,
      related: [{ fileName: other.name, segmentNumber: rng.int(1, other.segmentCount), source: variant.b, target: e.t }],
    };
  },
};

function percentLonger(source: string, target: string): number {
  return source.length === 0 ? 0 : ((target.length - source.length) / source.length) * 100;
}

function mutateNumber(value: string): string {
  const firstDigit = value.search(/\d/);
  const digit = Number(value[firstDigit]);
  const digitCount = value.replace(/\D/g, '').length;
  let next = (digit + 1) % 10;
  if (digitCount > 1 && next === 0) next = digit === 9 ? 8 : 1;
  if (digitCount === 1) next = digit + 2 > 9 ? digit - 2 : digit + 2;
  return replaceAt(value, firstDigit, firstDigit + 1, String(next));
}

function toEnglishFormat(value: string): string {
  // "1 299,99" / "1.299,99" -> "1,299.99";  "2,5" -> "2.5"
  const decimalMatch = /,(\d+)$/.exec(value);
  let integer = decimalMatch ? value.slice(0, decimalMatch.index) : value;
  const decimals = decimalMatch ? `.${decimalMatch[1]}` : '';
  integer = integer.replace(/[.\u00A0\u202F ]/g, ',');
  return integer + decimals;
}

function toEuropeanFormat(value: string): string {
  // "1,299.99" -> "1.299,99";  "1.2" -> "1,2"
  return value.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'));
}

function modifyPlaceholder(text: string, pool: LanguagePool): string {
  const double = /^\{\{(.+)\}\}$/.exec(text);
  if (double) {
    const localized = pool.placeholderNames[double[1]];
    return localized ? `{{${localized}}}` : `{${double[1]}}`;
  }
  const single = /^\{(.+)\}$/.exec(text);
  if (single) {
    const localized = pool.placeholderNames[single[1]];
    return localized ? `{${localized}}` : `{${single[1][0].toUpperCase()}${single[1].slice(1)}}`;
  }
  if (text === '%s') return '% s';
  if (text === '%d') return '%D';
  if (/^%\d+\$[sd]$/.test(text)) return text.replace('$', '');
  return text;
}

// ---------------------------------------------------------------------------
// Custom rules and AI findings

function ruleRegex(pattern: string, rule: CustomCheckRule): RegExp | null {
  if (!pattern) return null;
  const flags = rule.caseSensitive ? 'gu' : 'giu';
  try {
    if (rule.matchMode === 'regex') return new RegExp(pattern, flags);
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(rule.matchMode === 'wholeWord' ? `(?<![\\p{L}\\d])${escaped}(?![\\p{L}\\d])` : escaped, flags);
  } catch {
    return null;
  }
}

/** Mini evaluation of a custom rule against the language pool (mock data only). */
function evaluateCustomRule(rule: CustomCheckRule, pool: LanguagePool): Mutation[] {
  if (rule.targetLanguages.length > 0 && !rule.targetLanguages.includes(pool.lang)) return [];
  const sourceRe = ruleRegex(rule.sourcePattern, rule);
  const targetRe = ruleRegex(rule.targetPattern, rule);
  if (!targetRe && !sourceRe) return [];
  const results: Mutation[] = [];
  const entries = [...pool.violations, ...pool.entries];
  for (const entry of entries) {
    const maskedSource = maskProtected(entry.s);
    const maskedTarget = maskProtected(entry.t);
    let sourceRange: TextRange | undefined;
    if (sourceRe) {
      sourceRe.lastIndex = 0;
      const m = sourceRe.exec(maskedSource);
      if (!m) continue;
      sourceRange = { start: m.index, end: m.index + m[0].length };
    }
    let targetRange: TextRange | undefined;
    let targetMatches = false;
    if (targetRe) {
      targetRe.lastIndex = 0;
      const m = targetRe.exec(maskedTarget);
      targetMatches = Boolean(m);
      if (m) targetRange = { start: m.index, end: m.index + m[0].length };
    }
    const flagged = rule.condition === 'targetMatches' ? targetMatches : !targetMatches;
    if (!flagged) continue;
    const correct = pool.entries.find((x) => x.s === entry.s && x.t !== entry.t);
    results.push({
      source: entry.s,
      target: entry.t,
      sourceHighlights: sourceRange ? [sourceRange] : [],
      targetHighlights: rule.condition === 'targetMatches' && targetRange ? [targetRange] : [],
      message: rule.name,
      detail:
        rule.condition === 'targetMatches'
          ? `The translation contains ${quote(entry.t.slice(targetRange?.start ?? 0, targetRange?.end ?? 0))}.`
          : `The source matches ${quote(rule.sourcePattern)} but the translation does not contain ${quote(rule.targetPattern)}.`,
      expected: rule.description || 'Follow the custom rule defined in the QA profile.',
      suggestion: correct ? correct.t : null,
    });
  }
  return results;
}

function aiMutations(checkId: string, pool: LanguagePool): Mutation[] {
  return pool.ai
    .filter((f) => f.checkId === checkId)
    .map((f) => ({
      source: f.s,
      target: f.t,
      sourceHighlights: f.sourceFocus ? [rangeOf(f.s, f.sourceFocus)].filter((r): r is TextRange => Boolean(r)) : [],
      targetHighlights: f.targetFocus ? [rangeOf(f.t, f.targetFocus)].filter((r): r is TextRange => Boolean(r)) : [],
      message: f.message,
      detail: f.detail,
      expected: f.expected,
      suggestion: f.suggestion,
      confidence: f.confidence,
      severity: f.severity,
    }));
}

/** Generic AI omission for languages without hand-written findings: drop the last sentence. */
function genericOmission(entry: PoolEntry, rng: Rng): Mutation | null {
  const sentences = entry.t.split(/(?<=[.!?。！？])\s*/u).filter(Boolean);
  const sourceSentences = entry.s.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 2 || sourceSentences.length < 2) return null;
  const missing = sourceSentences[sourceSentences.length - 1];
  const start = entry.s.lastIndexOf(missing);
  return {
    target: sentences.slice(0, -1).join(entry.t.includes(' ') ? ' ' : ''),
    sourceHighlights: [{ start, end: start + missing.length }],
    message: 'Possible omission',
    detail: `The last sentence of the source (${quote(missing)}) has no equivalent in the translation.`,
    expected: 'Translate the complete segment.',
    confidence: 0.7 + rng() * 0.2,
  };
}

// ---------------------------------------------------------------------------
// Pinned examples (always present in the primary demo project when enabled)

interface PinnedIssue {
  fileName: string;
  segmentNumber: number;
  checkId: string;
  entry: PoolEntry;
  mutation: Mutation;
}

const PINNED: Record<string, PinnedIssue[]> = {
  'prj-storefront-q4': [
    {
      fileName: 'homepage.sdlxliff',
      segmentNumber: 14,
      checkId: 'numbers.changed',
      entry: { s: 'Save 20% today', t: `Économisez 20${NB}% aujourd’hui` },
      mutation: {
        target: `Économisez 30${NB}% aujourd’hui`,
        sourceHighlights: [{ start: 5, end: 7 }],
        targetHighlights: [{ start: 11, end: 13 }],
        message: 'Number mismatch',
        detail: 'Source has “20”, translation has “30”.',
        expected: 'The translation should contain “20” (20 % in French typography).',
      },
    },
    {
      fileName: 'product.sdlxliff',
      segmentNumber: 37,
      checkId: 'tags.missing',
      entry: { s: '<b>Free shipping</b> on orders over $50', t: `<b>Livraison gratuite</b> dès 50${NB}$ d’achat` },
      mutation: {
        target: `<b>Livraison gratuite dès 50${NB}$ d’achat`,
        sourceHighlights: [{ start: 16, end: 20 }],
        targetHighlights: [{ start: 0, end: 3 }],
        message: 'Missing closing tag',
        detail: '</b> is present in the source but missing from the translation; <b> is left unpaired.',
        expected: 'All tags in the source must be present in the translation so the file can be saved and rendered correctly.',
      },
    },
    {
      fileName: 'checkout.sdlxliff',
      segmentNumber: 22,
      checkId: 'spacing.doubleSpaces',
      entry: { s: 'Your payment was declined. Please try another card.', t: 'Votre paiement a été refusé. Veuillez essayer une autre carte.' },
      mutation: {
        target: 'Votre paiement a été refusé.  Veuillez essayer une autre carte.',
        targetHighlights: [{ start: 28, end: 30 }],
        message: 'Double space detected',
        detail: 'Two consecutive spaces after “refusé.”.',
        expected: 'Words are separated by a single space, as in the source.',
      },
    },
  ],
};

/**
 * Demo segments with several errors (the same one twice, ranges that overlap). Their findings come from the
 * real segment checks, so the demo shows what a run in Trados reports for such a segment.
 */
const MULTI: Record<string, { fileName: string; segmentNumber: number; source: string; target: string }[]> = {
  'prj-storefront-q4': [
    { fileName: 'homepage.sdlxliff', segmentNumber: 9, source: 'Save 20% on 3 items for {0} today.', target: ' Économisez  30 % sur 4 articles pour  aujourd’hui!!' },
    { fileName: 'product.sdlxliff', segmentNumber: 12, source: 'Free shipping on orders over $50. Free returns.', target: 'Livraison gratuite gratuite dès 50 $ d’achat.Retours  gratuits' },
  ],
};

// ---------------------------------------------------------------------------
// Generation

const STATUS_WEIGHTS: (readonly [SegmentConfirmationLevel, number])[] = [
  ['translated', 62],
  ['translationApproved', 18],
  ['draft', 15],
  ['signedOff', 5],
];

function matchInfo(rng: Rng): string {
  return rng.weighted([
    ['New', 35],
    [`Fuzzy ${rng.int(75, 99)}%`, 25],
    ['100% match', 12],
    ['Context match', 6],
    ['MT', 18],
    ['Repetition', 4],
  ] as const);
}

function hexId(rng: Rng): string {
  const part = (length: number) => Array.from({ length }, () => Math.floor(rng() * 16).toString(16)).join('');
  return `${part(8)}-${part(4)}-${part(4)}-${part(4)}-${part(12)}`;
}

function sampleCount(rng: Rng, expected: number): number {
  const varied = expected * (0.6 + rng() * 0.8);
  const base = Math.floor(varied);
  return base + (rng() < varied - base ? 1 : 0);
}

export function generateIssues(input: GenerationInput): QaIssue[] {
  const { project, configuration, aiEnabled, seed, intensity, runId } = input;
  const checks = activeChecks(configuration, aiEnabled);
  const issues: QaIssue[] = [];
  let counter = 0;

  const push = (file: ProjectFile, check: ActiveCheck, segmentNumber: number, entry: PoolEntry, mutation: Mutation, rng: Rng, pool: LanguagePool, paragraphUnitId?: string) => {
    const neighbor = () => rng.pick(pool.entries);
    const prev = neighbor();
    const next = neighbor();
    const status = mutation.segmentStatus ?? rng.weighted(STATUS_WEIGHTS);
    const isAi = check.categoryId === 'ai';
    issues.push({
      id: `${runId}-${counter++}`,
      runId,
      fileId: file.id,
      fileName: file.name,
      targetLanguage: file.targetLanguage,
      segmentNumber,
      segmentId: String(segmentNumber),
      paragraphUnitId: paragraphUnitId ?? hexId(rng),
      checkId: check.checkId,
      categoryId: check.categoryId,
      severity: mutation.severity && isAi ? mutation.severity : check.severity,
      origin: isAi ? 'ai' : 'rule',
      message: mutation.message,
      detail: mutation.detail,
      expected: mutation.expected,
      source: mutation.source ?? entry.s,
      target: mutation.target,
      sourceHighlights: mutation.sourceHighlights ?? [],
      targetHighlights: mutation.targetHighlights ?? [],
      suggestion: mutation.suggestion === null ? undefined : (mutation.suggestion ?? entry.t),
      segmentStatus: status,
      matchInfo: status === 'notTranslated' ? undefined : matchInfo(rng),
      locked: status === 'signedOff' && rng.chance(0.3),
      aiConfidence: isAi ? Math.round((mutation.confidence ?? 0.75 + rng() * 0.2) * 100) / 100 : undefined,
      status: 'open',
      context: {
        previous: segmentNumber > 1 ? { segmentNumber: segmentNumber - 1, source: prev.s, target: prev.t } : undefined,
        next: segmentNumber < file.segmentCount ? { segmentNumber: segmentNumber + 1, source: next.s, target: next.t } : undefined,
      },
      relatedSegments: mutation.related,
      ...(mutation.reference ? { reference: mutation.reference } : {}),
    });
  };

  const pinned = PINNED[project.id] ?? [];

  project.files.forEach((file) => {
    if (configuration.scope.targetLanguages.length > 0 && !configuration.scope.targetLanguages.includes(file.targetLanguage)) return;
    const pool = poolFor(file.targetLanguage);
    // How error-prone a file is belongs to the file, so it is stable across runs;
    // the run seed only varies the individual findings.
    const healthRng = createRng(hashString(`${project.id}:${file.id}`));
    const clean = healthRng() < 0.28;
    const factor = clean ? 0 : 0.35 + healthRng() * 1.6;
    const fileRng = createRng(hashString(`${seed}:${file.id}`));
    const used = new Set<number>();
    const pickSegment = (): number => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const n = fileRng.int(1, Math.max(1, file.segmentCount));
        if (!used.has(n) || file.segmentCount < 6) {
          used.add(n);
          return n;
        }
      }
      return fileRng.int(1, Math.max(1, file.segmentCount));
    };
    const multi = (MULTI[project.id] ?? []).filter((m) => m.fileName === file.name);
    for (const m of multi) used.add(m.segmentNumber);

    for (const check of checks) {
      const settings = configuration.checks[check.checkId];
      const ctx: MutationContext = { rng: fileRng, lang: file.targetLanguage, pool, options: settings?.options ?? {}, project, file };

      for (const pin of pinned) {
        if (pin.fileName === file.name && pin.checkId === check.checkId) {
          used.add(pin.segmentNumber);
          push(file, check, pin.segmentNumber, pin.entry, pin.mutation, fileRng, pool);
        }
      }

      const rate = BASE_RATES[check.checkId] ?? 1.5;
      const severityFactor = clean ? (check.severity === 'info' ? 0.5 : 0) : factor;
      const count = sampleCount(fileRng, (file.segmentCount * rate * severityFactor * intensity) / 1000);
      if (count === 0) continue;

      if (check.categoryId === 'custom') {
        const rule = configuration.customRules.find((r) => `custom.${r.id}` === check.checkId);
        const candidates = rule ? evaluateCustomRule(rule, pool) : [];
        for (let k = 0; k < Math.min(count, candidates.length); k++) {
          const mutation = fileRng.pick(candidates);
          push(file, check, pickSegment(), { s: mutation.source ?? '', t: mutation.target }, mutation, fileRng, pool);
        }
        continue;
      }

      if (check.categoryId === 'ai') {
        const templates = aiMutations(check.checkId, pool);
        for (let k = 0; k < count; k++) {
          if (templates.length > 0 && (check.checkId !== 'ai.omissionsAdditions' || fileRng.chance(0.6))) {
            const mutation = fileRng.pick(templates);
            push(file, check, pickSegment(), { s: mutation.source ?? '', t: mutation.suggestion ?? mutation.target }, mutation, fileRng, pool);
          } else if (check.checkId === 'ai.omissionsAdditions') {
            const entry = fileRng.pick(pool.entries);
            const mutation = genericOmission(entry, fileRng);
            if (mutation) push(file, check, pickSegment(), entry, mutation, fileRng, pool);
          }
        }
        continue;
      }

      const mutator = MUTATORS[check.checkId];
      if (!mutator) continue;
      for (let k = 0; k < count; k++) {
        for (let attempt = 0; attempt < 14; attempt++) {
          const entry = fileRng.pick(pool.entries);
          const mutation = mutator(entry, ctx);
          if (mutation) {
            push(file, check, pickSegment(), entry, mutation, fileRng, pool);
            break;
          }
        }
      }
    }

    for (const m of multi) {
      const segment: QaSegment = { fileId: file.id, fileName: file.name, number: m.segmentNumber, id: String(m.segmentNumber), paragraphUnitId: `demo-${m.segmentNumber}`, source: { text: m.source, tags: [] }, target: { text: m.target, tags: [] }, status: 'translated', locked: false, comments: [] };
      for (const check of checks) {
        const options = configuration.checks[check.checkId]?.options ?? {};
        for (const f of SEGMENT_CHECKS[check.checkId]?.(segment, { sourceLanguage: project.sourceLanguage, targetLanguage: file.targetLanguage, options }) ?? []) {
          const mutation: Mutation = { target: m.target, sourceHighlights: f.sourceHighlights, targetHighlights: f.targetHighlights, message: f.message, detail: f.detail, expected: f.expected, suggestion: f.suggestion ?? null, segmentStatus: 'translated' };
          push(file, check, m.segmentNumber, { s: m.source, t: m.target }, mutation, fileRng, pool, segment.paragraphUnitId);
        }
      }
    }
  });

  const fileOrder = new Map(project.files.map((f, i) => [f.id, i]));
  issues.sort((a, b) => (fileOrder.get(a.fileId) ?? 0) - (fileOrder.get(b.fileId) ?? 0) || a.segmentNumber - b.segmentNumber);
  return issues;
}
