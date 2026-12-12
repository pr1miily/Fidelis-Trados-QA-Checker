import type { TerminologyLookup } from '../qa/engine/terminology';
import type { TmLookup } from '../qa/engine/translationMemory';
import type { DiagnosticsTransport } from './diagnostics/logger';
import type { RecheckResult } from '../qa/recheck';
import type { QaFileInput } from '../qa/engine/types';
import type { BilingualExcelSettings, ConfiguredColumn } from '../data/tradosSettings';
import type { SourceRowColumn } from '../models';
import type {
  AiAccountStatus,
  AiAuthMethod,
  AiConnectionStatus,
  AiProviderId,
  AiModelInfo,
  AiConnectionTestResult,
  AiFeatureInfo,
  AiProviderInfo,
  AiSettings,
  AiUsageSnapshot,
  AppSettings,
  DataSourceOverview,
  IgnoreRule,
  IssueStatus,
  ProjectSummary,
  QaConfiguration,
  QaIssue,
  QaProfile,
  QaProgress,
  QaRun,
  QaRunHandle,
  QaRunRequest,
  ReportRecord,
  ReportRequest,
  SessionState,
  ProjectFile,
  SegmentConfirmationLevel,
  TradosProject,
} from '../models';
import type { TmBackupResult, TmBrowsePage, TmDeleteResult, TmDuplicates, TmEntry, TmExportFilter, TmExportResult, TmFieldChange, TmLanguagePair, TmSaveResult, TmSearchResult, TmSearchScope } from './trados/types';
import type { TermbaseDump, TermbaseEditorOutcome, TermbaseEntryBatch, TermbaseIndex, TermbaseEntryChange, TermbaseSyncEdit, TermbaseSyncResult, TradosBatchResult, TradosBatchTask, TradosEvent, TradosHostApi, TradosTermbase, TradosTermbaseEntry, TradosToken, TagInsert, TradosTrackedChange, TrackedChangeDecision } from './trados/types';

/**
 * Service contracts between the UI and the backend.
 *
 * The UI depends only on these interfaces. Today they are implemented by the
 * mock services in ./mock; the real implementation (Trados project reader,
 * QA engine, AI layer) replaces them in ./index.ts without UI changes.
 *
 * Every method is async so that a future implementation can live behind
 * the Trados bridge, a worker thread or a local service.
 */

/** Opens and lists Trados projects. Implementations must never write to project files. */
export interface ProjectService {
  listRecentProjects(): Promise<ProjectSummary[]>;
  /** Loads a .sdlproj (read-only) and adds it to the recent list. */
  openProject(projectFilePath: string): Promise<TradosProject>;
  getProject(projectId: string): Promise<TradosProject>;
  removeRecentProject(projectId: string): Promise<void>;
}

/** Runs QA checks. Must open project files read-only and never modify them. */
export interface QaEngine {
  readonly name: string;
  startRun(request: QaRunRequest, onProgress: (progress: QaProgress) => void): QaRunHandle;
  /** Re-checks segments of one file after they were edited and saved (local engine only). */
  recheckSegments?(request: RecheckRequest): Promise<RecheckResult>;
}

export interface RecheckRequest {
  project: TradosProject;
  run: QaRun;
  configuration: QaConfiguration;
  ignoreRules: IgnoreRule[];
  file: ProjectFile;
  segments: { paragraphUnitId: string; id: string }[];
}

export interface IssuePatch {
  status?: IssueStatus;
  note?: string;
  ignoredByRuleId?: string | null;
  falsePositiveId?: string | null;
}

/** Stores QA runs and the review state of their findings (separate from the project). */
export interface QaResultsRepository {
  listRuns(): Promise<QaRun[]>;
  getRun(runId: string): Promise<QaRun | null>;
  getIssues(runId: string): Promise<QaIssue[]>;
  saveRun(run: QaRun, issues: QaIssue[]): Promise<void>;
  updateIssues(runId: string, issueIds: string[], patch: IssuePatch): Promise<QaIssue[]>;
  /** Removes runs and their findings for good (QA history retention and cleanup). */
  deleteRuns(runIds: string[]): Promise<void>;
}

export interface QaProfileService {
  listProfiles(): Promise<QaProfile[]>;
  saveProfile(profile: QaProfile): Promise<QaProfile>;
  deleteProfile(profileId: string): Promise<void>;
}

export interface IgnoreRuleService {
  listRules(): Promise<IgnoreRule[]>;
  addRule(rule: Omit<IgnoreRule, 'id' | 'createdAt'>): Promise<IgnoreRule>;
  removeRule(ruleId: string): Promise<void>;
}

export interface AiService {
  listProviders(): AiProviderInfo[];
  listFeatures(): AiFeatureInfo[];
  getSettings(): Promise<AiSettings>;
  /**
   * Saves settings. `apiKey`: a new key to store, `null` to remove the stored key,
   * `undefined` to keep the current one. The key itself is never returned.
   */
  saveSettings(settings: AiSettings, apiKey?: string | null, keyFor?: AiProviderId): Promise<AiSettings>;
  testConnection(settings: AiSettings, apiKey?: string): Promise<AiConnectionTestResult>;
  getUsage(): Promise<AiUsageSnapshot>;
  /** True when AI requests can be sent from here (Trados plug-in). */
  readonly available?: boolean;
  /** The models the provider offers to the stored key (asked from the provider, never a fixed list). */
  listModels?(settings: AiSettings): Promise<AiModelInfo[]>;
  /** AI review of QA run segments (the engine's AI step). */
  review?(request: AiReviewRequest, onProgress: (done: number, total: number) => void): Promise<AiReviewResult>;
  /** A corrected translation for one segment, with the tag markers unchanged. */
  fixSegment?(request: AiFixRequest): Promise<{ translation: string; explanation: string }>;
  /** Bulk Termbase Correction: the segment's terminology made to follow a termbase entry, nothing else changed. */
  correctTerm?(request: AiTermRequest): Promise<AiTermResult>;
  /** Translation context: an explanation of a segment in its context and, when it should change, a suggestion. Nothing is written. */
  explainSegment?(request: AiExplainRequest): Promise<{ explanation: string; suggestion?: string }>;
  /** Assisted resolution: whether a finding is a real error, and alternative translations, each with why. Nothing is written. */
  suggestFixes?(request: AiSuggestRequest): Promise<AiSuggestResult>;
  /** Predictive QA: a summary of the risks found by the rules and a preventive review plan, from their evidence only. */
  summarizeRisks?(request: { evidence: string[]; method?: AiAuthMethod }): Promise<{ summary: string; steps: string[]; via: string }>;
  /** Per provider: the stored key and the account sign-in (AI connections list). */
  getConnections?(): Promise<AiConnectionStatus[]>;
  /** Signs in with the provider's account in the browser (Sign in with ChatGPT). */
  connectAccount?(provider: AiProviderId): Promise<AiAccountStatus>;
  /** Stops a sign-in that is waiting for the browser. */
  cancelConnectAccount?(provider: AiProviderId): Promise<void>;
  /** Signs out; revoked says whether the provider confirmed the revocation. */
  disconnectAccount?(provider: AiProviderId): Promise<{ status: AiAccountStatus; revoked: boolean }>;
  removeKey?(provider: AiProviderId): Promise<void>;
}

export interface AiReviewSegment {
  /** fileId + paragraph unit + segment id (segmentEditKey). */
  key: string;
  source: string;
  target: string;
  previous?: string;
  next?: string;
}

export interface AiReviewRequest {
  sourceLanguage: string;
  targetLanguage: string;
  /** The AI checks of the QA profile. */
  checks: { id: string; label: string; description: string }[];
  segments: AiReviewSegment[];
  /** Segments with findings of the rule-based checks. */
  flagged: Set<string>;
  /** The sign-in to use when the user chose another one for this run (the API key instead of the account). */
  method?: AiAuthMethod;
  /** Cancels the review, including the request in progress (QA run cancelled). */
  signal?: AbortSignal;
}

export interface AiReviewFinding {
  key: string;
  checkId: string;
  problem: string;
  explanation: string;
  correction?: string;
  confidence: number;
}

export interface AiReviewResult {
  findings: AiReviewFinding[];
  reviewed: number;
  skipped: number;
  notes: string[];
}

export interface AiFixRequest {
  sourceLanguage: string;
  targetLanguage: string;
  source: string;
  /** The translation with tag markers (⟨1⟩…⟨/1⟩). */
  translation: string;
  /** What each marker stands for. */
  legend: string[];
  /** The findings to fix. */
  problems: string[];
  /** As AiReviewRequest.method. */
  method?: AiAuthMethod;
}

/** Bulk Termbase Correction: one segment's terminology corrected after a termbase entry, the entry being the authority. */
export interface AiTermRequest {
  sourceLanguage: string;
  targetLanguage: string;
  source: string;
  /** The translation with tag markers, as Edit translation shows it. */
  translation: string;
  /** What each numbered marker stands for. */
  legend: string[];
  term: { source: string; approved: string[]; forbidden: string[]; preferred?: string; definition?: string };
  method?: AiAuthMethod;
  signal?: AbortSignal;
}

/** corrected: the term fixed; alreadyCorrect: an approved form is used already; review: the model is not sure. */
export interface AiTermResult {
  status: 'corrected' | 'alreadyCorrect' | 'review';
  translation: string;
  reason: string;
}

/** A segment with its context, for an explanation (Translation context). Texts with their tags as text. */
export interface AiExplainRequest {
  sourceLanguage: string;
  targetLanguage: string;
  source: string;
  translation: string;
  /** Segments before and after it in the file, in order. */
  before: { source: string; translation: string }[];
  after: { source: string; translation: string }[];
  /** The whole source and translation of its Excel cell, when it has one. */
  cell?: { source: string; translation: string };
  /** The QA findings of the segment: what each says and expects. */
  findings: string[];
  /** Approved and forbidden terms of the termbase entries recognised in the source. */
  terms: string[];
  /** The best TM matches: score, source and target. */
  tm: string[];
  /** Column values of the Excel row (comments, length limit). */
  notes: string[];
  method?: AiAuthMethod;
}

/** One finding to resolve, with the segment's context. The translation has the editor's tag markers (⟨1⟩…). */
export interface AiSuggestRequest extends AiExplainRequest {
  /** The finding: check, what was detected, what is expected. */
  finding: string;
  /** What each tag marker of the translation stands for. */
  legend: string[];
}

export interface AiSuggestion {
  /** The full translation, with the same tag markers. */
  translation: string;
  /** Why it may be better: the term, TM match or rule it follows. */
  rationale: string;
  /** 0 to 1, as the model reports it. */
  confidence: number;
}

export interface AiSuggestResult {
  /** The model's judgement of the finding in its context. */
  verdict: 'error' | 'notError' | 'unsure';
  assessment: string;
  alternatives: AiSuggestion[];
  /** Who answered: provider · sign-in · model. */
  via: string;
}

export interface ReportService {
  listReports(): Promise<ReportRecord[]>;
  generateReport(request: ReportRequest): Promise<ReportRecord>;
  /** Formats the browser can produce directly (csv, html); others return false. */
  canDownload(record: ReportRecord): boolean;
  download(record: ReportRecord): Promise<void>;
  deleteReport(reportId: string): Promise<void>;
}

export interface SettingsService {
  getSettings(): Promise<AppSettings>;
  saveSettings(settings: AppSettings): Promise<AppSettings>;
  getSession(): Promise<SessionState>;
  saveSession(session: SessionState): Promise<void>;
  /** Clears all locally stored app data (profiles, history, review state...). */
  resetAll(): Promise<void>;
}

export type HostKind = 'browser' | 'trados';

export interface HostInfo {
  host: HostKind;
  /** "Trados Studio plugin" or "Browser preview". */
  label: string;
  version?: string;
  details?: string;
}

/** Host integration (file dialogs, Explorer, clipboard): Trados Studio plugin or browser. */
export interface PlatformService {
  readonly host: HostKind;
  /** True when native features (file dialog, Explorer) are available. */
  readonly isDesktop: boolean;
  getHostInfo(): Promise<HostInfo>;
  pickProjectFile(): Promise<string | null>;
  revealInFolder(path: string): Promise<void>;
  copyText(text: string): Promise<void>;
  downloadFile(fileName: string, content: string | Uint8Array, mimeType: string): void;
  /** Prints an HTML report to PDF (Trados plugin; not in the browser preview). */
  printToPdf?(html: string): Promise<Uint8Array>;
  /** Windows folder dialog; null when cancelled (Trados plugin). */
  pickFolder?(initialFolder: string): Promise<string | null>;
  /** Saves a generated report in a folder and returns its full path (Trados plugin). */
  saveReportFile?(folder: string, fileName: string, data: Uint8Array): Promise<string>;
  /** Present inside Trados Studio: read-only access to the active project (plugin bridge). */
  readonly trados?: TradosHostApi;
  /** AI provider calls with the stored API key, which only the host holds (Trados plug-in). */
  readonly ai?: AiTransport;
  /** Where the diagnostic log is kept (src/services/diagnostics/logger.ts). */
  readonly diagnostics?: DiagnosticsTransport;
}

/** The host keeps the API key (encrypted) and adds it to requests that go to the provider's own origin. */
export interface AiTransport {
  keyStatus(provider: AiProviderId): Promise<{ stored: boolean; hint: string | null }>;
  /** Stores the key, or removes it with null; Azure and custom keys are bound to the endpoint's origin. */
  storeKey(provider: AiProviderId, key: string | null, endpoint: string): Promise<{ stored: boolean; hint: string | null }>;
  /** auth "account": sent with the account sign-in (ChatGPT plan) instead of the API key. */
  request(
    provider: AiProviderId,
    request: { url: string; method: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; auth?: 'account'; timeoutMs?: number },
    /** Aborting cancels the request in the host as well. */
    signal?: AbortSignal,
  ): Promise<{ status: number; body: string }>;
  /** Account sign-in, where the host implements it (Trados plug-in: Sign in with ChatGPT). */
  accountStatus?(provider: AiProviderId): Promise<AiAccountStatus>;
  connectAccount?(provider: AiProviderId): Promise<AiAccountStatus>;
  /** Stops a sign-in that is waiting for the browser. */
  cancelConnectAccount?(provider: AiProviderId): Promise<void>;
  disconnectAccount?(provider: AiProviderId): Promise<AiAccountStatus & { revoked: boolean }>;
}

/** The local data folders ("Reference Files", "Settings & Templates") behind the live services. */
export interface DataSourceService {
  getOverview(): Promise<DataSourceOverview>;
  /** Re-reads both folders (picks up added, changed or removed files). */
  rescan(): Promise<DataSourceOverview>;
}

/** Runs Trados batch tasks on the target files of a project (all, or the ones given), with the project's own task settings. */
export interface BatchTaskService {
  run(project: TradosProject, tasks: TradosBatchTask[], onProgress: (percent: number, message?: string) => void, fileIds?: string[]): Promise<TradosBatchResult>;
  /** Which target files are newer than the time given per file (a target can show late on a synced drive). */
  checkTargets?(project: TradosProject, files: { fileId: string; since: string }[]): Promise<NonNullable<TradosBatchResult['targets']>>;
}

/**
 * Termbase Management (Trados plug-in only): the project's termbases read as the Trados Editor reads them (local and
 * GroupShare). Entries are added, and GroupShare entries edited, in Trados' own termbase editor (with the user's
 * rights); entries of local termbases are also edited and deleted by Fidelis (MultiTerm's object model).
 */
/**
 * External files: bilingual files that are not in the project, checked with its configuration. Nothing is added to
 * the project and the files are only read (a workbook is converted in a temporary folder).
 */
export interface ExternalQaService {
  /** The QA input of an external SDLXLIFF (for a converted workbook, joined to the workbook's rows). */
  input(project: TradosProject, file: ProjectFile, bilingual: string, workbook?: Uint8Array): Promise<QaFileInput>;
  /** The project's Bilingual Excel file type settings, when it has them. */
  bilingualExcel(project: TradosProject): Promise<BilingualExcelSettings | undefined>;
  /** Trados only: a workbook converted to SDLXLIFF by Trados' Bilingual Excel file type with the project's file type settings. */
  convertWorkbook?(project: TradosProject, workbook: Uint8Array, targetLanguage: string): Promise<string>;
}

/** Languages of a request: the TM pair searched, read or changed. */
export interface TmPair {
  source: string;
  target: string;
}

/**
 * Translation Memories (Trados plug-in only): the project's TMs per language pair, searched, their entries changed and
 * exported to TMX through Trados' own TM API, with the user's rights on each TM.
 */
export interface TranslationMemoryService {
  list(project: TradosProject): Promise<TmLanguagePair[]>;
  search(project: TradosProject, pair: TmPair, tms: string[], text: string, scope: TmSearchScope, minScore: number): Promise<TmSearchResult>;
  /** The entry read afresh (before an edit). */
  get(project: TradosProject, pair: TmPair, entry: TmEntry): Promise<TmEntry>;
  /** entry: as get returned it; texts: between its tags (undefined: unchanged). */
  save(project: TradosProject, pair: TmPair, entry: TmEntry, change: { sourceTexts?: string[]; targetTexts?: string[]; fields: TmFieldChange[]; alternative: boolean }): Promise<TmSaveResult>;
  checkExport(folder: string, fileName: string): Promise<{ path: string; exists: boolean }>;
  export(project: TradosProject, pair: TmPair, tm: string, options: { exportId: string; folder: string; fileName: string; overwrite: boolean } & TmExportFilter, onProgress: (progress: { processed: number; exported: number; total: number }) => void): Promise<TmExportResult>;
  /** Stops a running export, deletion or duplicate search. */
  cancelExport(exportId: string): Promise<boolean>;
  /** One page of a TM's entries, continuing from cursor ({ from: 0, to: 0 }: the first page). */
  browse(project: TradosProject, pair: TmPair, tm: string, pageSize: number, cursor: { from: number; to: number }, filter: TmExportFilter): Promise<TmBrowsePage>;
  delete(project: TradosProject, pair: TmPair, tm: string, entries: TmEntry[], operationId: string, onProgress: (progress: { processed: number; exported: number; total: number }) => void): Promise<TmDeleteResult>;
  duplicates(project: TradosProject, pair: TmPair, tm: string, nearIdentical: boolean, operationId: string, onProgress: (progress: { processed: number; exported: number }) => void): Promise<TmDuplicates>;
  backup(project: TradosProject, pair: TmPair, tm: string, entries: TmEntry[], folder: string, fileName: string): Promise<TmBackupResult>;
}

export interface TermbaseService {
  list(project: TradosProject): Promise<TradosTermbase[]>;
  /** Every entry (an empty text), or every entry with a term in the language starting with the text: numbers in index order. */
  index(project: TradosProject, termbase: string, language: string, text: string): Promise<TermbaseIndex>;
  /** Entries read in full by number, up to 200 a call. */
  entries(project: TradosProject, termbase: string, ids: number[]): Promise<TermbaseEntryBatch>;
  /** One entry, read afresh; with its revision when Fidelis can change the termbase. */
  get(project: TradosProject, termbase: string, entryId: number): Promise<TradosTermbaseEntry>;
  /** entry: as get returned it (or as edit returned it). Refused when the entry changed since; returns the entry as saved. */
  edit(project: TradosProject, termbase: string, entry: TradosTermbaseEntry, changes: TermbaseEntryChange[]): Promise<TradosTermbaseEntry>;
  remove(project: TradosProject, termbase: string, entry: TradosTermbaseEntry): Promise<void>;
  /** Trados' termbase editor: a new entry (or the term added to an existing one), read back from the termbase. */
  addInTrados(project: TradosProject, termbase: string, request: { sourceLanguage: string; targetLanguage: string; sourceTerm: string; targetTerm?: string; entryId?: number }): Promise<TermbaseEditorOutcome>;
  editInTrados(project: TradosProject, termbase: string, entry: TradosTermbaseEntry, languages: { sourceLanguage: string; targetLanguage: string }): Promise<TermbaseEditorOutcome>;
  openInMultiTerm(project: TradosProject, termbase: string): Promise<void>;
  /** The whole termbase as MultiTerm XML (Trados' export for local termbases; read entry by entry for GroupShare). */
  dump(project: TradosProject, termbase: string): Promise<TermbaseDump>;
  /** A copy of a local termbase file in a folder; its path. */
  copyFile(project: TradosProject, termbase: string, folder: string): Promise<string>;
  applySync(project: TradosProject, termbase: string, request: { edits: TermbaseSyncEdit[]; additions: string; additionTerms: string[]; additionLanguage: string }): Promise<TermbaseSyncResult>;
  /** An uploaded .sdltb file's entries as MultiTerm XML. */
  readTermbaseFile(data: Uint8Array): Promise<string>;
  /** An uploaded .xls file as .xlsx (Excel must be installed). */
  convertWorkbook(data: Uint8Array): Promise<Uint8Array>;
}

/** Notifications from the host (Trados Studio) that the UI should react to. */
export interface AppEvents {
  subscribe(listener: (event: TradosEvent) => void): () => void;
}

/** Inside Trados: whether the Trados API answers. */
export interface HostStatus {
  state: 'ready' | 'unavailable';
  /** Fidelis id (prj_…) of the project selected in the Trados Projects view. */
  currentProjectId?: string | null;
  message?: string;
  /** Last time projects and documents were read successfully from Trados. */
  lastSyncAt?: string;
}

/** One Trados segment for the segment view: display text with tags as their markup. */
export interface DocumentSegment {
  paragraphUnitId: string;
  /** Segment id (mrk mid), the number Trados shows in the Editor. */
  id: string;
  source: string;
  target: string;
  confirmation: SegmentConfirmationLevel;
  locked: boolean;
  /** Target as saved in the bilingual file (compared with the target a QA finding was made on). */
  savedTarget?: string;
  /** Changed in the Trados Editor since the document was opened or saved (live documents only). */
  modified: boolean;
  /** Inside Trados: the segment content for editing, from the open Editor document or from the file. */
  trados?: {
    tokens: TradosToken[];
    /** The source, for the placeholders of the source a translation can get back. */
    sourceTokens?: TradosToken[];
    signature: string;
    editable: boolean;
    reason?: string;
    inEditor: boolean;
    /** Tracked changes to review before the segment can be edited, and the target with them (deleted text too). */
    changes?: TradosTrackedChange[];
    review?: TradosToken[];
  };
}

/** A column of the worksheet that QA knows the role of, with its value in the cell's row. */
export type ExcelCellColumn = Omit<SourceRowColumn, 'value'> & { value?: string };

/** A whole cell as Trados has it (one paragraph unit), with the place of each of its segments. */
export interface ExcelCellText {
  text: string;
  segments: { id: string; start: number; end: number }[];
}

/**
 * The Excel cell of a segment: where Trados took it from (recorded in the bilingual file by the Bilingual Excel
 * file type) and its whole source and translation. Read-only; the workbook is never written.
 */
export interface ExcelCell {
  /** Absent: the source workbook is not in the project folder; the cell is read from the bilingual file only. */
  workbook?: string;
  sheet?: string;
  row: number;
  sourceCell: string;
  targetCell?: string;
  /** The cell's paragraph in the bilingual file (as saved); the translation without unsaved Editor edits. */
  source: ExcelCellText;
  target: ExcelCellText;
  /** The source cell as stored in the workbook (Trados shows its embedded markup as tags, which it may split). */
  workbookSource?: string;
  /** The workbook's cell has other text than the bilingual file, markup aside: the workbook changed since Trados read it. */
  workbookChanged: boolean;
  columns: ExcelCellColumn[];
  /** Column letters of the project's Bilingual Excel file type settings (source, translation, comments). */
  settings?: { fileType?: string; sourceColumn?: string; targetColumn?: string; commentColumns: string[]; columns: ConfiguredColumn[] };
}

export type ExcelCellResult = { available: true; cell: ExcelCell } | { available: false; reason: string };

export interface DocumentSegments {
  /**
   * live: the document open in the Trados Editor, unsaved edits included (edits stay unsaved until Save).
   * file: the bilingual file, read by the plugin with Trados' file type framework (edits are written to the file).
   * saved: the saved bilingual file, read-only (outside Trados).
   */
  origin: 'live' | 'file' | 'saved';
  isDirty: boolean;
  segments: DocumentSegment[];
}

/** Segments of a project file; inside Trados also editing, saving and Editor navigation. */
export interface DocumentService {
  /** Inside Trados: targets can be edited (open Editor documents, or the file directly). */
  readonly canEdit: boolean;
  getSegments(project: TradosProject, file: ProjectFile): Promise<DocumentSegments>;
  /** The Excel cell of a paragraph unit (Bilingual Excel files and workbooks), read-only; absent in demo mode. */
  getExcelCell?(project: TradosProject, file: ProjectFile, paragraphUnitId: string): Promise<ExcelCellResult>;
  /**
   * Replaces the text between the tags of a target segment and sets its status: in the open Editor document
   * (unsaved until saved), or directly in the file when it is not open in the Editor (saved at once, previous
   * version backed up).
   */
  updateSegment(project: TradosProject, file: ProjectFile, segment: DocumentSegment, texts: string[], confirmation: SegmentConfirmationLevel, inserts?: TagInsert[], removes?: number[]): Promise<{ segment: DocumentSegment; isDirty: boolean; backup?: string }>;
  /**
   * Sets the status of several segments of one file, translations unchanged: in the open Editor document
   * (unsaved until saved), or in the file with a single write (previous version backed up).
   */
  setStatus(project: TradosProject, file: ProjectFile, segments: DocumentSegment[], confirmation: SegmentConfirmationLevel): Promise<{ isDirty: boolean; backup?: string }>;
  /** Replaces several targets of one file (updateSegment for each), with a single write when the file is not open in the Editor. */
  updateSegments(
    project: TradosProject,
    file: ProjectFile,
    edits: { segment: DocumentSegment; texts: string[]; confirmation: SegmentConfirmationLevel }[],
  ): Promise<{ segments: DocumentSegment[]; isDirty: boolean; backup?: string }>;
  /**
   * Accepts or rejects tracked changes of a segment, each by the user's choice: in the open Editor document (one
   * undoable step, unsaved until saved), or in the file (verified, previous version backed up). Absent outside Trados.
   */
  reviewChanges?(project: TradosProject, file: ProjectFile, segment: DocumentSegment, decisions: TrackedChangeDecision[]): Promise<{ segment: DocumentSegment; isDirty: boolean; backup?: string }>;
  saveDocument(project: TradosProject, file: ProjectFile): Promise<{ isDirty: boolean }>;
  openInEditor(project: TradosProject, file: ProjectFile, segment?: { paragraphUnitId: string; id: string }): Promise<{ positioned: boolean }>;
}

export interface AppServices {
  /** "mock" while the backend is simulated; "live" when reading real data. */
  mode: 'mock' | 'live';
  /** Where live data comes from: the project open in Trados Studio, local files, or demo data. */
  origin: 'trados' | 'files' | 'demo';
  /** Present in live mode only. */
  dataSource?: DataSourceService;
  events?: AppEvents;
  /** Trados only: does the Trados API answer, and which project is current there? */
  hostStatus?: () => Promise<HostStatus>;
  /** Trados only: Trados batch tasks (Update Main Translation Memories, Generate Target Translations). */
  batchTasks?: BatchTaskService;
  /** Read-only TM and termbase lookups of the open project (Trados plug-in only). */
  lookups?: { tm: TmLookup; terminology: TerminologyLookup };
  /** Live only: SHA-256 of files of the open project, as the QA run fingerprints them (to tell files changed since a run). */
  fingerprints?: (paths: string[]) => Promise<{ path: string; sha256?: string; error?: string }[]>;
  /** Live only: QA of files outside the project, with a project's configuration. */
  external?: ExternalQaService;
  /** Trados only: Termbase Management. */
  termbases?: TermbaseService;
  /** Trados only: Translation Memories (search, edit, TMX export). */
  translationMemories?: TranslationMemoryService;
  documents: DocumentService;
  projects: ProjectService;
  engine: QaEngine;
  results: QaResultsRepository;
  profiles: QaProfileService;
  ignoreRules: IgnoreRuleService;
  ai: AiService;
  reports: ReportService;
  settings: SettingsService;
  platform: PlatformService;
}
