import type { QaCategoryDefinition, QaCategoryId, QaCheckDefinition, QaRun } from '../models';

// As Trados' Tag Verifier (Ignore formatting tags, on by default): the Trados Editor shows formatting, not these tags.
const IGNORE_FORMATTING_TAGS = { id: 'ignoreFormatting', label: 'Ignore formatting tags (bold, font…), as Trados does by default', kind: 'boolean', defaultValue: true } as const;

/**
 * The catalog of QA checks. This is domain configuration shared by the UI
 * (QA Configuration screen) and the engine (which check ids it must implement).
 * Adding a check here makes it configurable in the UI automatically.
 */
export const CHECK_CATALOG: QaCategoryDefinition[] = [
  {
    id: 'spacing',
    label: 'Spacing',
    description: 'Whitespace problems that are easy to miss in the editor.',
    checks: [
      {
        id: 'spacing.doubleSpaces',
        categoryId: 'spacing',
        label: 'Double spaces',
        description: 'Two or more consecutive spaces in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
      {
        id: 'spacing.leadingTrailing',
        categoryId: 'spacing',
        label: 'Leading/trailing spaces',
        description: 'Whitespace at the start or end of the translation that differs from the source.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
      {
        id: 'spacing.missingSpaces',
        categoryId: 'spacing',
        label: 'Missing spaces',
        description: 'No space after sentence punctuation. In Chinese, Japanese, Thai and other text written without word spaces: Latin words the source separates (names such as “Apple Watch”) written together.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
      {
        id: 'spacing.nonBreaking',
        categoryId: 'spacing',
        label: 'Non-breaking spaces',
        description: 'A non-breaking space of the source (number and unit, names) missing in a translation written with spaces between words.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
      {
        id: 'spacing.beforePunctuation',
        categoryId: 'spacing',
        label: 'Spaces before punctuation',
        description: 'Missing or unexpected space before : ; ! ? according to target-language rules.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          {
            id: 'frenchTypography',
            label: 'French targets: no-break space before : ; ! ? and %',
            kind: 'boolean',
            defaultValue: true,
          },
          {
            id: 'nbspType',
            label: 'Accepted space character',
            kind: 'select',
            defaultValue: 'either',
            choices: [
              { value: 'either', label: 'Either no-break space' },
              { value: 'nbsp', label: 'U+00A0 no-break space' },
              { value: 'narrow', label: 'U+202F narrow no-break space' },
              { value: 'any', label: 'Any space (as the Trados QA Checker)' },
            ],
          },
          {
            id: 'characters',
            label: 'Characters that must not follow a space (other languages)',
            kind: 'text',
            defaultValue: ',.;:!?',
            help: 'Trados QA Checker “Check for unintentional spaces before”.',
          },
        ],
      },
    ],
  },
  {
    id: 'numbers',
    label: 'Numbers',
    description: 'Numbers, prices, dates and measurements compared between source and target.',
    checks: [
      {
        id: 'numbers.missing',
        categoryId: 'numbers',
        label: 'Missing numbers',
        description: 'A number in the source does not appear in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'error',
      },
      {
        id: 'numbers.changed',
        categoryId: 'numbers',
        label: 'Changed numbers',
        description: 'A number in the translation differs from the source.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        example: { source: 'Save 20% today', target: 'Économisez 30 % aujourd’hui' },
      },
      {
        id: 'numbers.formatting',
        categoryId: 'numbers',
        label: 'Number formatting',
        description: 'Decimal and thousands separators that do not follow the target locale: prices, measurements, percentages and grouped numbers. Dates and names such as 11.11 or 12.12, versions and dotted dates are not reported.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          {
            id: 'localeAware',
            label: 'Expect the separators of each target market (1 299,99 fr-FR · 1.299,99 de-DE · 1,299.99 es-MX)',
            kind: 'boolean',
            defaultValue: true,
          },
        ],
      },
    ],
  },
  {
    id: 'punctuation',
    label: 'Punctuation',
    description: 'End punctuation and repeated marks compared with the source.',
    checks: [
      {
        id: 'punctuation.missing',
        categoryId: 'punctuation',
        label: 'Missing punctuation',
        description: 'The source ends with punctuation that the translation lacks.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
      {
        id: 'punctuation.extra',
        categoryId: 'punctuation',
        label: 'Extra punctuation',
        description: 'End punctuation or repeated marks in the translation that the source does not have.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'multipleDots', label: 'Flag multiple dots (..)', kind: 'boolean', defaultValue: true },
          { id: 'ignoreEllipsis', label: 'Accept an ellipsis (...)', kind: 'boolean', defaultValue: true },
        ],
      },
      {
        id: 'punctuation.mismatch',
        categoryId: 'punctuation',
        label: 'Punctuation mismatch',
        description: 'Different end punctuation, e.g. “?” in the source and “.” in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          {
            id: 'allowLocaleEquivalents',
            label: 'Treat locale equivalents as equal (。 = .  ？ = ?  ؟ = ?)',
            kind: 'boolean',
            defaultValue: true,
          },
          {
            id: 'openingMarks',
            label: 'Spanish: require the opening ¿ and ¡',
            kind: 'boolean',
            defaultValue: true,
          },
        ],
      },
      {
        id: 'punctuation.brackets',
        categoryId: 'punctuation',
        label: 'Brackets',
        description: 'Unpaired ( ) or [ ] brackets in the translation that the source does not have.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
    ],
  },
  {
    id: 'tags',
    label: 'HTML / XML tags',
    description: 'Formatting and markup tags that must survive translation intact.',
    checks: [
      {
        id: 'tags.missing',
        categoryId: 'tags',
        label: 'Missing tags',
        description: 'A tag from the source is missing in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        options: [IGNORE_FORMATTING_TAGS],
      },
      {
        id: 'tags.extra',
        categoryId: 'tags',
        label: 'Extra tags',
        description: 'The translation contains a tag that is not in the source.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        options: [IGNORE_FORMATTING_TAGS],
      },
      {
        id: 'tags.order',
        categoryId: 'tags',
        label: 'Tag order',
        description: 'Paired tags are nested or ordered differently from the source.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'ignoreStandalone', label: 'Ignore the position of standalone tags (e.g. <br/>)', kind: 'boolean', defaultValue: true },
          IGNORE_FORMATTING_TAGS,
        ],
      },
      {
        id: 'tags.attributes',
        categoryId: 'tags',
        label: 'Modified tag attributes',
        description: 'Attribute values such as href or class differ from the source.',
        defaultEnabled: true,
        defaultSeverity: 'error',
      },
    ],
  },
  {
    id: 'specialCharacters',
    label: 'Special characters',
    description: 'Trademark signs, symbols and characters that indicate encoding problems.',
    checks: [
      {
        id: 'specialCharacters.missing',
        categoryId: 'specialCharacters',
        label: 'Missing characters',
        description: 'Characters such as ®, ™, © or ° in the source are missing from the translation.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'symbols', label: 'Characters to compare', kind: 'text', defaultValue: '®, ©, ™, °', help: 'Comma-separated. Trados QA Checker “Trademark characters”.' },
        ],
      },
      {
        id: 'specialCharacters.unexpected',
        categoryId: 'specialCharacters',
        label: 'Unexpected characters',
        description: 'Replacement characters (�), mis-encoded text (â€™) or control characters.',
        defaultEnabled: true,
        defaultSeverity: 'error',
      },
      {
        id: 'specialCharacters.symbols',
        categoryId: 'specialCharacters',
        label: 'Symbols',
        description: 'Currency, percent and math symbols that differ from the source.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'allowCurrencyLocalization', label: 'Allow currency symbol localization ($ → €)', kind: 'boolean', defaultValue: false },
        ],
      },
    ],
  },
  {
    id: 'placeholders',
    label: 'Variables / placeholders',
    description: 'Runtime variables that must be copied exactly.',
    checks: [
      {
        id: 'placeholders.missing',
        categoryId: 'placeholders',
        label: 'Missing placeholders',
        description: 'A variable from the source is missing in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'error',
      },
      {
        id: 'placeholders.modified',
        categoryId: 'placeholders',
        label: 'Modified placeholders',
        description: 'A variable was translated, re-cased or reformatted.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        options: [
          {
            id: 'patterns',
            label: 'Placeholder formats',
            kind: 'text',
            defaultValue: '{name}, {{name}}, %s, %d, %1$s, ${name}',
            help: 'Comma-separated list of the variable formats used in this project.',
          },
        ],
      },
    ],
  },
  {
    id: 'capitalization',
    label: 'Capitalization',
    description: 'Letter case compared with the source.',
    checks: [
      {
        id: 'capitalization.initial',
        categoryId: 'capitalization',
        label: 'Initial capitalization',
        description: 'The first letter of the translation has a different case than the source.',
        defaultEnabled: true,
        defaultSeverity: 'info',
      },
      {
        id: 'capitalization.uppercase',
        categoryId: 'capitalization',
        label: 'Uppercase words',
        description: 'Acronyms and ALL-CAPS words (SKU, PDF, CSV) changed in the translation.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
    ],
  },
  {
    id: 'repeatedWords',
    label: 'Repeated words',
    description: 'Accidental word repetitions.',
    checks: [
      {
        id: 'repeatedWords.repeated',
        categoryId: 'repeatedWords',
        label: 'Repeated words',
        description: 'The same word twice in a row, e.g. “la la livraison”.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'ignoreNumbers', label: 'Ignore repeated numbers', kind: 'boolean', defaultValue: true },
          { id: 'ignoreCase', label: 'Ignore case (“The the”)', kind: 'boolean', defaultValue: true },
        ],
      },
    ],
  },
  {
    id: 'length',
    label: 'Source/target length',
    description: 'Translations that are much longer or shorter than expected.',
    checks: [
      {
        id: 'length.deviation',
        categoryId: 'length',
        label: 'Length difference',
        description: 'The translation is much longer or shorter than the source.',
        defaultEnabled: true,
        defaultSeverity: 'info',
        options: [
          { id: 'maxLongerPercent', label: 'Flag when longer than source by', kind: 'number', defaultValue: 60, unit: '%', min: 10, max: 500 },
          { id: 'maxShorterPercent', label: 'Flag when shorter than source by', kind: 'number', defaultValue: 50, unit: '%', min: 10, max: 95 },
          { id: 'flagLonger', label: 'Check translations that are longer', kind: 'boolean', defaultValue: true },
          { id: 'flagShorter', label: 'Check translations that are shorter', kind: 'boolean', defaultValue: true },
          { id: 'minSourceLength', label: 'Ignore sources shorter than', kind: 'number', defaultValue: 20, unit: 'characters', min: 0, max: 500 },
          { id: 'minSourceWords', label: 'Ignore sources with fewer than', kind: 'number', defaultValue: 0, unit: 'words', min: 0, max: 100, help: 'Trados QA Checker “Minimal word count”.' },
        ],
      },
      {
        id: 'length.maxCharacters',
        categoryId: 'length',
        label: 'Maximum length',
        description: 'The translation exceeds a fixed character limit (UI strings, push notifications).',
        defaultEnabled: false,
        defaultSeverity: 'warning',
        options: [
          { id: 'limit', label: 'Character limit', kind: 'number', defaultValue: 120, unit: 'characters', min: 5, max: 5000 },
          { id: 'useProfileLimit', label: 'Apply this limit to every segment', kind: 'boolean', defaultValue: true, help: 'Off: only limits from the source workbook are checked (Trados “Check absolute length” off).' },
          { id: 'useWorkbookLimits', label: 'Use the “Length Limit” column of the source workbook when it is filled', kind: 'boolean', defaultValue: true },
        ],
      },
    ],
  },
  {
    id: 'untranslated',
    label: 'Untranslated text',
    description: 'Segments or words left in the source language.',
    checks: [
      {
        id: 'untranslated.identical',
        categoryId: 'untranslated',
        label: 'Target same as source',
        description: 'The translation is identical to the source text.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        options: [{ id: 'minLength', label: 'Ignore segments shorter than', kind: 'number', defaultValue: 4, unit: 'characters', min: 0, max: 50 }],
      },
      {
        id: 'untranslated.empty',
        categoryId: 'untranslated',
        label: 'Empty translation',
        description: 'The segment has no translation.',
        defaultEnabled: true,
        defaultSeverity: 'error',
      },
      {
        id: 'untranslated.partial',
        categoryId: 'untranslated',
        label: 'Untranslated words',
        description: 'Source-language words left inside an otherwise translated segment.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
    ],
  },
  {
    id: 'terminology',
    label: 'Terminology',
    description: 'Termbase (TB) compliance: the approved and forbidden terms of the project’s termbases.',
    checks: [
      {
        id: 'terminology.termbase',
        categoryId: 'terminology',
        label: 'Termbase terms',
        description: 'An approved termbase translation is not used, or a term marked forbidden in the termbase is used.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
      },
    ],
  },
  {
    // The check ids keep their "terminology." prefix: profiles, ignore rules and past runs refer to them.
    id: 'consistency',
    label: 'Consistency',
    description: 'Translation memory (TM) consistency, and consistent translation of repeated segments across all project files.',
    checks: [
      {
        id: 'terminology.tmConsistency',
        categoryId: 'consistency',
        label: 'Translation memory consistency',
        description: 'The translation differs from the project’s translation memories (Trados only). Off by default: every segment is searched in every TM.',
        defaultEnabled: false,
        defaultSeverity: 'warning',
        options: [
          { id: 'minMatch', label: 'Compare with TM matches of at least', kind: 'number', defaultValue: 100, unit: '%', min: 70, max: 100, help: 'Below 100%, a different translation is reported as a difference to check, not as an error.' },
          { id: 'ignoreCase', label: 'Ignore case', kind: 'boolean', defaultValue: true },
        ],
      },
      {
        id: 'terminology.inconsistentTarget',
        categoryId: 'consistency',
        label: 'Inconsistent translations',
        description: 'The same source text is translated differently across the project.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        options: [
          { id: 'ignoreCase', label: 'Ignore case', kind: 'boolean', defaultValue: true },
          { id: 'ignoreTags', label: 'Ignore tags', kind: 'boolean', defaultValue: true },
        ],
      },
      {
        id: 'terminology.inconsistentSource',
        categoryId: 'consistency',
        label: 'Inconsistent sources',
        description: 'The same translation is used for different source texts.',
        defaultEnabled: false,
        defaultSeverity: 'info',
      },
    ],
  },
  {
    id: 'custom',
    label: 'Custom checks',
    description: 'Your own text or regular-expression rules, e.g. brand names or forbidden terms.',
    checks: [],
  },
  {
    id: 'ai',
    label: 'AI-assisted checks',
    description: 'An optional second layer that reviews meaning. Requires AI assistance (AI Settings).',
    checks: [
      {
        id: 'ai.mistranslation',
        categoryId: 'ai',
        label: 'Mistranslations',
        description: 'Meaning errors that rule-based checks cannot detect.',
        defaultEnabled: true,
        defaultSeverity: 'error',
        requiresAi: true,
      },
      {
        id: 'ai.omissionsAdditions',
        categoryId: 'ai',
        label: 'Omissions & additions',
        description: 'Content missing from, or added to, the translation.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        requiresAi: true,
      },
      {
        id: 'ai.terminology',
        categoryId: 'ai',
        label: 'Contextual terminology',
        description: 'Terms that are inconsistent with the rest of the project in context.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        requiresAi: true,
      },
      {
        id: 'ai.suspicious',
        categoryId: 'ai',
        label: 'Suspicious translations',
        description: 'Negation flips, wrong entities or unnatural phrasing.',
        defaultEnabled: true,
        defaultSeverity: 'warning',
        requiresAi: true,
      },
      {
        id: 'ai.contextual',
        categoryId: 'ai',
        label: 'Contextual comparison',
        description: 'Compares each segment with its neighbours and the document context.',
        defaultEnabled: false,
        defaultSeverity: 'info',
        requiresAi: true,
      },
    ],
  },
];

const CHECKS_BY_ID = new Map<string, QaCheckDefinition>(
  CHECK_CATALOG.flatMap((category) => category.checks.map((check) => [check.id, check] as const)),
);

const CATEGORIES_BY_ID = new Map<QaCategoryId, QaCategoryDefinition>(CHECK_CATALOG.map((c) => [c.id, c]));

export const ALL_CHECKS: QaCheckDefinition[] = [...CHECKS_BY_ID.values()];

export function getCheck(checkId: string): QaCheckDefinition | undefined {
  return CHECKS_BY_ID.get(checkId);
}

export function getCategory(categoryId: QaCategoryId): QaCategoryDefinition | undefined {
  return CATEGORIES_BY_ID.get(categoryId);
}

export function categoryLabel(categoryId: QaCategoryId): string {
  return CATEGORIES_BY_ID.get(categoryId)?.label ?? categoryId;
}

/** Short labels for dense table cells. */
const SHORT_CATEGORY_LABELS: Record<QaCategoryId, string> = {
  spacing: 'Spacing',
  numbers: 'Number',
  punctuation: 'Punctuation',
  tags: 'HTML tag',
  specialCharacters: 'Special char',
  placeholders: 'Placeholder',
  capitalization: 'Capitalization',
  repeatedWords: 'Repeated word',
  length: 'Length',
  untranslated: 'Untranslated',
  terminology: 'Terminology',
  consistency: 'Consistency',
  custom: 'Custom',
  ai: 'AI review',
};

export function shortCategoryLabel(categoryId: QaCategoryId): string {
  return SHORT_CATEGORY_LABELS[categoryId] ?? categoryId;
}

/**
 * A finding or check outcome saved before its check moved to another category (TM and consistency checks: from
 * Terminology to Consistency in 0.21.2), shown under the category the check has now. Nothing stored is rewritten.
 */
export function withCurrentCategory<T extends { checkId: string; categoryId: QaCategoryId }>(item: T): T {
  const now = CHECKS_BY_ID.get(item.checkId)?.categoryId;
  return now && now !== item.categoryId ? { ...item, categoryId: now } : item;
}

/** A run saved before such a move: its checks and its findings per category as they are counted now (per check). */
export function runWithCurrentCategories(run: QaRun): QaRun {
  const moved = run.checks.filter((c) => withCurrentCategory(c) !== c);
  if (moved.length === 0) return run;
  const byCategory = { ...run.summary.byCategory };
  for (const check of moved) {
    const now = CHECKS_BY_ID.get(check.checkId)!.categoryId;
    const left = (byCategory[check.categoryId] ?? 0) - check.issues;
    if (left > 0) byCategory[check.categoryId] = left;
    else delete byCategory[check.categoryId];
    if (check.issues > 0) byCategory[now] = (byCategory[now] ?? 0) + check.issues;
  }
  return { ...run, checks: run.checks.map(withCurrentCategory), summary: { ...run.summary, byCategory } };
}

/** Custom rules are addressed as checks with the id "custom.<ruleId>". */
export function customCheckId(ruleId: string): string {
  return `custom.${ruleId}`;
}

export function isCustomCheckId(checkId: string): boolean {
  return checkId.startsWith('custom.');
}
