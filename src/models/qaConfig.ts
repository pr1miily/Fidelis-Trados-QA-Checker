import type { IsoDateString, Severity } from './common';
import type { SegmentConfirmationLevel } from './project';

export type QaCategoryId =
  | 'spacing'
  | 'numbers'
  | 'punctuation'
  | 'tags'
  | 'specialCharacters'
  | 'placeholders'
  | 'capitalization'
  | 'repeatedWords'
  | 'length'
  | 'untranslated'
  /** Termbases (TB): approved and forbidden terms. */
  | 'terminology'
  /** Translation memories (TM) and repeated segments of the project: consistent translation. */
  | 'consistency'
  | 'custom'
  | 'ai';

export type CheckOptionValue = string | number | boolean;

/** A tunable parameter of a check (threshold, toggle, pattern list...). */
export interface CheckOptionDefinition {
  id: string;
  label: string;
  kind: 'number' | 'boolean' | 'text' | 'select';
  defaultValue: CheckOptionValue;
  unit?: string;
  min?: number;
  max?: number;
  choices?: { value: string; label: string }[];
  help?: string;
}

/** Static definition of one QA check. The engine and the UI share this catalog. */
export interface QaCheckDefinition {
  id: string;
  categoryId: QaCategoryId;
  label: string;
  description: string;
  defaultEnabled: boolean;
  defaultSeverity: Severity;
  options?: CheckOptionDefinition[];
  /** True when the check runs in the AI layer and needs AI assistance enabled. */
  requiresAi?: boolean;
  example?: { source: string; target: string };
}

export interface QaCategoryDefinition {
  id: QaCategoryId;
  label: string;
  description: string;
  checks: QaCheckDefinition[];
}

/** User setting for one check inside a configuration / profile. */
export interface CheckSetting {
  enabled: boolean;
  severity: Severity;
  options: Record<string, CheckOptionValue>;
}

export type CustomRuleMatchMode = 'text' | 'wholeWord' | 'regex';

/**
 * A user-defined check. When the source matches `sourcePattern` (or always, if it
 * is empty) the segment is flagged if the target matches / does not match
 * `targetPattern`.
 */
export interface CustomCheckRule {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  severity: Severity;
  matchMode: CustomRuleMatchMode;
  caseSensitive: boolean;
  sourcePattern: string;
  targetPattern: string;
  condition: 'targetMatches' | 'targetDoesNotMatch';
  /** Empty list = all target languages. */
  targetLanguages: string[];
  /**
   * Rules imported from a Trados QA Checker profile keep Trados' own condition and are
   * evaluated exactly like Trados (match counts on segment text without tags).
   */
  tradosCondition?: TradosRuleCondition;
}

/** Regular-expression rule conditions of the Trados QA Checker (RegExConditionTypes). */
export type TradosRuleCondition = 'TargetAndSource' | 'TargetNotSource' | 'SourceNotTarget' | 'SourceOnly' | 'TargetOnly' | 'DifferentCount';

/** Which segments the QA run looks at. */
export interface QaScope {
  segmentStatuses: SegmentConfirmationLevel[];
  includeLockedSegments: boolean;
  skipRepetitions: boolean;
  skipExactMatches: boolean;
  /** Skip segments translated by PerfectMatch (Trados "Exclude PerfectMatch units"). */
  skipPerfectMatches?: boolean;
  /** Empty list = all target languages in the project. */
  targetLanguages: string[];
}

export interface QaConfiguration {
  /** Keyed by check id, e.g. "numbers.changed". */
  checks: Record<string, CheckSetting>;
  scope: QaScope;
  customRules: CustomCheckRule[];
}

export interface QaProfile {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
  configuration: QaConfiguration;
}

export type IgnoreRuleKind = 'exactSegment' | 'targetContains' | 'file' | 'project';

/** Suppresses future (and current) findings of one check under a condition. */
export interface IgnoreRule {
  id: string;
  kind: IgnoreRuleKind;
  checkId: string;
  /** exactSegment: source and target text of the segment. */
  source?: string;
  target?: string;
  /** targetContains: text that, when present in the target, suppresses the check. */
  text?: string;
  /** file: bilingual file name. */
  fileName?: string;
  /** project scope (also recorded for the other kinds, for display). */
  projectId?: string;
  projectName?: string;
  note?: string;
  createdAt: IsoDateString;
}
