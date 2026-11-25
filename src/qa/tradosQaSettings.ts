import type { CustomCheckRule, QaConfiguration, Severity, TradosQaSettingsSummary, TradosRuleCondition } from '../models';
import { child, textContent } from '../data/xml';
import { settingNumber, settingObject, settingText, type SettingsGroup } from '../data/tradosProject';
import { escapeRegex } from './engine/text';
import { createDefaultConfiguration } from './configuration';

/**
 * Converts the QA settings stored in a Trados project or template (QA Checker,
 * Tag Verifier, Terminology Verifier) into a Fidelis configuration.
 *
 * Source of truth: Trados Studio 2024 (18.1.4.6694), Sdl.Verification.QAChecker.dll.
 * - Setting ids and defaults come from its settings classes (Settings/*Settings.cs):
 *   a value that the project does not store is what the QA Checker uses by default.
 * - Severities are stored as integers and converted by QAHelper.GetSeverity(int):
 *   0 = Error, 1 = Warning, 2 = Note, 3 = Unspecified, anything else = Error.
 * - Lists are stored as <id>Count plus <id>0..<id>N (CustomObservableList).
 * Checks that Trados does not have (e.g. missing spaces, untranslated words) keep Fidelis's defaults.
 */

/** QAHelper.GetSeverity: 0 Error, 1 Warning, 2 Note. Unspecified (3) is shown as a note. */
export function tradosSeverity(value: number): Severity {
  if (value === 1) return 'warning';
  if (value === 2 || value === 3) return 'info';
  return 'error';
}

/** Defaults of Sdl.Verification.QAChecker 18.1.4.6694 for the settings Fidelis maps. */
const QA_CHECKER_DEFAULTS: Record<string, boolean | number | string> = {
  // SegmentVerificationSettings
  CheckUntranslatedSegments: true,
  CheckUntranslatedSeverity: 0,
  CheckIdenticalSegments: false,
  IdenticalSegmentsIgnoreTags: false,
  IdenticalSegmentsIgnoreCase: false,
  CheckIdenticalSegmentsSeverity: 1,
  CheckTargetShorter: false,
  CheckTargetLonger: false,
  ShorterByValue: 50,
  LongerByValue: 50,
  MinimalWordCountValue: 2,
  CheckTargetShorterSeverity: 1,
  CheckTargetLongerSeverity: 2,
  CheckForbiddenChar: false,
  ForbiddenCharsValue: '',
  ForbiddenCharsSeverity: 0,
  // PunctuationSettings
  CheckPunctuationDifferences: false,
  CheckPunctuationSpace: false,
  PunctuationSpaceCharsValue: ':!?;',
  PunctuationSpacesFrench: false,
  CheckMultipleSpaces: false,
  CheckMultipleDots: false,
  Ignore3Dots: false,
  ExtraEndSpace: false,
  CheckInitialCaps: false,
  CheckGlobalCaps: false,
  CheckBrackets: false,
  CheckPunctuationDiffSeverity: 1,
  CheckPunctuationSpaceSeverity: 1,
  CheckMultipleSpaceSeverity: 2,
  CheckMultipleDotSeverity: 2,
  CheckExtraEndSpaceSeverity: 1,
  CheckInitialCapsSeverity: 1,
  CheckGlobalCapsSeverity: 1,
  CheckBracketsSeverity: 1,
  // NumbersSettings
  CheckNumbers: false,
  CheckTimes: false,
  CheckDates: false,
  CheckMeasurements: false,
  SeverityCheckNumbers: 0,
  SeverityCheckTimes: 0,
  SeverityCheckDates: 0,
  SeverityCheckMeasurements: 0,
  // InconsistenciesSettings ("RepeatedWordsNumbers" is the IgnoreNumbers option)
  CheckInconsistencies: false,
  InconsistenciesIgnoreCase: false,
  InconsistenciesIgnoreTags: false,
  CheckInconsistenciesSeverity: 1,
  CheckRepeatedWords: false,
  RepeatedWordsNumbers: false,
  RepeatedWordsIgnoreCase: false,
  CheckRepeatedWordSeverity: 1,
  // RegExSettings, WordListSettings, TrademarkSettings
  CheckRegEx: false,
  RegExSeverity: 1,
  CheckWordList: false,
  WordListIgnoreCase: false,
  WordListWholeWord: false,
  CheckWordListSeverity: 1,
  CheckTrademarks: false,
  CheckTradeMarksSeverity: 0,
  // LengthVerificationSettings
  CheckLengthLimitation: true,
  CheckAbsoluteLength: false,
  AbsoluteCharCountValue: 50,
  CheckFilterLengthLimit: true,
  LengthLimitationSeverity: 0,
  // ExclusionsSettings
  ExcludePerfectMatchSegments: true,
  ExcludeExactMatches: false,
  ExcludeRepetition: false,
  ExcludeConfirmed: false,
  ExcludeLocked: true,
};

/** Trados conditions Fidelis evaluates; grouped conditions are imported switched off. */
const CONDITIONS: Record<string, { condition: CustomCheckRule['condition']; trados: TradosRuleCondition }> = {
  TargetAndSource: { condition: 'targetMatches', trados: 'TargetAndSource' },
  TargetNotSource: { condition: 'targetMatches', trados: 'TargetNotSource' },
  SourceNotTarget: { condition: 'targetDoesNotMatch', trados: 'SourceNotTarget' },
  SourceOnly: { condition: 'targetMatches', trados: 'SourceOnly' },
  TargetOnly: { condition: 'targetMatches', trados: 'TargetOnly' },
  DifferentCount: { condition: 'targetMatches', trados: 'DifferentCount' },
};

export interface TradosQaGroups {
  qa?: SettingsGroup;
  tagVerifier?: SettingsGroup;
  termVerifier?: SettingsGroup;
}

export interface TradosQaMapping {
  configuration: QaConfiguration;
  summary: TradosQaSettingsSummary;
}

/** Stored value, else the QA Checker default. */
function reader(group: SettingsGroup) {
  const raw = (id: string) => settingText(group, id);
  return {
    bool(id: string): boolean {
      const value = raw(id);
      return value === undefined ? Boolean(QA_CHECKER_DEFAULTS[id]) : value.toLowerCase() === 'true';
    },
    num(id: string): number {
      return settingNumber(group, id) ?? Number(QA_CHECKER_DEFAULTS[id] ?? 0);
    },
    text(id: string): string {
      return raw(id) ?? String(QA_CHECKER_DEFAULTS[id] ?? '');
    },
    severity(id: string): Severity {
      return tradosSeverity(settingNumber(group, id) ?? Number(QA_CHECKER_DEFAULTS[id] ?? 0));
    },
    /** <id>0..<id>N (the stored <id>Count is a hint; missing items are skipped). */
    items(id: string): ReturnType<typeof settingObject>[] {
      const count = settingNumber(group, `${id}Count`) ?? 0;
      const found: ReturnType<typeof settingObject>[] = [];
      for (let i = 0; i < Math.max(count, 1000) && (i < count || group.settings.has(`${id}${i}`)); i++) {
        const item = settingObject(group, `${id}${i}`);
        if (item) found.push(item);
      }
      return found;
    },
    textItems(id: string): string[] {
      const count = settingNumber(group, `${id}Count`);
      const values: string[] = [];
      for (let i = 0; count === undefined ? group.settings.has(`${id}${i}`) : i < count; i++) {
        const value = settingText(group, `${id}${i}`);
        if (value) values.push(value);
      }
      return values;
    },
  };
}

const RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const mostSevere = (...levels: Severity[]) => levels.sort((a, b) => RANK[a] - RANK[b])[0];

export function configurationFromTrados(groups: TradosQaGroups, idPrefix: string): TradosQaMapping {
  const config = createDefaultConfiguration();
  const highlights: string[] = [];
  const { qa, tagVerifier, termVerifier } = groups;

  const set = (checkIds: string[], enabled: boolean, level?: Severity) => {
    for (const id of checkIds) {
      config.checks[id].enabled = enabled;
      if (level) config.checks[id].severity = level;
    }
  };

  if (qa) {
    const s = reader(qa);
    const qaEnabled = settingText(qa, 'Enabled')?.toLowerCase() !== 'false';
    if (!qaEnabled) highlights.push('QA Checker is turned off in this project');
    const on = (id: string) => qaEnabled && s.bool(id);

    // Segment verification
    set(['untranslated.empty'], on('CheckUntranslatedSegments'), s.severity('CheckUntranslatedSeverity'));
    set(['untranslated.identical'], on('CheckIdenticalSegments'), s.severity('CheckIdenticalSegmentsSeverity'));
    config.checks['untranslated.identical'].options.ignoreCase = s.bool('IdenticalSegmentsIgnoreCase');

    const shorter = on('CheckTargetShorter');
    const longer = on('CheckTargetLonger');
    const lengthLevels = [shorter && s.severity('CheckTargetShorterSeverity'), longer && s.severity('CheckTargetLongerSeverity')].filter((l): l is Severity => Boolean(l));
    set(['length.deviation'], shorter || longer, lengthLevels.length > 0 ? mostSevere(...lengthLevels) : undefined);
    Object.assign(config.checks['length.deviation'].options, {
      flagShorter: shorter,
      flagLonger: longer,
      maxShorterPercent: s.num('ShorterByValue'),
      maxLongerPercent: s.num('LongerByValue'),
      minSourceWords: s.num('MinimalWordCountValue'),
    });

    // Punctuation and spacing
    set(['spacing.doubleSpaces'], on('CheckMultipleSpaces'), s.severity('CheckMultipleSpaceSeverity'));
    set(['spacing.leadingTrailing'], on('ExtraEndSpace'), s.severity('CheckExtraEndSpaceSeverity'));
    const punctuationSpace = on('CheckPunctuationSpace');
    const french = s.bool('PunctuationSpacesFrench');
    set(['spacing.beforePunctuation'], punctuationSpace, s.severity('CheckPunctuationSpaceSeverity'));
    config.checks['spacing.beforePunctuation'].options.frenchTypography = french;
    config.checks['spacing.beforePunctuation'].options.characters = s.text('PunctuationSpaceCharsValue');
    // The QA Checker accepts any space character before French double punctuation (ProcessorPunctuation).
    config.checks['spacing.beforePunctuation'].options.nbspType = 'any';
    if (punctuationSpace) highlights.push(french ? 'French spacing before : ; ! ?' : `No space before ${s.text('PunctuationSpaceCharsValue')}`);

    const punctuation = on('CheckPunctuationDifferences');
    const dots = on('CheckMultipleDots');
    set(['punctuation.missing', 'punctuation.mismatch'], punctuation, s.severity('CheckPunctuationDiffSeverity'));
    set(['punctuation.extra'], punctuation || dots, punctuation ? s.severity('CheckPunctuationDiffSeverity') : s.severity('CheckMultipleDotSeverity'));
    config.checks['punctuation.extra'].options.multipleDots = dots;
    config.checks['punctuation.extra'].options.ignoreEllipsis = s.bool('Ignore3Dots');
    set(['punctuation.brackets'], on('CheckBrackets'), s.severity('CheckBracketsSeverity'));
    set(['capitalization.initial'], on('CheckInitialCaps'), s.severity('CheckInitialCapsSeverity'));
    set(['capitalization.uppercase'], on('CheckGlobalCaps'), s.severity('CheckGlobalCapsSeverity'));

    // Numbers, times, dates and measurements are one Fidelis category.
    const numberChecks = (['CheckNumbers', 'CheckTimes', 'CheckDates', 'CheckMeasurements'] as const).filter((id) => on(id));
    const numberLevel = numberChecks.length > 0 ? mostSevere(...numberChecks.map((id) => s.severity(id === 'CheckNumbers' ? 'SeverityCheckNumbers' : `Severity${id}`))) : undefined;
    set(['numbers.missing', 'numbers.changed', 'numbers.formatting'], numberChecks.length > 0, numberLevel);
    if (numberLevel) highlights.push(`Numbers, dates and times as ${numberLevel === 'info' ? 'notes' : `${numberLevel}s`}`);

    // Inconsistencies and repeated words
    set(['terminology.inconsistentTarget'], on('CheckInconsistencies'), s.severity('CheckInconsistenciesSeverity'));
    config.checks['terminology.inconsistentTarget'].options.ignoreCase = s.bool('InconsistenciesIgnoreCase');
    config.checks['terminology.inconsistentTarget'].options.ignoreTags = s.bool('InconsistenciesIgnoreTags');
    set(['repeatedWords.repeated'], on('CheckRepeatedWords'), s.severity('CheckRepeatedWordSeverity'));
    config.checks['repeatedWords.repeated'].options.ignoreNumbers = s.bool('RepeatedWordsNumbers');
    config.checks['repeatedWords.repeated'].options.ignoreCase = s.bool('RepeatedWordsIgnoreCase');

    // Length limits: file type limits (the workbook's Length Limit column) and the absolute length.
    const lengthLimits = on('CheckLengthLimitation');
    const absolute = s.bool('CheckAbsoluteLength');
    set(['length.maxCharacters'], lengthLimits && (s.bool('CheckFilterLengthLimit') || absolute), s.severity('LengthLimitationSeverity'));
    Object.assign(config.checks['length.maxCharacters'].options, {
      useWorkbookLimits: s.bool('CheckFilterLengthLimit'),
      useProfileLimit: absolute,
      limit: s.num('AbsoluteCharCountValue'),
    });

    // Trademarks
    const trademarks = s.textItems('TrademarksSymbols');
    set(['specialCharacters.missing'], on('CheckTrademarks'), s.severity('CheckTradeMarksSeverity'));
    if (trademarks.length > 0) config.checks['specialCharacters.missing'].options.symbols = trademarks.join(', ');
    if (on('CheckTrademarks')) highlights.push(`Trademark symbols ${trademarks.join(' ')}`);

    // Regular-expression rules
    const regexOn = on('CheckRegEx');
    const regexLevel = s.severity('RegExSeverity');
    let regexCount = 0;
    s.items('RegExRules').forEach((rule, i) => {
      const field = (name: string) => textContent(child(rule, name)).trim();
      const conditionName = field('RuleCondition');
      const mapped = CONDITIONS[conditionName];
      const description = field('Description').replace(/\s+$/, '') || `Regular-expression rule ${i + 1}`;
      config.customRules.push({
        id: `${idPrefix}-regex-${i}`,
        name: description.replace(/\.$/, ''),
        description: `Trados QA Checker rule, condition “${conditionName || 'unknown'}”.${mapped ? '' : ' This condition is not supported yet, so the rule is off.'}${regexOn ? '' : ' Regular-expression checks are turned off in this project.'}`,
        enabled: regexOn && Boolean(mapped),
        severity: regexLevel,
        matchMode: 'regex',
        caseSensitive: field('IgnoreCase') !== 'true',
        // The QA Checker ignores the source pattern of TargetOnly rules and the target pattern of SourceOnly rules.
        sourcePattern: mapped?.trados === 'TargetOnly' ? '' : field('RegExSource'),
        targetPattern: mapped?.trados === 'SourceOnly' ? '' : field('RegExTarget'),
        condition: mapped?.condition ?? 'targetMatches',
        tradosCondition: mapped?.trados,
        targetLanguages: [],
      });
      regexCount++;
    });
    if (regexCount > 0) highlights.push(`${regexCount} regular-expression rule${regexCount === 1 ? '' : 's'}${regexOn ? '' : ' (turned off)'}`);

    // Word list: wrong word -> correct word
    const wordsOn = on('CheckWordList');
    let pairCount = 0;
    s.items('WrongWordPairs').forEach((pair, i) => {
      const wrong = textContent(child(pair, 'WrongWord')).trim();
      const correct = textContent(child(pair, 'CorrectWord')).trim();
      if (!wrong) return;
      config.customRules.push({
        id: `${idPrefix}-word-${i}`,
        name: correct ? `Use “${correct}”, not “${wrong}”` : `Avoid “${wrong}”`,
        description: `Trados QA Checker word list.${wordsOn ? '' : ' The word list check is turned off in this project.'}`,
        enabled: wordsOn,
        severity: s.severity('CheckWordListSeverity'),
        matchMode: s.bool('WordListWholeWord') ? 'wholeWord' : 'text',
        caseSensitive: !s.bool('WordListIgnoreCase'),
        sourcePattern: '',
        targetPattern: wrong,
        condition: 'targetMatches',
        targetLanguages: [],
      });
      pairCount++;
    });
    if (pairCount > 0) highlights.push(`${pairCount} wrong word pair${pairCount === 1 ? '' : 's'}${wordsOn ? '' : ' (turned off)'}`);

    const forbidden = s.text('ForbiddenCharsValue');
    if (on('CheckForbiddenChar') && forbidden) {
      config.customRules.push({
        id: `${idPrefix}-forbidden`,
        name: `Forbidden characters ${forbidden}`,
        description: 'Trados QA Checker forbidden characters.',
        enabled: true,
        severity: s.severity('ForbiddenCharsSeverity'),
        matchMode: 'regex',
        caseSensitive: true,
        sourcePattern: '',
        targetPattern: `[${[...forbidden].map(escapeRegex).join('')}]`,
        condition: 'targetMatches',
        targetLanguages: [],
      });
      highlights.push(`Forbidden characters ${forbidden}`);
    }

    // Exclusions -> QA scope
    config.scope.includeLockedSegments = !s.bool('ExcludeLocked');
    config.scope.skipExactMatches = s.bool('ExcludeExactMatches');
    config.scope.skipPerfectMatches = s.bool('ExcludePerfectMatchSegments');
    config.scope.skipRepetitions = s.bool('ExcludeRepetition');
    if (s.bool('ExcludeConfirmed')) {
      config.scope.segmentStatuses = config.scope.segmentStatuses.filter((l) => l !== 'translated' && l !== 'translationApproved' && l !== 'signedOff');
    }
  }

  if (tagVerifier && settingText(tagVerifier, 'Enabled')?.toLowerCase() !== 'false') {
    set(['tags.missing', 'tags.extra', 'tags.order', 'placeholders.missing', 'placeholders.modified'], true);
    // Trados' defaults when not stored: added and deleted tags checked, formatting tags ignored.
    const off = (id: string) => settingText(tagVerifier, id)?.toLowerCase() === 'false';
    if (off('CheckForDeletedTags')) set(['tags.missing'], false);
    if (off('CheckForAddedTags')) set(['tags.extra'], false);
    for (const id of ['tags.missing', 'tags.extra', 'tags.order']) config.checks[id].options.ignoreFormatting = !off('IgnoreFormattingTags');
    highlights.push('Tag verification');
  }
  if (termVerifier && settingText(termVerifier, 'Enabled')?.toLowerCase() !== 'false') {
    set(['terminology.termbase'], true);
  }

  const enabledChecks = Object.values(config.checks).filter((c) => c.enabled).length;
  return {
    configuration: config,
    summary: {
      present: Boolean(qa || tagVerifier || termVerifier),
      enabledChecks,
      regexRules: config.customRules.filter((r) => r.id.includes('-regex-')).length,
      wrongWordPairs: config.customRules.filter((r) => r.id.includes('-word-')).length,
      highlights,
    },
  };
}
