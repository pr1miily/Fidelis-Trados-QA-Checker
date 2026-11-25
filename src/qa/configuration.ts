import type {
  CheckSetting,
  CustomCheckRule,
  QaCategoryId,
  QaConfiguration,
  QaScope,
  Severity,
} from '../models';
import { ALL_CHECKS, CHECK_CATALOG, customCheckId, getCheck, isCustomCheckId } from './checkCatalog';

export const DEFAULT_SCOPE: QaScope = {
  segmentStatuses: ['draft', 'translated', 'translationRejected', 'translationApproved', 'signOffRejected', 'signedOff', 'notTranslated'],
  includeLockedSegments: false,
  skipRepetitions: false,
  skipExactMatches: false,
  targetLanguages: [],
};

export function defaultCheckSetting(checkId: string): CheckSetting {
  const check = getCheck(checkId);
  const options: CheckSetting['options'] = {};
  for (const option of check?.options ?? []) options[option.id] = option.defaultValue;
  return {
    enabled: check?.defaultEnabled ?? false,
    severity: check?.defaultSeverity ?? 'warning',
    options,
  };
}

/** Factory defaults for every check in the catalog. Custom rules are client-specific, so none by default. */
export function createDefaultConfiguration(customRules: CustomCheckRule[] = []): QaConfiguration {
  const checks: Record<string, CheckSetting> = {};
  for (const check of ALL_CHECKS) checks[check.id] = defaultCheckSetting(check.id);
  return {
    checks,
    scope: structuredClone(DEFAULT_SCOPE),
    customRules: structuredClone(customRules),
  };
}

/** Fills in checks/options added to the catalog after a profile was saved. */
export function normalizeConfiguration(configuration: QaConfiguration): QaConfiguration {
  const next = structuredClone(configuration);
  for (const check of ALL_CHECKS) {
    const defaults = defaultCheckSetting(check.id);
    const current = next.checks[check.id];
    next.checks[check.id] = current
      ? { ...defaults, ...current, options: { ...defaults.options, ...current.options } }
      : defaults;
  }
  next.scope = { ...DEFAULT_SCOPE, ...next.scope };
  next.customRules = next.customRules ?? [];
  return next;
}

export function cloneConfiguration(configuration: QaConfiguration): QaConfiguration {
  return structuredClone(configuration);
}

export function configurationsEqual(a: QaConfiguration, b: QaConfiguration): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface EnabledCounts {
  enabled: number;
  total: number;
  /** Enabled checks that will actually run (AI checks need AI assistance). */
  runnable: number;
}

export function countEnabledChecks(configuration: QaConfiguration, aiEnabled: boolean): EnabledCounts {
  let enabled = 0;
  let runnable = 0;
  for (const check of ALL_CHECKS) {
    if (!configuration.checks[check.id]?.enabled) continue;
    enabled++;
    if (!check.requiresAi || aiEnabled) runnable++;
  }
  const customEnabled = configuration.customRules.filter((r) => r.enabled).length;
  return {
    enabled: enabled + customEnabled,
    total: ALL_CHECKS.length + configuration.customRules.length,
    runnable: runnable + customEnabled,
  };
}

export function countCategory(configuration: QaConfiguration, categoryId: QaCategoryId): { enabled: number; total: number } {
  if (categoryId === 'custom') {
    return {
      enabled: configuration.customRules.filter((r) => r.enabled).length,
      total: configuration.customRules.length,
    };
  }
  const category = CHECK_CATALOG.find((c) => c.id === categoryId);
  const checks = category?.checks ?? [];
  return {
    enabled: checks.filter((c) => configuration.checks[c.id]?.enabled).length,
    total: checks.length,
  };
}

export interface ActiveCheck {
  checkId: string;
  categoryId: QaCategoryId;
  label: string;
  severity: Severity;
}

/** Checks that a run with this configuration executes (including custom rules). */
export function activeChecks(configuration: QaConfiguration, aiEnabled: boolean): ActiveCheck[] {
  const result: ActiveCheck[] = [];
  for (const category of CHECK_CATALOG) {
    if (category.id === 'custom') {
      for (const rule of configuration.customRules) {
        if (rule.enabled) {
          result.push({ checkId: customCheckId(rule.id), categoryId: 'custom', label: rule.name, severity: rule.severity });
        }
      }
      continue;
    }
    for (const check of category.checks) {
      const setting = configuration.checks[check.id];
      if (!setting?.enabled) continue;
      if (check.requiresAi && !aiEnabled) continue;
      result.push({ checkId: check.id, categoryId: check.categoryId, label: check.label, severity: setting.severity });
    }
  }
  return result;
}

/** Human label for any check id, including custom rules ("custom.<id>"). */
export function checkLabel(checkId: string, customRules: CustomCheckRule[] = []): string {
  if (isCustomCheckId(checkId)) {
    const rule = customRules.find((r) => customCheckId(r.id) === checkId);
    return rule?.name ?? 'Custom rule';
  }
  return getCheck(checkId)?.label ?? checkId;
}

/** Sets enabled for every check (and custom rule) in the configuration. */
export function setAllChecks(configuration: QaConfiguration, enabled: boolean): QaConfiguration {
  const next = cloneConfiguration(configuration);
  for (const id of Object.keys(next.checks)) next.checks[id].enabled = enabled;
  next.customRules = next.customRules.map((rule) => ({ ...rule, enabled }));
  return next;
}

export function setCategoryChecks(configuration: QaConfiguration, categoryId: QaCategoryId, enabled: boolean): QaConfiguration {
  const next = cloneConfiguration(configuration);
  if (categoryId === 'custom') {
    next.customRules = next.customRules.map((rule) => ({ ...rule, enabled }));
    return next;
  }
  const category = CHECK_CATALOG.find((c) => c.id === categoryId);
  for (const check of category?.checks ?? []) next.checks[check.id].enabled = enabled;
  return next;
}
