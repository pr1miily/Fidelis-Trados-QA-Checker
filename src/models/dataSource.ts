import type { IsoDateString } from './common';

/** One local data folder ("Reference Files" or "Settings & Templates"). */
export interface DataFolderInfo {
  id: 'reference' | 'settings';
  label: string;
  path: string;
  exists: boolean;
  fileCount: number;
  totalBytes: number;
}

export interface ReferenceFilesSummary {
  projects: number;
  workbooks: number;
  bilingualFiles: number;
  reports: number;
  packages: number;
  /** Files that are listed but not used, with the reason (e.g. Excel lock files). */
  skipped: { name: string; reason: string }[];
}

/** QA Checker settings found in a template, summarized for display. */
export interface TradosQaSettingsSummary {
  present: boolean;
  enabledChecks: number;
  regexRules: number;
  wrongWordPairs: number;
  /** Plain-language notes, e.g. "French spacing before : ; ! ?". */
  highlights: string[];
}

export interface ProjectTemplateSummary {
  id: string;
  name: string;
  path: string;
  /** Folder-based workflow: "TEP", "MTPE", "PRF"... */
  workflow: string;
  version?: number;
  /** Superseded versions kept in an "_old" folder. */
  archived: boolean;
  sourceLanguage: string;
  targetLanguages: string[];
  translationMemories: string[];
  machineTranslation: string[];
  termbases: string[];
  qa: TradosQaSettingsSummary;
  /** Names of projects in "Reference Files" created from this template. */
  usedBy: string[];
  sizeBytes: number;
  modifiedAt: IsoDateString;
}

export interface FileTypeSettingsSummary {
  name: string;
  path: string;
  fileType: string;
  workflow: string;
  sourceColumn?: string;
  targetColumn?: string;
  commentColumns: string[];
  /** Embedded content rules: patterns protected as tags or placeholders. */
  embeddedRules: { kind: 'placeholder' | 'tagPair'; pattern: string }[];
}

export interface DataSourceOverview {
  /** How the files are accessed: dev server (browser preview) or the Trados Studio plugin. */
  access: 'dev-server' | 'trados';
  scannedAt: IsoDateString;
  folders: DataFolderInfo[];
  reference: ReferenceFilesSummary;
  templates: ProjectTemplateSummary[];
  fileTypeSettings: FileTypeSettingsSummary[];
}
