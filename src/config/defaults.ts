import type { AiSettings, AppSettings } from '../models';
import { PROJECT_PROFILE_ID } from '../qa/builtInProfiles';

/** Factory defaults shared by the UI (initial state) and every service implementation. */

export function defaultAppSettings(): AppSettings {
  return {
    openLastProjectOnStartup: true,
    defaultProfileId: PROJECT_PROFILE_ID,
    profileSettingVersion: 2,
    confirmBeforeIgnore: false,
    languageDisplay: 'code',
    theme: 'martell-dark',
    tableDensity: 'comfortable',
    autoAdvanceAfterReview: true,
    showWhitespace: false,
    tmLookup: false,
    termLookup: false,
    defaultReportFormat: 'xlsx',
    // Environment variables are expanded by the Trados plug-in when a report is saved.
    defaultReportFolder: '%USERPROFILE%\\Documents\\Fidelis Reports',
    sidebarCollapsed: false,
    mockRunSpeed: 'realistic',
    historyKeepRuns: 50,
    historyKeepDays: 0,
  };
}

export function defaultAiSettings(): AiSettings {
  return {
    enabled: false,
    provider: 'anthropic',
    // No model is assumed: AI Settings lists the models the provider offers to the key.
    model: '',
    endpoint: '',
    apiKeyHint: null,
    method: 'apiKey',
    fallbackToApiKey: false,
    models: {},
    reasoning: '',
    connections: {},
    approvedProviders: [],
    segmentsToSend: 'flaggedOnly',
    includeContext: true,
    batchSize: 25,
    features: {
      contextualComparison: false,
      mistranslation: true,
      omissionsAdditions: true,
      terminology: true,
      suspicious: true,
      explanations: true,
      suggestions: true,
    },
    limits: {
      requestTimeoutSeconds: 300,
      maxSegmentsPerRun: 2000,
      monthlyTokenBudget: 2_000_000,
      maxRequestsPerMinute: 60,
      stopWhenBudgetReached: true,
    },
  };
}
