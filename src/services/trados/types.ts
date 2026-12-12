/**
 * Data returned by the Trados Studio plugin bridge
 * (plugin/Studio2024/Martell.TradosPlugin/HostBridge.cs and TradosProjectReader.cs).
 */

export interface TradosSnapshotFile {
  /** Trados ProjectFile.Id (the language file's GUID). */
  id: string;
  name: string;
  originalName?: string;
  /** ProjectFile.LocalFilePath: the latest file version (may be a generated native file). */
  path: string;
  /** The bilingual file to check (.sdlxliff), resolved next to path when path is a native file. */
  bilingualPath: string | null;
  bilingualFileExists: boolean;
  nativePath: string | null;
  folder?: string;
  language: string;
  role: string;
  fileTypeId?: string;
  sizeBytes: number;
  lastModified: string;
  localFileState?: string;
  sourceFileId?: string | null;
  openInEditor: boolean;
  unsavedChanges: boolean;
}

export interface TradosSnapshotResource {
  kind: 'translationMemory' | 'machineTranslation' | 'termbase';
  location: 'local' | 'server' | 'cloud' | 'plugin';
  name: string;
  uri?: string;
  path?: string;
  server?: string | null;
  scope: string;
  enabled: boolean;
  state?: string | null;
  updatedByTrados?: boolean;
  /** found / missing (local files, checked by existence only) or notChecked (servers, plug-ins). */
  availability: 'found' | 'missing' | 'notChecked';
  usedByQa: boolean;
  note: string;
}

export interface TradosProjectSnapshot {
  id: string;
  name: string;
  description?: string | null;
  projectFilePath: string;
  folder: string;
  sourceLanguage: string;
  targetLanguages: string[];
  createdAt: string;
  createdBy?: string;
  dueDate?: string | null;
  status: string;
  projectType: string;
  isCompleted: boolean;
  serverUri?: string | null;
  organizationPath?: string | null;
  files: TradosSnapshotFile[];
  sourceFiles: TradosSnapshotFile[];
  resources: TradosSnapshotResource[];
  openFiles: number;
  unsavedFiles: number;
}

/** One entry of ProjectsController.GetAllProjects (project info only, no file list). */
export interface TradosProjectListEntry {
  /** Missing when Trados could not read the project (see error). */
  id?: string;
  name: string;
  projectFilePath: string;
  folder?: string;
  sourceLanguage?: string;
  targetLanguages?: string[];
  createdAt?: string;
  dueDate?: string | null;
  status?: string;
  /** The project selected in the Trados Projects view (ProjectsController.CurrentProject). */
  isCurrent?: boolean;
  error?: string;
}

export type TradosProjectList =
  | { status: 'ok'; projects: TradosProjectListEntry[]; currentProjectId: string | null }
  | { status: 'unavailable'; message: string };

export interface TradosRoot {
  id: 'reference' | 'settings';
  label: string;
  path: string;
  exists: boolean;
}

export interface TradosFileEntry {
  path: string;
  relativePath: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  createdAt?: string;
}

export interface TradosFingerprint {
  path: string;
  sizeBytes?: number;
  modifiedAt?: string;
  sha256?: string;
  error?: string;
}

/** Segment content from an open Editor document: text, tag pair start/end, placeholder, locked content. */
export interface TradosToken {
  t: 'text' | 'start' | 'end' | 'ph' | 'locked';
  v: string;
  id?: string;
  /** In the review view of tracked changes: the index of the change the token is in. */
  rev?: number;
}

/** A placeholder of the source put back into the target (TradosDocuments.cs TagInsert): at character `at` of slot `slot`'s new text. */
export interface TagInsert {
  slot: number;
  at: number;
  /** The source tag's id (TradosToken.id). */
  tag: string;
}

/** A tracked change of a target segment (TradosDocuments.cs: SegmentContent.Describe). other: review feedback (TQA). */
export interface TradosTrackedChange {
  index: number;
  type: 'insert' | 'delete' | 'other';
  author?: string | null;
  /** As Trados stores it, "2026-10-01 09:30". */
  date?: string | null;
  text: string;
}

/** Accept (true) or reject (false) the tracked change with this index. */
export interface TrackedChangeDecision {
  index: number;
  accept: boolean;
}

/** A segment of a document open in the Trados Editor (TradosDocuments.cs: SegmentContent.Describe). */
export interface TradosLiveSegment {
  paragraphUnitId: string;
  segmentId: string;
  source: TradosToken[];
  target: TradosToken[];
  /** Sdl.Core.Globalization.ConfirmationLevel, e.g. "Translated". */
  confirmation: string;
  locked: boolean;
  editable: boolean;
  notEditable?: string | null;
  /** Changed in Trados since the document was opened or last saved. */
  modified: boolean;
  /** Fingerprint of the target content; an edit is refused when it no longer matches. */
  signature: string;
  /** Tracked changes of the target, and every token of it with deleted text and the change each is in. */
  changes?: TradosTrackedChange[];
  review?: TradosToken[];
}

export type TradosDocumentSegments =
  | { open: false }
  | { open: true; isDirty: boolean; mode: string; segments: TradosLiveSegment[] };

/** A termbase entry recognised in a source text (TradosTerminology.cs). */
export interface TradosTermHit {
  sourceTerm: string;
  targetTerms: string[];
  termbase: string;
  /** The entry's number in the termbase (plug-in 0.22.0 and later). */
  entryId?: number;
  score: number;
  forbiddenTerms?: string[];
  definition?: string | null;
  details?: { term: string; status: string; forbidden: boolean }[];
}

/** A field of a termbase's definition (TermbaseManagement.cs). */
export interface TradosTermbaseField {
  name: string;
  level: 'EntryLevel' | 'LanguageLevel' | 'TermLevel';
  type: 'Unknown' | 'PickList' | 'DateTime' | 'Number' | 'String' | 'Boolean' | 'MultiMediaFile';
  picklist: string[];
  mandatory: boolean;
  multiple: boolean;
}

/**
 * A whole termbase as MultiTerm XML. via: Trados' own export (local termbases), or each entry read through Trados'
 * provider (GroupShare, whose provider has no export). expected: the entries Trados counts in it (null: not known).
 */
export interface TermbaseDump {
  mtf: string;
  expected?: number | null;
  via?: 'export' | 'entries';
}

/**
 * A termbase's entries in the order of a language index (TermbaseManagement.Index): numbers and the term the index
 * lists, no entry read. An empty search lists every entry; expected: the entries Trados counts (null: a search, or no
 * count); complete: every counted entry is listed (a search: no hit was cut off).
 */
export interface TermbaseIndex {
  ids: number[];
  /** The term the language's index lists for each number (null: listed from another index or the termbase's numbers). */
  terms: (string | null)[];
  expected: number | null;
  complete: boolean;
}

/** Entries read in full by number. missing: no such entry any more; failed: not readable now, with the reason. */
export interface TermbaseEntryBatch {
  entries: TradosTermbaseEntry[];
  missing: number[];
  failed: { id: number; message: string }[];
}

/** A project termbase for Termbase Management. notEditable: why Fidelis cannot change its entries (null: it can). */
export interface TradosTermbase {
  name: string;
  enabled: boolean;
  /** A file on this computer or a share (false: GroupShare or another server). */
  local: boolean;
  path: string | null;
  readOnly?: boolean;
  languages?: { name: string; locale: string | null }[];
  fields?: TradosTermbaseField[];
  /** Why Fidelis's own editor and Delete (MultiTerm's object model, local termbases) cannot change it (null: they can). */
  notEditable: string | null;
  /** Why Trados' own termbase editor cannot change it (null: it can, local or GroupShare, with the user's rights). */
  notEditableInTrados?: string | null;
  /** GroupShare: why Trados' own provider cannot delete its entries (null: it can, with the user's rights). */
  notDeletableInTrados?: string | null;
  /** The termbase could not be opened. */
  error?: string;
}

/** One entry of an approved synchronization: its changes or its deletion, with the terms it had at the comparison. */
export interface TermbaseSyncEdit {
  entryId: number;
  terms: Record<string, string[]>;
  delete?: boolean;
  changes: TermbaseEntryChange[];
}

/** The result of a synchronization, as read back from the termbase. */
export interface TermbaseSyncResult {
  results: { entryId: number; outcome: 'updated' | 'deleted' | 'skipped' | 'failed'; message: string | null }[];
  /** Entries Trados' import added, found in the termbase afterwards. */
  added: number[];
  additionsMessage: string | null;
  /** The copy of the termbase file made before (local termbases). */
  backup: string | null;
}

/** After Trados' termbase editor: saved, with the entry as read back from the termbase, or not, with the reason. */
export interface TermbaseEditorOutcome {
  saved: boolean;
  entry: TradosTermbaseEntry | null;
  message: string | null;
}

/** A field value of an entry, language or term, with the fields below it. */
export interface TradosEntryField {
  name: string;
  value: string;
  fields: TradosEntryField[];
}

export interface TradosEntryTransaction {
  type: 'Origination' | 'Modification';
  name: string;
  date: string;
}

/**
 * A whole termbase entry as Trados reads it. revision: its content in MultiTerm when it was read for a change (local
 * termbases Fidelis can change), sent back with the change, which is refused if the entry changed since.
 */
export interface TradosTermbaseEntry {
  id: number;
  fields: TradosEntryField[];
  languages: { name: string; locale: string | null; fields: TradosEntryField[]; terms: { value: string; fields: TradosEntryField[]; transactions: TradosEntryTransaction[] }[] }[];
  transactions: TradosEntryTransaction[];
  signature: string;
  revision?: string;
  /** Search results: the term that matched. */
  matched?: string;
}

/**
 * One change to an entry (TermbaseEntryXml.Change); term: the term as read, which the change applies to (index, its
 * place in its language from 0, tells identical terms apart). An empty value removes a
 * field. Terms are added to languages the entry has; its last term in a language is not removed (both in MultiTerm).
 */
export type TermbaseEntryChange =
  | { op: 'setTerm'; language: string; index: number; term: string; value: string }
  | { op: 'addTerm'; language: string; value: string }
  | { op: 'removeTerm'; language: string; index: number; term: string }
  | { op: 'setField'; level: 'entry' | 'language' | 'term'; name: string; value: string; language?: string; index?: number; term?: string };

/** One TM match (TradosTranslationMemory.cs): plain text, score 0–100, system fields of the translation unit. */
export interface TradosTmMatch {
  tm: string;
  score: number;
  context: boolean;
  source: string;
  target: string;
  created?: string | null;
  createdBy?: string | null;
  changed?: string | null;
  changedBy?: string | null;
  useCount?: number;
}

export interface TradosTmSearchResult {
  /** TMs searched. */
  tms: string[];
  /** Providers not searched: not TMs, other language pair, could not be opened. */
  skipped: { tm: string; reason: string }[];
  /** TMs whose search failed. */
  failed: { tm: string; reason: string }[];
  /** Matches per text, highest score first. */
  matches: TradosTmMatch[][];
}

/** Trados batch tasks Fidelis can run (FileBasedProject.RunAutomaticTasks). */
export type TradosBatchTask = 'updateMainTranslationMemories' | 'generateTargetTranslations';

export interface TradosBatchResult {
  /** Sdl.ProjectAutomation.Core.TaskStatus of the sequence, e.g. "Completed" or "Failed". */
  status: string;
  error?: string;
  tasks: { name: string; status: string; errors: number; warnings: number; messages: { level: string; file?: string; message: string }[] }[];
  /** Trados' reports of the tasks (e.g. translation units added to the main TMs), saved as HTML by the plugin. */
  reports?: { task: string; name: string; path?: string; error?: string }[];
  /** Generate Target Translations: target files written by this run next to the bilingual files, and those that were not. */
  targets?: { folder: string | null; created: string[]; missing: string[] };
  /** When the tasks started (UTC), what a target must be newer than. */
  startedAt?: string;
}

/** Notifications from HostBridge.cs. */
export interface TradosEvent {
  event: 'projectsChanged' | 'activeProjectChanged' | 'documentsChanged' | 'documentChanged' | 'documentSaved' | 'saveFailed' | 'batchProgress' | 'batchFinished' | 'tmExportProgress';
  projectId?: string | null;
  fileIds?: string[];
  isDirty?: boolean;
  message?: string;
  /** batchProgress */
  percent?: number;
  /** batchFinished */
  result?: TradosBatchResult;
  /** tmExportProgress: entries read, written and in the TM. */
  exportId?: string;
  processed?: number;
  exported?: number;
  total?: number;
}

/** A custom field of a TM's definition (FieldValueType). */
export interface TmFieldDefinition {
  name: string;
  type: 'SingleString' | 'MultipleString' | 'DateTime' | 'SinglePicklist' | 'MultiplePicklist' | 'Integer' | 'Unknown';
  picklist: string[];
}

/**
 * A TM assigned to the project for one language pair (TranslationMemoryManagement.cs). Each not… field says why the
 * user cannot do that (null: they can, with their rights on it); error: it could not be opened for this pair.
 */
export interface ProjectTm {
  /** Its Trados URI: the id requests name it by. */
  id: string;
  name: string;
  server: boolean;
  /** Switched on in the project's TM list. */
  enabled: boolean;
  error?: string | null;
  notSearchable?: string | null;
  notEditable?: string | null;
  notAddable?: string | null;
  /** One right covers deleting one entry and many (Trados has no separate bulk-delete right). */
  notDeletable?: string | null;
  notExportable?: string | null;
  fields: TmFieldDefinition[];
}

export interface TmLanguagePair {
  source: string;
  target: string;
  tms: ProjectTm[];
}

export interface TmPairRequest {
  projectId: string;
  sourceLanguage: string;
  targetLanguage: string;
}

export type TmSearchScope = 'source' | 'target';

/** A TM entry (translation unit) as read. kind: found by segment search (match %) or concordance; null when read by id. */
export interface TmEntry {
  tm: string;
  tmName: string;
  id: number;
  guid: string;
  score: number;
  kind: 'match' | 'concordance' | null;
  source: TradosToken[];
  target: TradosToken[];
  created: string | null;
  createdBy: string | null;
  changed: string | null;
  changedBy: string | null;
  used: string | null;
  useCount: number;
  fields: { name: string; type: TmFieldDefinition['type']; values: string[] }[];
  contexts: string[];
  confirmation: string;
  origin: string;
  /** Content and change date, as a change must still find them. */
  signature: string;
}

export interface TmSearchResult {
  entries: TmEntry[];
  failed: { tm: string; reason: string }[];
  /** A TM returned as many results as asked for: there may be more. */
  limited: boolean;
}

export interface TmFieldChange {
  name: string;
  values: string[];
}

export type TmSaveResult = { conflict: true; current: TmEntry } | { conflict?: undefined; entry: TmEntry; action: string };

/** Conditions an export, a browse or a cleanup keeps entries by (all must hold). Dates: yyyy-mm-dd; "before" excludes the day. */
export interface TmExportFilter {
  sourceContains?: string;
  targetContains?: string;
  createdFrom?: string;
  createdBefore?: string;
  /** Changed on or after. */
  changedFrom?: string;
  changedBefore?: string;
  /** Last used before (entries never used are left out by Trados). */
  usedBefore?: string;
  /** Used at most this many times. */
  maxUses?: number;
  /** The TM's own fields: a text contained, or a picklist value. */
  fields?: { name: string; values: string[] }[];
}

/** One page of a TM's entries (Trados' iterator): continue from { from, to }. end: no entry after it; total: the entries in the TM now. */
export interface TmBrowsePage {
  entries: TmEntry[];
  from: number;
  to: number;
  end: boolean;
  scanned: number;
  total: number;
}

export type TmDeleteOutcome = 'deleted' | 'changed' | 'gone' | 'failed' | 'skipped';

export interface TmDeleteResult {
  results: { id: number; guid: string; outcome: TmDeleteOutcome; message: string | null }[];
  deleted: number;
  /** The Windows user the deletion ran as (for the cleanup history). */
  user: string;
}

/** Duplicate candidates grouped by source (Trados' duplicate search; near-identical ones on request). Not yet judged. */
export interface TmDuplicates {
  groups: { entries: TmEntry[] }[];
  limited: boolean;
  cancelled: boolean;
  read: number;
}

export interface TmBackupResult {
  path: string;
  units: number;
  found: number;
  /** The file is TMX and holds every entry still in the TM. */
  verified: boolean;
}

export interface TmExportResult {
  cancelled: boolean;
  path: string | null;
  /** Translation units in the TMX file written. */
  units: number;
}

/**
 * Operations of the Trados plugin bridge. Project and file operations only read;
 * updateSegment and saveDocument change an open Editor document when the user asks for it.
 */
export interface TradosHostApi {
  listProjects(): Promise<TradosProjectList>;
  getProject(projectId: string): Promise<TradosProjectSnapshot>;
  getRoots(projectId: string | null): Promise<TradosRoot[]>;
  listFolder(root: 'reference' | 'settings', projectId: string | null): Promise<TradosFileEntry[]>;
  /** File contents, base64-encoded by the bridge. */
  readFile(path: string, projectId: string | null): Promise<string>;
  fingerprint(paths: string[], projectId: string | null): Promise<TradosFingerprint[]>;
  getDocumentSegments(projectId: string, fileId: string): Promise<TradosDocumentSegments>;
  updateSegment(request: { projectId: string; fileId: string; paragraphUnitId: string; segmentId: string; expected: string; texts?: string[]; inserts?: TagInsert[]; removes?: number[]; confirmation?: string }): Promise<{ segment: TradosLiveSegment; isDirty: boolean }>;
  /** Accepts or rejects tracked changes of a segment of an open Editor document (one undoable step, unsaved until saved). */
  reviewChanges(request: { projectId: string; fileId: string; paragraphUnitId: string; segmentId: string; expected: string; decisions: TrackedChangeDecision[] }): Promise<{ segment: TradosLiveSegment; isDirty: boolean }>;
  saveDocument(projectId: string, fileId: string): Promise<{ isDirty: boolean }>;
  /** Segments of a file read with Trados' file type framework (no Editor needed). */
  getFileSegments(projectId: string, fileId: string): Promise<{ segments: TradosLiveSegment[] }>;
  /** Writes target edits straight into a file that is not open in the Editor (verified, original backed up). */
  editFile(request: { projectId: string; fileId: string; edits: { paragraphUnitId: string; segmentId: string; expected: string; texts?: string[]; inserts?: TagInsert[]; removes?: number[]; confirmation?: string; decisions?: TrackedChangeDecision[] }[] }): Promise<{ segments: TradosLiveSegment[]; backup: string }>;
  /** Searches the project's termbases for each text (fuzzy, as Trados term recognition). */
  searchTerms(request: { projectId: string; sourceLanguage: string; targetLanguage: string; texts: string[] }): Promise<{ termbases: string[]; hits: TradosTermHit[][] }>;
  /** Termbase Management: the project's termbases with their languages, fields and whether Fidelis can change them. */
  listTermbases(projectId: string): Promise<{ termbases: TradosTermbase[] }>;
  /** Entries of one termbase whose term in the language matches the text (an empty text: all, up to max). */
  indexTermbase(request: { projectId: string; termbase: string; text: string; language: string }): Promise<TermbaseIndex>;
  getTermbaseEntries(request: { projectId: string; termbase: string; ids: number[] }): Promise<TermbaseEntryBatch>;
  getTermbaseEntry(request: { projectId: string; termbase: string; entryId: number }): Promise<TradosTermbaseEntry>;
  /** Local termbases only; refused if the entry is no longer as read (expected: its revision). Returns it as saved. */
  editTermbaseEntry(request: { projectId: string; termbase: string; entryId: number; expected: string; changes: TermbaseEntryChange[] }): Promise<TradosTermbaseEntry>;
  deleteTermbaseEntry(request: { projectId: string; termbase: string; entryId: number; expected: string }): Promise<{ deleted: true }>;
  /**
   * Trados' own termbase editor (the Termbase Viewer's), local or GroupShare: a new entry with the terms filled in, or
   * the term added to entryId. Returns once the user closed it, with the entry as read back from the termbase.
   */
  addInTrados(request: { projectId: string; termbase: string; sourceLanguage: string; targetLanguage: string; sourceTerm: string; targetTerm?: string; entryId?: number }): Promise<TermbaseEditorOutcome>;
  editInTrados(request: { projectId: string; termbase: string; entryId: number; sourceLanguage: string; targetLanguage: string }): Promise<TermbaseEditorOutcome>;
  /** The whole termbase as MultiTerm XML, exported by Trados (local and GroupShare). Read-only. */
  dumpTermbase(request: { projectId: string; termbase: string }): Promise<TermbaseDump>;
  /** The native copy of a local termbase file into a folder (never over a file). */
  copyTermbaseFile(request: { projectId: string; termbase: string; folder: string }): Promise<{ path: string }>;
  /** An approved synchronization: changes and deletions (local termbases), new entries through Trados' import; read back. */
  applyTermbaseSync(request: { projectId: string; termbase: string; edits: TermbaseSyncEdit[]; additions: string; additionTerms: string[]; additionLanguage: string }): Promise<TermbaseSyncResult>;
  /** An uploaded .sdltb read through Trados (a temporary copy). */
  readTermbaseFile(base64: string): Promise<{ mtf: string }>;
  /** An uploaded .xls converted to .xlsx by Excel. */
  convertWorkbook(base64: string): Promise<{ base64: string }>;
  /** An external Bilingual Excel workbook as SDLXLIFF, converted by Trados with the project's file type settings (read-only). */
  convertExternalWorkbook(request: { projectId: string; base64: string; targetLanguage: string }): Promise<{ sdlxliff: string; fileType: string; messages: string[] }>;
  /** MultiTerm 2024, with a local termbase opened in it (a server termbase: MultiTerm only). */
  openInMultiTerm(projectId: string, termbase: string): Promise<null>;
  /** Read-only TM search in the project's TMs for one language pair. */
  searchTm(request: { projectId: string; sourceLanguage: string; targetLanguage: string; texts: string[]; minScore?: number; maxResults?: number }): Promise<TradosTmSearchResult>;
  /** Translation Memories screen (TranslationMemoryManagement.cs): the project's TMs per language pair, with the user's rights. */
  listTms(projectId: string): Promise<{ pairs: TmLanguagePair[] }>;
  searchTmEntries(request: TmPairRequest & { tms: string[]; text: string; scope: TmSearchScope; minScore: number; maxResults: number }): Promise<TmSearchResult>;
  getTmEntry(request: TmPairRequest & { tm: string; id: number; guid: string }): Promise<TmEntry>;
  /** Saved only if the entry is still as read (expected: its signature); otherwise { conflict, current }. Texts: between the tags. */
  saveTmEntry(request: TmPairRequest & { tm: string; id: number; guid: string; expected: string; sourceTexts?: string[]; targetTexts?: string[]; fields: TmFieldChange[]; alternative: boolean }): Promise<TmSaveResult>;
  checkTmExport(request: { folder: string; fileName: string }): Promise<{ path: string; exists: boolean }>;
  /** Trados' TMX export; progress as tmExportProgress events. overwrite: replace an existing file (the user confirmed). */
  exportTm(request: TmPairRequest & { tm: string; exportId: string; folder: string; fileName: string; overwrite: boolean } & TmExportFilter): Promise<TmExportResult>;
  /** Any running TM operation (export, deletion, duplicate search). */
  cancelTmExport(exportId: string): Promise<{ cancelled: boolean }>;
  browseTm(request: TmPairRequest & { tm: string; pageSize: number; from: number; to: number } & TmExportFilter): Promise<TmBrowsePage>;
  /** Deletes entries still as listed (signature); progress as tmExportProgress events with exportId. */
  deleteTmEntries(request: TmPairRequest & { tm: string; exportId: string; entries: { id: number; guid: string; signature: string }[] }): Promise<TmDeleteResult>;
  findTmDuplicates(request: TmPairRequest & { tm: string; exportId: string; nearIdentical: boolean; max: number }): Promise<TmDuplicates>;
  /** Trados' TMX export of these entries, verified; never over an existing file. */
  backupTmEntries(request: TmPairRequest & { tm: string; folder: string; fileName: string; entries: { id: number; guid: string }[] }): Promise<TmBackupResult>;
  /** Starts Trados batch tasks on all target files; progress and the result arrive as batchProgress / batchFinished events. */
  /** fileIds: only these target files; otherwise every translatable target file. */
  runBatchTasks(projectId: string, tasks: TradosBatchTask[], fileIds?: string[]): Promise<{ started: boolean }>;
  /** Read-only: which target files next to the bilingual files are newer than the time given per file. */
  checkTargets(request: { projectId: string; files: { fileId: string; since: string }[] }): Promise<NonNullable<TradosBatchResult['targets']>>;
  /** Prints the current page (with its print styles) to PDF; base64. */
  printToPdf(): Promise<string>;
  /** Writes a generated report file into a folder; returns its full path. */
  saveReport(folder: string, fileName: string, base64: string): Promise<{ path: string }>;
  openInEditor(projectId: string, fileId: string, paragraphUnitId?: string, segmentId?: string): Promise<{ opened: boolean; positioned: boolean }>;
  onEvent(listener: (event: TradosEvent) => void): () => void;
}

/**
 * The plugin bridge did not answer (timeout) or is missing. Only this error means "Trados is
 * unavailable"; errors that Trados reports for a request are ordinary operation errors.
 */
export class TradosUnavailableError extends Error {
  override name = 'TradosUnavailableError';
}
