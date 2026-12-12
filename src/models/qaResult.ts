import type { IsoDateString, Severity, TextRange } from './common';
import type { SegmentConfirmationLevel } from './project';
import type { QaCategoryId } from './qaConfig';

export type IssueStatus = 'open' | 'reviewed' | 'ignored';
export type IssueOrigin = 'rule' | 'ai';

export interface SegmentSnippet {
  segmentNumber: number;
  source: string;
  target: string;
}

export interface RelatedSegment {
  fileName: string;
  segmentNumber: number;
  source: string;
  target: string;
  /** Where the segment is, to open it (runs before 0.20.2 have no location). */
  fileId?: string;
  paragraphUnitId?: string;
  segmentId?: string;
}

/** What a workbook column is for: named by the project's Bilingual Excel settings, or found by its header. */
export type ExcelColumnRole = 'source' | 'target' | 'taskId' | 'category' | 'note' | 'lengthLimit' | 'comment' | 'newComment' | 'other';

/** A column of the source workbook, with its value in the segment's row. */
export interface SourceRowColumn {
  role: ExcelColumnRole;
  letter: string;
  /** Text of the header row above it, when the sheet has one. */
  header?: string;
  /** The Bilingual Excel setting that names it (e.g. LengthLimitationColumn); absent when it was found by its header. */
  setting?: string;
  value: string;
}

/** Where a segment comes from in the source workbook (Bilingual Excel files). */
export interface SourceRowRef {
  workbook: string;
  sheet?: string;
  row: number;
  sourceCell?: string;
  targetCell?: string;
  taskId?: string;
  category?: string;
  reviewNote?: string;
  lengthLimit?: number;
  /** The row's cells in the columns the project's settings name, and in those found by their header (runs before 0.20.2 have none). */
  columns?: SourceRowColumn[];
}

/** The TM match or termbase entry a TM or termbase finding was compared with. For the reviewer; never applied. */
export interface ResourceReference {
  kind: 'tm' | 'termbase';
  /** Name of the TM or termbase. */
  resource: string;
  /** TM: the match's source; termbase: the source term recognised in the segment. */
  source: string;
  /** TM: the match's target. */
  target?: string;
  /** TM: match score, 0–100. */
  score?: number;
  /** TM: a 100% match of the same source (its difference is verified; a fuzzy match's is to be checked). */
  exact?: boolean;
  /** Termbase: the entry's approved target terms, the ones marked forbidden, its definition. */
  terms?: string[];
  forbidden?: string[];
  definition?: string;
  /** Termbase: the entry's number (Bulk Termbase Correction follows this entry). */
  entryId?: number;
}

/** One QA finding. Read-only with respect to the project: nothing here is written back. */
export interface QaIssue {
  id: string;
  runId: string;
  fileId: string;
  fileName: string;
  targetLanguage: string;
  /** Segment number as shown in the Trados Studio editor. */
  segmentNumber: number;
  /** Segment id inside the .sdlxliff (mrk mid). */
  segmentId: string;
  paragraphUnitId: string;
  checkId: string;
  categoryId: QaCategoryId;
  severity: Severity;
  origin: IssueOrigin;
  /** Short title, e.g. "Number mismatch". */
  message: string;
  /** What exactly was detected. */
  detail: string;
  /** What the translation should do instead. */
  expected: string;
  source: string;
  target: string;
  /** The source without its tags, as the TM and termbases were searched for it (runs before 0.20.2 have none). */
  lookupSource?: string;
  /** The translation without its tags, as the TM check compared it with the TM targets. */
  lookupTarget?: string;
  sourceHighlights: TextRange[];
  targetHighlights: TextRange[];
  /** Suggested corrected target. Shown to the user only, never applied automatically. */
  suggestion?: string;
  segmentStatus: SegmentConfirmationLevel;
  /** TM / MT origin of the translation, e.g. "Fuzzy 92%", "Context match", "MT". */
  matchInfo?: string;
  locked: boolean;
  /** 0..1, AI findings only. */
  aiConfidence?: number;
  /** AI findings: who produced it, e.g. "DeepSeek · API key · deepseek-flash". */
  aiModel?: string;
  status: IssueStatus;
  statusChangedAt?: IsoDateString;
  ignoredByRuleId?: string;
  note?: string;
  /** Set when a re-check after an edit no longer finds it: kept as Reviewed so the edit shows, not counted in the run totals. */
  fixedAt?: IsoDateString;
  /** Found by a re-check after an edit, not by the run: shown as new. */
  addedAt?: IsoDateString;
  context?: { previous?: SegmentSnippet; next?: SegmentSnippet };
  relatedSegments?: RelatedSegment[];
  /** TM and termbase findings: the match or entry compared with. */
  reference?: ResourceReference;
  /** Marked by the linguist as not an error (ignored, the feedback kept): the false-positive record. */
  falsePositiveId?: string;
  /** Source workbook row of the segment (live data). */
  sourceRef?: SourceRowRef;
  /** Trados comments attached to the segment (e.g. placeholder notes from the client). */
  comments?: string[];
}

export type FileQaStatus = 'passed' | 'warnings' | 'failed';

export interface FileQaResult {
  fileId: string;
  fileName: string;
  filePath: string;
  targetLanguage: string;
  words: number;
  segments: number;
  issues: number;
  errors: number;
  warnings: number;
  infos: number;
  status: FileQaStatus;
  /** SHA-256 of the bilingual file as the run read it: a later difference means the file changed since. */
  sha256?: string;
  /** Segments the run did not check (outside the QA scope: status, locked, matches, repetitions), as scopeKey. */
  outOfScope?: string[];
}

export interface CheckOutcome {
  checkId: string;
  categoryId: QaCategoryId;
  label: string;
  severity: Severity;
  issues: number;
  passed: boolean;
}

export interface QaRunSummary {
  filesChecked: number;
  segmentsChecked: number;
  wordsChecked: number;
  totalIssues: number;
  errors: number;
  warnings: number;
  infos: number;
  /** Findings suppressed by ignore rules (not included in the totals above). */
  ignoredByRules: number;
  checksRun: number;
  checksPassed: number;
  durationMs: number;
  byCategory: Partial<Record<QaCategoryId, number>>;
}

export type RunStatus = 'completed' | 'cancelled' | 'failed';

export interface QaRun {
  id: string;
  /** Sequential number per project ("Run #4"). */
  number: number;
  projectId: string;
  projectName: string;
  projectFilePath: string;
  sourceLanguage: string;
  targetLanguages: string[];
  profileId: string;
  profileName: string;
  startedAt: IsoDateString;
  completedAt: IsoDateString;
  status: RunStatus;
  aiAssisted: boolean;
  summary: QaRunSummary;
  files: FileQaResult[];
  checks: CheckOutcome[];
  /** Engine-specific data, opaque to the UI (the mock engine stores its generation recipe here). */
  engineMeta?: Record<string, unknown>;
  /** Set when only some of the project's files were checked (run on selected files). */
  fileScope?: { total: number };
  /** Files the run could not read: not checked, never counted as passed. */
  failedFiles?: { fileId: string; fileName: string; error: string }[];
  /** Segments whose translation was corrected through Fidelis after this run (one entry per segment). */
  corrections?: QaCorrection[];
  /** Findings of this run that re-checks or Fix with AI found resolved. */
  findingsResolved?: number;
  /** The last Update Main Translation Memories / Generate Target Translations run after this QA run. */
  batch?: { finishedAt: IsoDateString; startedAt?: IsoDateString; status: string; targetsCreated: string[]; targetsMissing: string[] };
}

export interface QaCorrection {
  fileId: string;
  fileName: string;
  paragraphUnitId: string;
  segmentId: string;
  /** Edited in Fidelis, or corrected with Fix with AI. */
  by: 'edit' | 'ai';
  at: IsoDateString;
  /** The user's edit was saved: the segment counts as reviewed (findings found later still show as open). */
  reviewedAt?: IsoDateString;
}

/** Compact run reference used in lists. */
export interface RunDigest {
  runId: string;
  runNumber: number;
  completedAt: IsoDateString;
  totalIssues: number;
  errors: number;
  warnings: number;
  status: RunStatus;
}
