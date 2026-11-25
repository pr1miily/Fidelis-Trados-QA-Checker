import type { CustomCheckRule, QaConfiguration, QaProfile } from '../models';
import { ALL_CHECKS } from './checkCatalog';
import { createDefaultConfiguration } from './configuration';

const BUILT_IN_DATE = '2026-09-01T08:00:00.000Z';

export const DEFAULT_PROFILE_ID = 'builtin-default';
/** Default QA profile setting: each project's own Trados QA settings (Default when the project has none). */
export const PROJECT_PROFILE_ID = 'project';
/** Profiles built from a Trados project's QA settings (localProjectService.tradosProfileId). */
export const isTradosProfileId = (id: string) => id.startsWith('trados-');

/**
 * Profiles that ship with the app. They can be loaded and copied but not overwritten.
 * `customRules`: rules to include in every built-in profile (none by default).
 */
export function createBuiltInProfiles(customRules: CustomCheckRule[] = []): QaProfile[] {
  const withChecks = (configure: (config: QaConfiguration) => void): QaConfiguration => {
    const config = createDefaultConfiguration(customRules);
    configure(config);
    return config;
  };
  return [
    {
      id: DEFAULT_PROFILE_ID,
      name: 'Default',
      description: 'Balanced rule set for everyday QA of translated projects.',
      builtIn: true,
      createdAt: BUILT_IN_DATE,
      updatedAt: BUILT_IN_DATE,
      configuration: createDefaultConfiguration(customRules),
    },
    {
      id: 'builtin-full',
      name: 'Full QA (strict)',
      description: 'Every check enabled with tighter thresholds. Best before final delivery.',
      builtIn: true,
      createdAt: BUILT_IN_DATE,
      updatedAt: BUILT_IN_DATE,
      configuration: withChecks((config) => {
        for (const check of ALL_CHECKS) config.checks[check.id].enabled = true;
        config.checks['length.deviation'].options.maxLongerPercent = 40;
        config.checks['capitalization.initial'].severity = 'warning';
        config.checks['terminology.termbase'].severity = 'error';
        config.scope.includeLockedSegments = true;
      }),
    },
    {
      id: 'builtin-quick',
      name: 'Quick check: tags, numbers & placeholders',
      description: 'Only the checks that break files or builds. Runs in seconds.',
      builtIn: true,
      createdAt: BUILT_IN_DATE,
      updatedAt: BUILT_IN_DATE,
      configuration: withChecks((config) => {
        const keep = ['tags.', 'numbers.missing', 'numbers.changed', 'placeholders.', 'untranslated.empty', 'untranslated.identical'];
        for (const check of ALL_CHECKS) config.checks[check.id].enabled = keep.some((prefix) => check.id.startsWith(prefix));
        config.customRules = config.customRules.map((rule) => ({ ...rule, enabled: false }));
      }),
    },
    {
      id: 'builtin-ui',
      name: 'Software / UI strings',
      description: 'Strict placeholders and character limits for app and web strings.',
      builtIn: true,
      createdAt: BUILT_IN_DATE,
      updatedAt: BUILT_IN_DATE,
      configuration: withChecks((config) => {
        config.checks['length.maxCharacters'].enabled = true;
        config.checks['length.maxCharacters'].options.limit = 60;
        config.checks['length.deviation'].options.maxLongerPercent = 35;
        config.checks['length.deviation'].severity = 'warning';
        config.checks['capitalization.initial'].severity = 'warning';
        config.checks['punctuation.extra'].severity = 'error';
      }),
    },
  ];
}
