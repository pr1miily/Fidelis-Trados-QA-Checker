import tradosLanguages from '../data/tradosLanguages.json';

/**
 * The language layer of QA: every language Trados Studio knows, how a Trados language code is read, and the rules
 * QA applies by language and by writing system. Number formats and scripts come from the locale data (CLDR) built
 * into the browser, so every language and region variant gets them; what CLDR does not describe for QA (sentence
 * punctuation, opening marks, letter case in practice) is listed here. A language without a rule of its own gets
 * the rules of its writing system and the language-neutral checks, never the rules of another language. The
 * checks and the QA Configuration screen both read these tables: a new language or rule goes here, not in the
 * checks.
 */

/** A language as Trados Studio 2024 knows it (Sdl.Core.Globalization LanguageRegistryApi). */
export interface TradosLanguage {
  code: string;
  name: string;
  /** A language without a region (fr, zh-Hant). */
  neutral: boolean;
  deprecated: boolean;
  direction: 'ltr' | 'rtl';
  /** ISO 15924 script as Trados records it (Japanese: "Hira;Kana"); empty when Trados records none. */
  script: string;
  /** Trados separates words with spaces in this language (word counts, segmentation). */
  wordSpaces: boolean;
  aliases: string[];
}

/** Every language of Trados Studio 2024, exported from its SDK by scripts/trados-languages.ps1. */
export const TRADOS_LANGUAGES = tradosLanguages as TradosLanguage[];

const tradosByCode = new Map(TRADOS_LANGUAGES.map((l) => [l.code.toLowerCase(), l]));

/** The Trados language of a code (any case), if Trados knows it. */
export function tradosLanguage(code: string): TradosLanguage | undefined {
  return tradosByCode.get(code.replace(/_/g, '-').toLowerCase());
}

/**
 * Trados private-use codes for languages it files under another one (en-x-bi-SDL is Bislama, not English): the
 * language and script their rules follow. From the names Trados gives them; es-x-int-SDL and es-x-mo-SDL are Spanish.
 */
const SDL_PRIVATE: Record<string, { language: string; script: string }> = {
  'en-x-bi-sdl': { language: 'bi', script: 'Latn' },
  'en-x-fj-sdl': { language: 'fj', script: 'Latn' },
  'es-x-int-sdl': { language: 'es', script: 'Latn' },
  'es-x-mo-sdl': { language: 'es', script: 'Latn' },
  'haw-x-na-sdl': { language: 'na', script: 'Latn' },
  'haw-x-sm-sdl': { language: 'sm', script: 'Latn' },
  'hi-x-bh-sdl': { language: 'bh', script: 'Deva' },
  'iu-x-ik-sdl': { language: 'ik', script: 'Latn' },
  // Trados records Malayalam script for it; Romanized Sundanese is written in Latin script.
  'ml-x-su-sdl': { language: 'su', script: 'Latn' },
  'quz-x-ay-sdl': { language: 'ay', script: 'Latn' },
  'sw-x-ny-sdl': { language: 'ny', script: 'Latn' },
  'tl-x-sdl': { language: 'tl', script: 'Latn' },
};

/**
 * Codes the locale data reads otherwise: of the earlier market list (LA is Laos, AR Argentina; cnr is not in CLDR)
 * and of Trados (hmn-mww is the extended-language form of mww, which the locale data rejects).
 */
const LOCALE_ALIASES: Record<string, string> = { 'es-la': 'es-419', 'ar-ar': 'ar', 'cnr-me': 'sr-Latn-ME', cnr: 'sr-Latn', 'hmn-mww': 'mww' };

const lowerCode = (code: string) => code.trim().replace(/_/g, '-').toLowerCase();

/** The language a code's QA rules follow: its first subtag, or the real language of a Trados private-use code. */
export function ruleLanguage(code: string): string {
  const lower = lowerCode(code);
  return SDL_PRIVATE[lower]?.language ?? lower.split('-')[0];
}

/** The BCP 47 locale for the locale data (number formats, scripts, case mapping). */
export function localeTag(code: string): string {
  const lower = lowerCode(code);
  const alias = LOCALE_ALIASES[lower] ?? LOCALE_ALIASES[lower.split('-')[0]];
  if (alias) return alias;
  // A private-use code: the locale of its base language (what Trados itself uses for it).
  if (lower.includes('-x-')) return lower.split('-x-')[0];
  return code.trim().replace(/_/g, '-');
}

/** The earlier name of localeTag. */
export const marketLocale = localeTag;

const separatorCache = new Map<string, { decimal: string; group: string }>();

/** Decimal and group separators with Latin digits (CLDR), e.g. "," and " " for fr-FR, "." and "," for es-US. */
export function numberSeparators(code: string): { decimal: string; group: string } {
  let found = separatorCache.get(code);
  if (!found) {
    found = { decimal: '.', group: ',' };
    try {
      const parts = new Intl.NumberFormat(localeTag(code), { numberingSystem: 'latn', useGrouping: true }).formatToParts(12345.6);
      found = { decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.', group: parts.find((p) => p.type === 'group')?.value ?? '' };
    } catch {
      // Unknown locale: English separators.
    }
    separatorCache.set(code, found);
  }
  return found;
}

const scriptCache = new Map<string, string>();

// Trados' way of recording a script, as the locale data names it (Japanese "Hira;Kana" is Jpan).
const TRADOS_SCRIPTS: Record<string, string> = { 'Hira;Kana': 'Jpan' };

/**
 * ISO 15924 script the language writes in, e.g. Latn, Cyrl, Arab: a script in the code wins (pa-Arab-PK is Arab,
 * sr-Latn-RS Latn); then the script Trados records for the code, as a project means it (Trados' sr is Serbian in
 * Latin script, its ku Kurdish in Arabic script, where the locale data would take Cyrillic and Latin); then the
 * locale data's likely script (CLDR); else Latn.
 */
export function scriptOf(code: string): string {
  let found = scriptCache.get(code);
  if (!found) {
    let locale: Intl.Locale | undefined;
    try {
      locale = new Intl.Locale(localeTag(code));
    } catch {
      // Not a locale the browser knows.
    }
    const recorded = tradosLanguage(code)?.script;
    found = SDL_PRIVATE[lowerCode(code)]?.script ?? locale?.script ?? (recorded ? (TRADOS_SCRIPTS[recorded] ?? recorded.split(';')[0]) : undefined);
    if (!found) {
      try {
        found = locale?.maximize().script;
      } catch {
        // No likely script.
      }
    }
    found ??= 'Latn';
    scriptCache.set(code, found);
  }
  return found;
}

/** Right-to-left (Trados' direction; otherwise the script's). */
export function isRightToLeft(code: string): boolean {
  const known = tradosLanguage(code)?.direction;
  return known ? known === 'rtl' : ['Arab', 'Hebr', 'Syrc', 'Thaa', 'Nkoo', 'Adlm', 'Rohg', 'Mand', 'Samr'].includes(scriptOf(code));
}

export type SentenceType = 'period' | 'question' | 'exclamation' | 'colon' | 'semicolon';

/**
 * The usual sentence marks of a writing system, for every language written in it (the checks treat the marks of one
 * type as equivalent: . 。 । ။ are all full stops; these say which one to suggest).
 */
const SCRIPT_END_MARKS: Record<string, Partial<Record<SentenceType, string>>> = {
  Hans: { period: '。', question: '？', exclamation: '！' },
  Hant: { period: '。', question: '？', exclamation: '！' },
  Jpan: { period: '。', question: '？', exclamation: '！' },
  Arab: { question: '؟', semicolon: '؛' },
  Deva: { period: '।' },
  Beng: { period: '।' },
  Guru: { period: '।' },
  Orya: { period: '।' },
  Mymr: { period: '။' },
  Ethi: { period: '።' },
  Tibt: { period: '།' },
  Armn: { period: '։' },
  Khmr: { period: '។', colon: '៖' },
};

/** Where a language differs from its writing system's marks. */
const LANGUAGE_END_MARKS: Record<string, Partial<Record<SentenceType, string>>> = {
  // In Greek ";" is the question mark.
  el: { question: ';' },
  // Urdu ends a sentence with ۔ (U+06D4).
  ur: { period: '۔', question: '؟', semicolon: '؛' },
  // Marathi writes the full stop, not the danda of Devanagari.
  mr: { period: '.' },
};

/** The sentence marks to suggest in a language (its own, else its writing system's). */
export function endMarksOf(code: string): Partial<Record<SentenceType, string>> {
  return { ...SCRIPT_END_MARKS[scriptOf(code)], ...LANGUAGE_END_MARKS[ruleLanguage(code)] };
}

/** Sentences often end without a full stop (a missing full stop is not reported). */
export const OPTIONAL_FULL_STOP = new Set(['th', 'lo']);

/** Armenian marks questions and exclamations on the stressed word (Ինչպե՞ս), not at the end of the sentence. */
export const IN_WORD_MARKS: Record<string, Partial<Record<'question' | 'exclamation', string>>> = { hy: { question: '՞', exclamation: '՜' } };

/** A question or exclamation opens with ¿ or ¡. */
export const OPENING_MARKS = new Set(['es']);

/** Written without capital letters in practice (Georgian has Unicode capitals that are not used for sentence case). */
export const NO_CAPITALS = new Set(['ka']);

/** Acronyms of common nouns the language writes in lowercase (Dutch spelling: led, gps, tv, usb; Spanish and French: led). */
export const LOWERCASE_ACRONYMS: Record<string, Set<string>> = {
  nl: new Set(['led', 'leds', 'gps', 'tv', 'pc', 'uv', 'usb', 'wifi', 'cd', 'dvd', 'lcd', 'sms', 'pdf', 'btw', 'eva', 'abs', 'pvc', 'hd', 'hifi']),
  es: new Set(['led', 'leds']),
  fr: new Set(['led', 'leds']),
};

/** Capital of i is İ and of ı is I. */
export const DOTTED_CAPITAL_I = new Set(['tr', 'az']);

/** A no-break space before : ; ! ? % and inside « » (spacing check, "Apply French typography"). */
export const FRENCH_SPACING = new Set(['fr']);

/**
 * Written without spaces between words (Chinese, Japanese, Thai, Khmer, Lao, Burmese, Tibetan, Dzongkha): a space
 * of the source is not required in the translation; Latin words inside such text still keep their spaces. Trados
 * records this for Chinese, Japanese, Thai and Khmer only; Lao, Burmese, Tibetan and Dzongkha are written without
 * spaces too. Korean, Arabic, Hebrew and the other languages separate words with spaces.
 */
export const NO_WORD_SPACES = new Set(['ja', 'zh', 'th', 'km', 'lo', 'my', 'bo', 'dz']);

/** Canadian and Swiss French: a no-break space before : % and inside « », none (or a thin one) before ; ! ? (OQLF). */
export const FRENCH_OPTIONAL_BEFORE = new Set(['fr-ca', 'fr-ch']);

/** Upper case with the target language's rules (Turkish i → İ); falls back to the default rules. */
export function toMarketUpper(text: string, code: string): string {
  try {
    return text.toLocaleUpperCase(localeTag(code));
  } catch {
    return text.toUpperCase();
  }
}

export function toMarketLower(text: string, code: string): string {
  try {
    return text.toLocaleLowerCase(localeTag(code));
  } catch {
    return text.toLowerCase();
  }
}

const scriptNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'script' });
  } catch {
    return null;
  }
})();

const languageNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    return null;
  }
})();

/** English name of a language code: Trados' name when it knows the code, else the locale data's. */
export function languageDisplayName(code: string): string {
  const known = tradosLanguage(code)?.name;
  if (known) return known;
  try {
    return languageNames?.of(localeTag(code)) ?? code;
  } catch {
    return code;
  }
}

/** What QA checks differently for this language, for the QA Configuration screen. */
export function marketRules(code: string): { numbers: string; script: string; direction: 'ltr' | 'rtl'; notes: string[] } {
  const l = ruleLanguage(code);
  let numbers = '1,234,567.89';
  try {
    numbers = new Intl.NumberFormat(localeTag(code), { numberingSystem: 'latn', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(1234567.89);
  } catch {
    // English format.
  }
  const script = scriptOf(code);
  const notes: string[] = [];
  if (FRENCH_SPACING.has(l)) notes.push(FRENCH_OPTIONAL_BEFORE.has(code.toLowerCase()) ? 'No-break space before : % and inside « »; none or a thin one before ; ! ?' : 'No-break space before : ; ! ? % and inside « »');
  if (OPENING_MARKS.has(l)) notes.push('Questions and exclamations open with ¿ and ¡');
  const marks = endMarksOf(code);
  if (Object.keys(marks).length > 0) {
    const names: Record<SentenceType, string> = { period: 'full stop', question: 'question mark', exclamation: 'exclamation mark', colon: 'colon', semicolon: 'semicolon' };
    notes.push(Object.entries(marks).map(([type, mark]) => `${mark} ${names[type as SentenceType]}`).join(', '));
  }
  const inWord = IN_WORD_MARKS[l];
  if (inWord) notes.push(`${Object.values(inWord).join(' ')} on the stressed word, not at the end`);
  if (OPTIONAL_FULL_STOP.has(l)) notes.push('A missing full stop is not reported');
  if (NO_WORD_SPACES.has(l)) notes.push('No spaces between words');
  if (NO_CAPITALS.has(l)) notes.push('No capital letters: capitalization checks are skipped');
  if (DOTTED_CAPITAL_I.has(l)) notes.push('Capital İ for i, I for ı');
  return { numbers, script: scriptNames?.of(script) ?? script, direction: isRightToLeft(code) ? 'rtl' : 'ltr', notes };
}
