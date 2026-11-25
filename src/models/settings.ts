import type { ReportFormat } from './report';

export type MockRunSpeed = 'fast' | 'realistic' | 'slow';

export interface AppSettings {
  openLastProjectOnStartup: boolean;
  /** Applied whenever a project is opened: a profile id, or "project" (the project's own Trados QA settings). */
  defaultProfileId: string;
  /** 2: defaultProfileId follows the rule above (see LocalSettingsService). */
  profileSettingVersion?: number;
  confirmBeforeIgnore: boolean;
  languageDisplay: 'code' | 'name';
  /** Color theme id (ui/themes.ts). */
  theme: string;
  tableDensity: 'comfortable' | 'compact';
  autoAdvanceAfterReview: boolean;
  showWhitespace: boolean;
  /** Translation screen: TM panel for the selected segment (read-only lookups in the project's TMs, Trados only). */
  tmLookup: boolean;
  /** Translation screen: termbase panel for the selected segment (Trados only). */
  termLookup: boolean;
  defaultReportFormat: ReportFormat;
  defaultReportFolder: string;
  sidebarCollapsed: boolean;
  mockRunSpeed: MockRunSpeed;
  /** QA history: the runs kept per project (the newest; 0: all, within the storage limit). */
  historyKeepRuns: number;
  /** QA history: runs older than this many days are removed (0: no age limit). A project's latest run is always kept. */
  historyKeepDays: number;
}

/** Where the user left off; restored on the next start. */
export interface SessionState {
  lastProjectId?: string;
  activeProfileId?: string;
  /** Last viewed run per project. */
  lastRunByProject: Record<string, string>;
}
