import type { IsoDateString } from './common';

export type ReportFormat = 'xlsx' | 'csv' | 'html' | 'pdf';

export interface ReportOptions {
  includeSummary: boolean;
  includeFileBreakdown: boolean;
  includeIssueList: boolean;
  includeSourceTarget: boolean;
  includeSuggestions: boolean;
  includeNotes: boolean;
  /** Which issues to include, by review status. */
  statuses: 'all' | 'open' | 'excludeIgnored';
}

export interface ReportRequest {
  runId: string;
  format: ReportFormat;
  fileName: string;
  outputFolder: string;
  options: ReportOptions;
}

export interface ReportRecord {
  id: string;
  runId: string;
  runNumber: number;
  projectName: string;
  format: ReportFormat;
  fileName: string;
  outputPath: string;
  /** The file was written to outputPath (inside Trados). Otherwise it is downloaded on request. */
  saved?: boolean;
  createdAt: IsoDateString;
  sizeBytes: number;
  issueCount: number;
  options: ReportOptions;
}
