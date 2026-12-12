import { create } from 'zustand';
import type {
  AiAuthMethod,
  AiConnectionStatus,
  AiProviderId,
  AiSettings,
  AppSettings,
  CheckOptionValue,
  CustomCheckRule,
  IgnoreRule,
  IssueStatus,
  ProjectFile,
  ProjectSummary,
  QaCategoryId,
  QaConfiguration,
  QaIssue,
  QaProfile,
  QaProgress,
  QaRun,
  QaRunHandle,
  QaScope,
  ReportRecord,
  ReportRequest,
  SegmentConfirmationLevel,
  SessionState,
  Severity,
  TradosProject,
} from '../models';
import { makeId } from '../lib/ids';
import { CONFIRMATION_LABELS } from '../lib/format';
import { services, type DocumentSegment, type HostStatus } from '../services';
import { TradosUnavailableError, type TradosBatchResult, type TradosEvent } from '../services/trados/types';
import { log, logError, logInfo, logWarning, recentReference, referenceOf } from '../services/diagnostics/logger';
import { DEFAULT_PROFILE_ID, PROJECT_PROFILE_ID, isTradosProfileId } from '../qa/builtInProfiles';
import {
  cloneConfiguration,
  countEnabledChecks,
  createDefaultConfiguration,
  normalizeConfiguration,
  setAllChecks,
  setCategoryChecks,
} from '../qa/configuration';
import { matchesIgnoreRule } from '../qa/ignoreRules';
import { runsToRemove } from '../qa/history';
import { applyFalsePositives, recordFalsePositive, type FalsePositive } from '../qa/falsePositives';
import { localStore } from '../services/local/store';
import { accountProblem, aiReady, connectionFor, connectionLabel } from '../services/ai/aiService';
import { DEFAULT_SORT, EMPTY_FILTERS, type IssueFilters, type IssueSort } from '../qa/issueFilters';
import { runDigest } from '../qa/runStats';
import { mergeRechecked, segmentEditKey } from '../qa/recheck';
import { recountRun } from '../qa/runSummary';
import { addCorrections, removeCorrection, summarizeCorrections } from '../qa/corrections';
import { pathKey } from '../data/text';
import { NO_CREATED_FILTER, type CreatedFilter } from '../lib/createdFilter';
import { parseEditable, toEditable } from '../qa/segmentEditing';
import { notEditableReason, type MatchBasis, type TermEntrySpec } from '../qa/bulkCorrection';
import { defaultAiSettings, defaultAppSettings } from '../config/defaults';

/** A segment corrected with AI (Fix with AI), with what Undo needs. */
export interface AiFixChange {
  fileId: string;
  paragraphUnitId: string;
  segmentId: string;
  before: string;
  after: string;
  explanation: string;
  inEditor: boolean;
  /** The segment as written (its signature lets Trados refuse Undo after a later edit). */
  written: DocumentSegment;
  previousTexts: string[];
  previousConfirmation: SegmentConfirmationLevel;
  /** AI findings of the segment marked Reviewed by the fix (reopened by Undo). */
  reviewedIssueIds: string[];
}

/** Segment rows shown in the Translation view. */

/** One reviewed correction to write: the segment as it was read, and the new texts between its tags. */
export interface CorrectionEdit {
  file: ProjectFile;
  segment: DocumentSegment;
  texts: string[];
}

export interface CorrectionOutcome {
  /** segmentEditKey of the segment. */
  key: string;
  outcome: 'applied' | 'skipped' | 'failed';
  reason?: string;
  /** Written into a document open in the Trados Editor: unsaved until saved in Trados. */
  inEditor?: boolean;
}

/** Apply to matching segments, from any segment: the edited one (before and after), or its current translation. */
export interface MatchingRequest {
  file: ProjectFile;
  paragraphUnitId: string;
  segmentId: string;
  segmentNumber: number;
  /** After an edit: the segment before and after it. Without: its current translation is applied. */
  edit?: { before: DocumentSegment; after: DocumentSegment };
  basis: MatchBasis;
}

export type ViewId ='dashboard' | 'projects' | 'translation' | 'termbases' | 'tms' | 'config' | 'run' | 'results' | 'history' | 'analytics' | 'reports' | 'ai' | 'settings';

/** The two screens that list findings (one component, QaResultsScreen): each has its own filters and sort. */
export type IssueScreen = 'results' | 'translation';

export interface IssueView {
  filters: IssueFilters;
  sort: IssueSort;
  /**
   * Counts the times another screen opened this one on findings (showIssues) or on one finding (openInTranslation):
   * the screen then shows them, also when it was kept open with other filters. `reveal`: on the selected finding.
   */
  request: number;
  reveal: boolean;
}

const NEW_VIEW: IssueView = { filters: EMPTY_FILTERS, sort: DEFAULT_SORT, request: 0, reveal: false };

/** A new run or project: the filters of both screens (and the sort, `sort`) start again; requests keep counting. */
const clearedViews = (views: Record<IssueScreen, IssueView>, sort = false): Record<IssueScreen, IssueView> => ({
  results: { ...views.results, filters: EMPTY_FILTERS, ...(sort ? { sort: DEFAULT_SORT } : {}) },
  translation: { ...views.translation, filters: EMPTY_FILTERS, ...(sort ? { sort: DEFAULT_SORT } : {}) },
});

/** Trados batch tasks started from Fidelis (Update Main Translation Memories, Generate Target Translations). */
export interface BatchRunState {
  projectId: string;
  projectName: string;
  running: boolean;
  percent: number;
  message?: string;
  result?: TradosBatchResult;
  error?: string;
  startedAt: string;
  finishedAt?: string;
  /** Set when the tasks ran on selected files only. */
  fileCount?: number;
}

export type DialogId = 'selectProject' | 'commandPalette' | 'shortcuts' | null;

export interface Toast {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
  /** Error toasts: the entry in the diagnostic log (Settings > Diagnostics & Logs). */
  reference?: string;
}

/** Error toasts are written to the diagnostic log; error and component make the entry more useful. */
export type ToastRequest = Omit<Toast, 'id'> & { error?: unknown; component?: string };

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: 'default' | 'danger';
  resolve: (confirmed: boolean) => void;
}

export interface ActiveRunState {
  runId: string;
  projectId: string;
  projectName: string;
  profileName: string;
  progress: QaProgress;
  /** Set when the run completed and its results were saved. */
  resultRunId?: string;
}

interface AppState {
  booted: boolean;
  bootError?: string;
  view: ViewId;
  dialog: DialogId;
  confirmRequest: ConfirmRequest | null;
  settings: AppSettings;
  session: SessionState;

  recentProjects: ProjectSummary[];
  project: TradosProject | null;
  projectLoading: boolean;
  /** Why the last project could not be opened (cleared when a project opens). */
  projectError: string | null;
  /** Inside Trados: whether the Trados API answers. Null outside Trados. */
  hostStatus: HostStatus | null;
  /** Files changed in Trados since the current QA run was made (its findings may be outdated). */
  staleFileIds: string[];
  /** Increases when a document changes in Trados; the segment view reloads on it. */
  documentRevision: number;
  /** The same per file (file id): Same Source reads again only the files that changed. */
  fileRevisions: Record<string, number>;
  batchRun: BatchRunState | null;
  /** Segment status last chosen while the app is open (edit or bulk Set status); the default for the next edit. */
  lastSegmentStatus: SegmentConfirmationLevel | null;
  /** Increases when a termbase entry is changed through Fidelis; the Termbase panel searches again on it. */
  terminologyRevision: number;
  /** Fix with AI in progress (segments corrected so far). */
  aiFixProgress: { done: number; total: number } | null;
  /** The segments the last Fix with AI changed (shown above the findings, with Undo). */
  lastAiFixes: AiFixChange[];
  /** Fix with AI was asked to stop after the segment in progress. */
  aiFixStopRequested: boolean;
  /**
   * Edits typed in a segment editor and not applied yet (key: segmentEditKey). Kept when the editor
   * closes without Cancel (another finding, file or view), and offered again for the same segment
   * as long as the segment has not changed in Trados (signature).
   */
  segmentDrafts: Record<string, { text: string; signature: string; confirmation: SegmentConfirmationLevel }>;
  /** Created filter of the project lists (Select Trados project, Projects): one for both, kept for the session. */
  projectCreatedFilter: CreatedFilter;
  /** Translation view filters, kept while switching views and files. */
  /**
   * Edits applied to a document open in the Trados Editor and not saved yet (key: segmentEditKey). QA checks
   * the saved files, so these are shown on the findings as unsaved and re-checked when Trados saves.
   */
  /**
   * Edits into documents open in the Trados Editor, not saved yet; review: mark the segment reviewed once saved;
   * reviewAi: written by Fix with AI, its open AI findings are reviewed once saved.
   */
  pendingEdits: Record<string, { target: string; confirmation: SegmentConfirmationLevel; review?: boolean; reviewAi?: boolean }>;

  profiles: QaProfile[];
  activeProfileId: string;
  config: QaConfiguration;
  ignoreRules: IgnoreRule[];

  aiSettings: AiSettings;
  /** Per provider: stored key and account sign-in, as the host reports them. */
  aiConnections: AiConnectionStatus[];

  runs: QaRun[];
  /** False-positive feedback: findings marked as not an error (kept on this computer, never changing QA rules). */
  falsePositives: FalsePositive[];
  activeRun: ActiveRunState | null;
  /** A QA run on external files is in progress (externalStore): a project run waits for it. */
  externalRunning: boolean;
  currentRunId: string | null;
  issues: QaIssue[];
  issuesLoading: boolean;
  /** Filters and sort of QA Results and of Translation, apart; kept while the app is open (cleared for a new run or project). */
  issueViews: Record<IssueScreen, IssueView>;
  /** The finding being worked on: shared by QA Results and Translation (Open in Translation goes to it). */
  selectedIssueId: string | null;

  reports: ReportRecord[];
  toasts: Toast[];
}

interface AppActions {
  boot(): Promise<void>;
  bootOnce(): Promise<void>;
  navigate(view: ViewId): void;
  openDialog(dialog: Exclude<DialogId, null>): void;
  closeDialog(): void;
  confirm(options: Omit<ConfirmRequest, 'resolve'>): Promise<boolean>;
  resolveConfirm(confirmed: boolean): void;
  toast(toast: ToastRequest): void;
  dismissToast(id: string): void;

  openProject(projectFilePath: string): Promise<boolean>;
  browseForProject(): Promise<void>;
  removeRecentProject(projectId: string): Promise<void>;
  /** Inside Trados: refreshes the project list and revalidates the open project (opens, refreshes or clears it). */
  syncWithTrados(reason: HostSyncReason): Promise<void>;
  /** Shows a file (and segment) in the segment view. */
  /** Inside Trados: opens the file in the Trados Editor and selects the segment. */
  openInEditor(fileId: string, segment?: { paragraphUnitId: string; id: string }): Promise<void>;
  /** A document changed in Trados: Editor state, outdated findings, segment view. */
  noteDocumentChange(change: Pick<TradosEvent, 'projectId' | 'fileIds' | 'isDirty'>): void;
  /** Reports an error; returns true when it means Trados is unreachable (the store then shows the connection banner). */
  reportHostError(error: unknown): boolean;
  /** Inside Trados: runs Update Main Translation Memories, then Generate Target Translations, after a confirmation. */
  /** fileIds: only these files (Projects, selected files); otherwise every file. */
  runFinishTasks(fileIds?: string[]): Promise<void>;
  /**
   * Looks again at the target files reported as not written (last batch, corrected files): on a synced or network
   * drive a new target can show a moment after Trados wrote it. Read-only; the lists and the run are updated.
   */
  recheckTargets(): Promise<void>;
  rememberSegmentStatus(confirmation: SegmentConfirmationLevel): void;
  /**
   * Inside Trados, with AI connected: asks the AI model for a corrected translation of each finding's segment,
   * checks that the tags are unchanged and writes it (one write per file, or the open Editor document).
   */
  fixWithAi(issues: QaIssue[]): Promise<AiFixChange[]>;
  /** Puts back the translation and status a Fix with AI replaced. */
  undoAiFix(change: AiFixChange): Promise<boolean>;
  dismissAiFixes(): void;
  stopAiFix(): void;
  /** Segments whose translation was just written through Fidelis: counted as corrections on the current run. */
  recordCorrections(file: ProjectFile, segments: { paragraphUnitId: string; id: string }[], by: 'edit' | 'ai'): void;
  /**
   * Writes reviewed corrections (Apply to matching segments, Bulk Termbase Correction), one file at a time: each
   * segment read again first (a segment changed since is skipped), one verified write per closed file (each segment
   * on its own when that write fails), the open Editor document segment by segment; then recorded and re-checked.
   */
  applyCorrections(edits: CorrectionEdit[], by: 'edit' | 'ai'): Promise<CorrectionOutcome[]>;
  /** AI for a correction the user started: the sign-in or key, the content approval and a model; null when not used. */
  prepareAi(purpose: string): Promise<AiAuthMethod | null>;
  /** Apply to matching segments: the review of one segment's translation for the other segments (null: closed). */
  matchingCorrection: MatchingRequest | null;
  openMatchingCorrection(request: MatchingRequest): void;
  closeMatchingCorrection(): void;
  /** Bulk Termbase Correction of one termbase entry (null: closed). */
  termCorrection: TermEntrySpec | null;
  openTermCorrection(spec: TermEntrySpec): void;
  closeTermCorrection(): void;
  setSegmentDraft(key: string, draft: { text: string; signature: string; confirmation: SegmentConfirmationLevel } | null): void;
  setProjectCreatedFilter(filter: CreatedFilter): void;
  /** A termbase entry was changed or deleted through Termbase Management. */
  termbaseChanged(): void;
  /** Inside Trados: sets the status of the findings' segments, one write per file (or the open Editor document). True when done. */
  setSegmentStatus(issues: QaIssue[], confirmation: SegmentConfirmationLevel): Promise<boolean>;
  /**
   * After segments were edited or got another status (from any view): saved to the file, they are re-checked
   * now; applied to an open Editor document, they are shown as unsaved and re-checked when Trados saves it.
   */
  /** review: the user's own edit; the segment is marked reviewed once it is saved (not for Fix with AI or status changes). */
  segmentsSaved(file: ProjectFile, segments: DocumentSegment[], inEditor: boolean, options?: { quiet?: boolean; review?: boolean }): Promise<{ fixed: number; added: number } | null>;
  /** After the document was saved in Trados: re-checks the edits made through Fidelis in it. */
  recheckPendingEdits(file: ProjectFile): Promise<void>;
  /** Re-checks saved segments against the current run and updates its findings and totals. */
  recheckSegments(file: ProjectFile, segments: { paragraphUnitId: string; id: string }[], options?: { quiet?: boolean }): Promise<{ fixed: number; added: number } | null>;

  setCheckEnabled(checkId: string, enabled: boolean): void;
  setCheckSeverity(checkId: string, severity: Severity): void;
  setCheckOption(checkId: string, optionId: string, value: CheckOptionValue): void;
  setCategoryEnabled(categoryId: QaCategoryId, enabled: boolean): void;
  setAllChecksEnabled(enabled: boolean): void;
  resetConfigToDefault(): void;
  revertConfig(): void;
  setScope(patch: Partial<QaScope>): void;
  upsertCustomRule(rule: CustomCheckRule): void;
  deleteCustomRule(ruleId: string): void;
  loadProfile(profileId: string): void;
  saveProfile(): Promise<void>;
  saveProfileAs(name: string, description: string): Promise<void>;
  deleteProfile(profileId: string): Promise<void>;

  addIgnoreRule(rule: Omit<IgnoreRule, 'id' | 'createdAt'>): Promise<void>;
  removeIgnoreRule(ruleId: string): Promise<void>;

  /** keyFor: the provider a new or removed key belongs to (default: the default provider). */
  saveAiSettings(settings: AiSettings, apiKey?: string | null, keyFor?: AiProviderId): Promise<void>;
  refreshAiConnections(): Promise<void>;

  /** fileIds: only these files (Projects, selected files); otherwise every file of the project. */
  startRun(options?: { fileIds?: string[] }): Promise<void>;
  cancelRun(): void;
  dismissRun(): void;
  openRun(runId: string, options?: { navigate?: boolean }): Promise<void>;
  /** Removes the runs the QA history settings no longer keep (never a project's latest run nor the run open); how many. */
  pruneHistory(): Promise<number>;

  setFilters(patch: Partial<IssueFilters>, screen: IssueScreen): void;
  resetFilters(screen: IssueScreen): void;
  /** Opens QA Results (or Translation) on these findings: that screen's filters start from them. */
  showIssues(filters: Partial<IssueFilters>, screen?: IssueScreen): void;
  /** Opens Translation on one finding, with its details; filters that would hide it are cleared there. */
  openInTranslation(issueId: string): void;
  setSort(sort: IssueSort, screen: IssueScreen): void;
  selectIssue(issueId: string | null): void;
  updateIssueStatus(issueIds: string[], status: IssueStatus): Promise<void>;
  setIssueNote(issueId: string, note: string): Promise<void>;
  /** Marks a finding as a false positive (ignored), with an optional explanation; recorded for later analysis. */
  markFalsePositive(issueId: string, note?: string): Promise<void>;
  /** Removes every false-positive record (findings already ignored stay ignored). */
  clearFalsePositives(): void;

  generateReport(request: ReportRequest): Promise<ReportRecord | null>;
  downloadReport(record: ReportRecord): Promise<void>;
  deleteReport(reportId: string): Promise<void>;

  updateSettings(patch: Partial<AppSettings>): Promise<void>;
  resetDemoData(): Promise<void>;
  /** Live mode: re-reads "Reference Files" and "Settings & Templates" and refreshes projects and profiles. */
  rescanLocalData(): Promise<void>;
}

export type AppStore = AppState & AppActions;

/**
 * boot: Fidelis opened. projectChanged: another project was selected in the Trados Projects view.
 * projectsChanged: projects were added to or removed from the Trados list. documentsChanged: a
 * document was opened, closed or saved in the Editor. recover: retry while Trados does not answer.
 */
export type HostSyncReason = 'boot' | 'projectChanged' | 'documentsChanged' | 'manual' | 'recover' | 'projectsChanged';

let runHandle: QaRunHandle | null = null;
let bootPromise: Promise<void> | null = null;
/** Trados syncs run one at a time; a sync requested during a QA run waits for the run to end. */
let hostSync: Promise<void> = Promise.resolve();
/** Settings saves run one at a time, each with the latest settings. */
let settingsSave: Promise<unknown> = Promise.resolve();
let deferredSync: HostSyncReason | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let scheduledReason: HostSyncReason | null = null;
let recoveryTimer: ReturnType<typeof setInterval> | null = null;
/** Counts connection losses, so a sync can tell whether Trados stopped answering while it ran. */
let connectionLosses = 0;
const RECOVERY_INTERVAL_MS = 10_000;

/** A stronger reason does everything a weaker one does (projectsChanged only refreshes the list). */
const REASON_RANK: Record<HostSyncReason, number> = { projectsChanged: 0, documentsChanged: 1, manual: 1, recover: 1, projectChanged: 2, boot: 3 };
function strongerReason(a: HostSyncReason | null, b: HostSyncReason): HostSyncReason {
  return a !== null && REASON_RANK[a] >= REASON_RANK[b] ? a : b;
}

/**
 * The sign-in the next AI requests use: the saved one when it works. When the account cannot be used,
 * the provider's API key only if fallback is on and the user agrees (API requests are billed); never silently.
 */
async function chooseAiMethod(get: () => AppStore, purpose: string): Promise<AiAuthMethod | null> {
  const method = await chooseSignIn(get, purpose);
  return method && (await approveContent(get, purpose, method)) ? method : null;
}

/**
 * Segment text goes to a provider only after the user allowed it for that provider (organization and content owner
 * policy); asked once per provider, withdrawn in AI Settings.
 */
async function approveContent(get: () => AppStore, purpose: string, method: AiAuthMethod): Promise<boolean> {
  const { aiSettings } = get();
  if (aiSettings.approvedProviders.includes(aiSettings.provider)) return true;
  const via = connectionLabel(connectionFor(aiSettings, method));
  const ok = await get().confirm({
    title: 'Send translations to this AI provider?',
    message: `${purpose === 'Fix with AI' || purpose === 'Termbase correction' ? purpose : 'The AI checks'} send the source and translation of segments (and their findings or termbase entry) to ${via}. Allow this only if your organization’s and the content owner’s policies permit sending this content to that provider. You can withdraw it in AI Settings.`,
    confirmLabel: 'Allow and continue',
  });
  if (!ok) {
    get().toast({ tone: 'info', title: `AI not used for ${purpose}`, description: 'Sending segment text to the provider was not allowed.' });
    return false;
  }
  const current = get().aiSettings;
  const saved = await services.ai.saveSettings({ ...current, approvedProviders: [...current.approvedProviders, current.provider] });
  useAppStore.setState({ aiSettings: saved });
  logInfo('ai', 'Sending segment text to an AI provider allowed', { context: { provider: current.provider } });
  return true;
}

async function chooseSignIn(get: () => AppStore, purpose: string): Promise<AiAuthMethod | null> {
  if (services.ai.getConnections) await get().refreshAiConnections().catch(() => undefined);
  const { aiSettings, aiConnections } = get();
  if (aiReady(aiSettings, aiConnections)) return aiSettings.method;
  if (aiSettings.method !== 'account') return null;
  const reason = accountProblem(aiSettings, aiConnections);
  if (aiSettings.fallbackToApiKey && aiReady(aiSettings, aiConnections, 'apiKey')) {
    const ok = await get().confirm({
      title: 'Your ChatGPT plan cannot be used',
      message: `${reason} Use your OpenAI API key for ${purpose} instead? Requests made with the API key are billed to your OpenAI API account, not your ChatGPT plan.`,
      confirmLabel: 'Use the API key',
    });
    if (ok) {
      logInfo('ai', 'ChatGPT plan unavailable: the user chose the API key', { context: { purpose } });
      return 'apiKey';
    }
  }
  get().toast({ tone: 'warning', title: `AI not used for ${purpose}`, description: `${reason} Connect your ChatGPT account in AI Settings${aiSettings.fallbackToApiKey ? '' : ', or switch to an API key'}.` });
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const useAppStore = create<AppStore>()((set, get) => {
  /** Pending edits whose re-check is running (Fidelis's Save and Trados' documentSaved event both ask for it). */
  const rechecking = new Set<string>();
  /** Re-checked findings are saved one after the other, each time with the run as it is then. */
  let runSaves = Promise.resolve();
  const saveRunNow = (runId: string) => {
    runSaves = runSaves
      .then(() => {
        const run = get().runs.find((r) => r.id === runId);
        if (run && get().currentRunId === runId) return services.results.saveRun(run, get().issues);
      })
      .catch((error) => get().toast({ tone: 'error', title: 'The re-checked findings could not be saved', description: error instanceof Error ? error.message : String(error), error, component: 'qa' }));
    return runSaves;
  };
  /**
   * Writes to the run's findings one after the other, in the queue of the re-check saves: a status change reads
   * the stored findings and writes them back, so running beside a save it would put back the older findings.
   */
  const writeInOrder = <T,>(write: () => Promise<T>): Promise<T> => {
    const result = runSaves.then(write);
    runSaves = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  /** The user's saved edits: their segments count as reviewed on the current run (kept with the run, so restarts keep it). */
  const markReviewed = async (file: ProjectFile, refs: { paragraphUnitId: string; id: string }[]) => {
    const run = get().runs.find((r) => r.id === get().currentRunId);
    if (!run || run.projectId !== get().project?.id || refs.length === 0) return;
    const at = new Date().toISOString();
    const existing = new Map((run.corrections ?? []).map((c) => [segmentEditKey(c.fileId, c.paragraphUnitId, c.segmentId), c]));
    const marked = refs.map((r) => ({
      ...(existing.get(segmentEditKey(file.id, r.paragraphUnitId, r.id)) ?? { fileId: file.id, fileName: file.name, paragraphUnitId: r.paragraphUnitId, segmentId: r.id, by: 'edit' as const, at }),
      reviewedAt: at,
    }));
    const corrections = addCorrections(run.corrections, marked);
    set({ runs: get().runs.map((r) => (r.id === run.id ? { ...r, corrections } : r)) });
    await saveRunNow(run.id);
  };

  /** The user saved the segment: its findings still open are reviewed; findings the re-check added for this edit stay open (New). */
  const reviewSavedFindings = async (file: ProjectFile, refs: { paragraphUnitId: string; id: string }[], since: string) => {
    const keys = new Set(refs.map((r) => segmentEditKey(file.id, r.paragraphUnitId, r.id)));
    const ids = get()
      .issues.filter((i) => i.status === 'open' && keys.has(segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId)) && !(i.addedAt && i.addedAt >= since))
      .map((i) => i.id);
    if (ids.length > 0) await get().updateIssueStatus(ids, 'reviewed');
  };
  const persistSession = (patch: Partial<SessionState>) => {
    const session = { ...get().session, ...patch };
    set({ session });
    void services.settings.saveSession(session);
  };

  const updateConfig = (mutate: (draft: QaConfiguration) => void) => {
    const next = cloneConfiguration(get().config);
    mutate(next);
    set({ config: next });
  };

  // Unsaved edits to the checks are never replaced by a profile change.
  const hasUnsavedChecks = () => {
    const active = get().profiles.find((p) => p.id === get().activeProfileId);
    return active ? JSON.stringify(normalizeConfiguration(active.configuration)) !== JSON.stringify(get().config) : false;
  };

  /** The default QA profile of Settings, for the open project: when it is opened and when the setting changes. */
  const applyDefaultProfile = (project: TradosProject) => {
    const { profiles, activeProfileId, settings } = get();
    const projectProfiles = settings.defaultProfileId === PROJECT_PROFILE_ID || isTradosProfileId(settings.defaultProfileId);
    const wanted = projectProfiles
      ? ((project.qaProfileId && profiles.find((p) => p.id === project.qaProfileId)) || profiles.find((p) => p.id === DEFAULT_PROFILE_ID))
      : profiles.find((p) => p.id === settings.defaultProfileId);
    if (!wanted || wanted.id === activeProfileId) return;
    if (hasUnsavedChecks()) {
      get().toast({ tone: 'warning', title: `QA profile “${wanted.name}” not applied`, description: 'The checks have unsaved changes. Save or revert them in QA Configuration, then load the profile.' });
      return;
    }
    set({ activeProfileId: wanted.id, config: normalizeConfiguration(wanted.configuration) });
    persistSession({ activeProfileId: wanted.id });
    get().toast({
      tone: 'info',
      title: `QA profile: ${wanted.name}`,
      description: projectProfiles && wanted.id === project.qaProfileId ? 'Checks follow the QA settings stored in the Trados project.' : 'The default QA profile of Settings.',
    });
  };

  let warnedTradosChange = '';
  /**
   * The profiles as stored now (call after the project was read again). QA settings changed in Trados
   * (Project Settings > Verification) apply at once when that project's profile is active.
   */
  const refreshProfiles = async () => {
    const before = get().profiles.find((p) => p.id === get().activeProfileId);
    const unsaved = hasUnsavedChecks();
    const profiles = await services.profiles.listProfiles();
    set({ profiles });
    const after = profiles.find((p) => p.id === get().activeProfileId);
    if (!before || !after || !isTradosProfileId(after.id)) return;
    const changed = JSON.stringify(normalizeConfiguration(after.configuration));
    if (JSON.stringify(normalizeConfiguration(before.configuration)) === changed) return;
    if (unsaved) {
      if (warnedTradosChange !== changed) {
        warnedTradosChange = changed;
        get().toast({ tone: 'warning', title: 'QA settings changed in Trados', description: 'The checks have unsaved changes, so they were kept. Revert them in QA Configuration to use the new Trados settings.' });
      }
      return;
    }
    set({ config: normalizeConfiguration(after.configuration) });
    logInfo('settings', 'Trados QA settings changed: checks updated', { context: { profile: after.id } });
    get().toast({ tone: 'info', title: 'QA settings updated from Trados', description: `${after.name}: the checks follow the settings changed in Trados.` });
  };

  const refreshRecent = async () => {
    const recentProjects = await services.projects.listRecentProjects();
    if (JSON.stringify(recentProjects) !== JSON.stringify(get().recentProjects)) set({ recentProjects });
  };

  const finishRun = async (outcome: Awaited<QaRunHandle['done']>, runId: string) => {
    if (outcome.status === 'completed') {
      // Findings marked false positive before (same file, check, source, translation, message) are ignored again.
      outcome = { ...outcome, issues: applyFalsePositives(outcome.issues, get().falsePositives, outcome.run.projectId) };
      await services.results.saveRun(outcome.run, outcome.issues);
      const runs = await services.results.listRuns();
      const current = get().activeRun;
      set({
        runs,
        currentRunId: outcome.run.id,
        issues: outcome.issues,
        issueViews: clearedViews(get().issueViews),
        selectedIssueId: null,
        staleFileIds: [],
        activeRun: current && current.runId === runId ? { ...current, resultRunId: outcome.run.id } : current,
      });
      persistSession({ lastRunByProject: { ...get().session.lastRunByProject, [outcome.run.projectId]: outcome.run.id } });
      void refreshRecent().catch(reportHostError);
      // The QA history settings: older runs beyond what is kept are removed now.
      void get().pruneHistory().catch(reportHostError);
      // The QA Run screen shows the finished run itself (and the sidebar's run card): the toast is for other screens.
      if (get().view !== 'run') {
        get().toast({
          tone: outcome.run.summary.errors > 0 ? 'warning' : 'success',
          title: `QA run #${outcome.run.number} complete`,
          description: `${outcome.run.summary.totalIssues.toLocaleString('en-US')} issues · ${outcome.run.summary.errors.toLocaleString('en-US')} critical`,
        });
      }
    } else if (outcome.status === 'failed') {
      get().toast({ tone: 'error', title: 'QA run failed', description: outcome.error, component: 'qa' });
    }
  };

  /** Trados raises several events for one action (e.g. closing all documents): sync once they settle. */
  const scheduleHostSync = (reason: HostSyncReason) => {
    scheduledReason = strongerReason(scheduledReason, reason);
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const next = scheduledReason ?? reason;
      scheduledReason = null;
      syncTimer = null;
      void get().syncWithTrados(next);
    }, 400);
  };

  /** Trados stopped answering: keep the last loaded state on screen, retry until it answers again. */
  const markUnavailable = (message?: string) => {
    if (!recoveryTimer) logWarning('bridge', 'Trados Studio is not answering', { context: { reason: message } });
    connectionLosses++;
    set({ hostStatus: { state: 'unavailable', message, lastSyncAt: get().hostStatus?.lastSyncAt } });
    recoveryTimer ??= setInterval(() => void get().syncWithTrados('recover'), RECOVERY_INTERVAL_MS);
  };

  /** True when the error means Trados is unreachable (other errors are reported by the caller). */
  const reportHostError = (error: unknown): boolean => {
    if (!(error instanceof TradosUnavailableError)) return false;
    markUnavailable(error.message);
    return true;
  };

  const syncOnce = async (reason: HostSyncReason) => {
    if (!services.hostStatus) return;
    if (get().activeRun?.progress.phase === 'running') {
      if (reason === 'projectChanged' && deferredSync !== 'projectChanged') {
        get().toast({ tone: 'info', title: 'Another project was selected in Trados', description: 'Fidelis switches to it when the current QA run ends.' });
      }
      deferredSync = strongerReason(deferredSync, reason);
      return;
    }
    let status: HostStatus;
    try {
      status = await services.hostStatus();
    } catch (error) {
      get().toast({ tone: 'error', title: 'Could not read the Trados project list', description: errorMessage(error), error, component: 'projects' });
      return;
    }
    if (status.state === 'unavailable') {
      markUnavailable(status.message);
      return;
    }
    // Trados answers again: normal functionality returns only after the project is revalidated.
    const losses = connectionLosses;
    try {
      await refreshRecent();
      const { project, recentProjects, session } = get();
      const listed = (id: string | null | undefined) => (id ? recentProjects.find((p) => p.id.toLowerCase() === id.toLowerCase() && !p.error) : undefined);
      let target: ProjectSummary | undefined;
      if (project && !listed(project.id)) {
        set({ project: null, currentRunId: null, issues: [], selectedIssueId: null, issueViews: clearedViews(get().issueViews), staleFileIds: [], pendingEdits: {}, lastAiFixes: [] });
        get().toast({ tone: 'warning', title: `${project.name} is no longer in Trados Studio`, description: 'It was removed from the Trados project list.' });
      } else if (project && reason === 'projectChanged' && status.currentProjectId && status.currentProjectId !== project.id) {
        target = listed(status.currentProjectId);
      } else if (project && reason !== 'projectsChanged') {
        // Same project: saved files, Editor state and QA settings as Trados has them now. (Most events change nothing:
        // the same object then, so the screens do not work everything out again.)
        try {
          const fresh = await services.projects.getProject(project.id);
          if (JSON.stringify(fresh) !== JSON.stringify(project)) set({ project: fresh });
          await refreshProfiles();
        } catch (error) {
          if (reportHostError(error)) return;
          set({ project: null, currentRunId: null, issues: [], selectedIssueId: null, issueViews: clearedViews(get().issueViews), staleFileIds: [], pendingEdits: {}, lastAiFixes: [] });
          get().toast({ tone: 'error', title: `Could not read ${project.name}`, description: errorMessage(error), error, component: 'projects' });
        }
      }
      if (!get().project && !target) target = listed(status.currentProjectId) ?? (reason === 'boot' ? listed(session.lastProjectId) : undefined);
      if (target) {
        const opened = await get().openProject(target.projectFilePath);
        if (connectionLosses !== losses) return;
        if (opened && reason === 'projectChanged') get().toast({ tone: 'info', title: `Now checking ${target.name}`, description: 'It was selected in the Trados Projects view.' });
      }
      set({ hostStatus: { ...status, lastSyncAt: new Date().toISOString() } });
      if (recoveryTimer) logInfo('bridge', 'Trados Studio answers again');
      if (recoveryTimer) clearInterval(recoveryTimer);
      recoveryTimer = null;
    } catch (error) {
      if (!reportHostError(error)) get().toast({ tone: 'error', title: 'Could not refresh from Trados', description: errorMessage(error), error, component: 'projects' });
    }
  };

  return {
    booted: false,
    view: 'dashboard',
    dialog: null,
    confirmRequest: null,
    settings: defaultAppSettings(),
    session: { lastRunByProject: {} },
    recentProjects: [],
    project: null,
    projectLoading: false,
    projectError: null,
    hostStatus: null,
    staleFileIds: [],
    documentRevision: 0,
    fileRevisions: {},
    batchRun: null,
    lastSegmentStatus: null,
    terminologyRevision: 0,
    aiFixProgress: null,
    lastAiFixes: [],
    aiFixStopRequested: false,
    segmentDrafts: {},
    projectCreatedFilter: NO_CREATED_FILTER,
    pendingEdits: {},
    profiles: [],
    activeProfileId: DEFAULT_PROFILE_ID,
    config: createDefaultConfiguration(),
    ignoreRules: [],
    aiSettings: defaultAiSettings(),
    aiConnections: [],
    runs: [],
    falsePositives: localStore.read<FalsePositive[]>('falsePositives', []),
    activeRun: null,
    externalRunning: false,
    currentRunId: null,
    issues: [],
    issuesLoading: false,
    issueViews: { results: NEW_VIEW, translation: NEW_VIEW },
    selectedIssueId: null,
    reports: [],
    toasts: [],

    boot() {
      // React StrictMode runs effects twice in development; boot only once.
      bootPromise ??= get().bootOnce();
      return bootPromise;
    },

    async bootOnce() {
      try {
        const [settings, session, profiles, ignoreRules, aiSettings, aiConnections, recentProjects, runs, reports] = await Promise.all([
          services.settings.getSettings(),
          services.settings.getSession(),
          services.profiles.listProfiles(),
          services.ignoreRules.listRules(),
          services.ai.getSettings(),
          services.ai.getConnections?.() ?? Promise.resolve([]),
          // Inside Trados the list comes from the first sync below, which also handles "Trados not answering".
          services.hostStatus ? Promise.resolve([]) : services.projects.listRecentProjects(),
          services.results.listRuns(),
          services.reports.listReports(),
        ]);
        const activeProfile =
          profiles.find((p) => p.id === session.activeProfileId) ??
          profiles.find((p) => p.id === settings.defaultProfileId) ??
          profiles[0];
        set({
          settings,
          session,
          profiles,
          ignoreRules,
          aiSettings,
          aiConnections,
          recentProjects,
          runs,
          reports,
          activeProfileId: activeProfile.id,
          config: normalizeConfiguration(activeProfile.configuration),
          // The workspace shows now; the project is read behind it (Connecting…, Reading the project…).
          booted: true,
        });
        if (services.hostStatus) {
          services.events?.subscribe((event) => {
            if (event.event === 'projectsChanged') scheduleHostSync('projectsChanged');
            else if (event.event === 'activeProjectChanged') scheduleHostSync('projectChanged');
            else if (event.event === 'documentsChanged') scheduleHostSync('documentsChanged');
            else {
              // documentChanged (edits), documentSaved, saveFailed
              get().noteDocumentChange(event);
              if (event.event === 'documentSaved') {
                scheduleHostSync('documentsChanged');
                const saved = new Set((event.fileIds ?? []).map((id) => `f_${id}`.toLowerCase()));
                for (const file of get().project?.files.filter((f) => saved.has(f.id.toLowerCase())) ?? []) void get().recheckPendingEdits(file);
              }
              if (event.event === 'saveFailed') get().toast({ tone: 'error', title: 'Trados could not save the document', description: event.message, component: 'editor' });
            }
          });
          await get().syncWithTrados('boot');
        } else {
          const lastProject = recentProjects.find((p) => p.id === session.lastProjectId);
          if (settings.openLastProjectOnStartup && lastProject) {
            await get().openProject(lastProject.projectFilePath);
          }
        }
      } catch (error) {
        set({ bootError: errorMessage(error) });
      } finally {
        set({ booted: true });
      }
    },

    navigate(view) {
      set({ view, dialog: null });
    },

    openDialog(dialog) {
      set({ dialog });
    },

    closeDialog() {
      set({ dialog: null });
    },

    confirm(options) {
      return new Promise<boolean>((resolve) => {
        get().confirmRequest?.resolve(false);
        set({ confirmRequest: { ...options, resolve } });
      });
    },

    resolveConfirm(confirmed) {
      const request = get().confirmRequest;
      set({ confirmRequest: null });
      request?.resolve(confirmed);
    },

    toast({ error, component, ...toast }) {
      const id = makeId('toast');
      if (toast.tone === 'error') {
        // Every error shown is logged; it keeps the reference of the logged failure behind it (plug-in or engine), if any.
        const known = toast.reference ?? referenceOf(error) ?? recentReference(toast.description);
        toast.reference = log('ERROR', component ?? 'app', toast.description ? `${toast.title}: ${toast.description}` : toast.title, { error, correlationId: known });
      }
      const toasts = [...get().toasts, { ...toast, id }];
      // At most four: the oldest leaves first, errors last (they stay until closed).
      while (toasts.length > 4) toasts.splice(Math.max(0, toasts.findIndex((t) => t.tone !== 'error')), 1);
      set({ toasts });
      if (toast.tone !== 'error') setTimeout(() => get().dismissToast(id), toast.tone === 'warning' ? 8000 : 4200);
    },

    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },

    // -------------------------------------------------------------- projects

    async openProject(projectFilePath) {
      if (get().activeRun?.progress.phase === 'running') {
        get().toast({ tone: 'warning', title: 'A QA run is in progress', description: 'Wait for it to finish or cancel it before switching projects.' });
        return false;
      }
      if (get().aiFixProgress) {
        get().toast({ tone: 'warning', title: 'Fix with AI is writing to this project', description: 'Wait for it to finish or stop it before switching projects.' });
        return false;
      }
      set({ projectLoading: true });
      try {
        const project = await services.projects.openProject(projectFilePath);
        logInfo('projects', 'Project opened', { context: { files: project.files.length, source: project.sourceLanguage, targets: project.targetLanguages.join(' ') } });
        const { runs, session } = get();
        const projectRuns = runs.filter((r) => r.projectId === project.id);
        const remembered = projectRuns.find((r) => r.id === session.lastRunByProject[project.id]);
        const runToShow = remembered ?? projectRuns[0];
        set({
          project,
          projectLoading: false,
          projectError: null,
          currentRunId: null,
          issues: [],
          issueViews: clearedViews(get().issueViews),
          selectedIssueId: null,
          staleFileIds: [],
          lastAiFixes: [],
          config: get().config.scope.targetLanguages.length > 0 ? { ...get().config, scope: { ...get().config.scope, targetLanguages: [] } } : get().config,
        });
        persistSession({ lastProjectId: project.id });
        void refreshRecent().catch(reportHostError);
        // A project's Trados profile is listed once its folder is known (in Trados: once the project became active),
        // with the QA settings the project has now.
        await refreshProfiles();
        // The default QA profile of Settings applies to every project opened.
        applyDefaultProfile(project);
        if (runToShow) await get().openRun(runToShow.id, { navigate: false });
        return true;
      } catch (error) {
        set({ projectLoading: false, projectError: errorMessage(error) });
        if (!reportHostError(error)) get().toast({ tone: 'error', title: 'Could not open project', description: errorMessage(error), error, component: 'projects' });
        return false;
      }
    },

    async browseForProject() {
      const path = await services.platform.pickProjectFile();
      if (!path) return;
      const opened = await get().openProject(path);
      if (opened) {
        get().closeDialog();
        get().toast({ tone: 'success', title: `Opened ${get().project?.name ?? 'project'}`, description: services.mode === 'mock' ? 'Mock mode: file contents are simulated.' : undefined });
      }
    },

    async removeRecentProject(projectId) {
      await services.projects.removeRecentProject(projectId);
      await refreshRecent();
    },

    syncWithTrados(reason) {
      hostSync = hostSync.then(() => syncOnce(reason)).catch((error: unknown) => {
        // Only an unanswered bridge means "Trados unavailable"; anything else is a bug to surface.
        if (reportHostError(error)) return;
        console.error(error);
        get().toast({ tone: 'error', title: 'Unexpected error while reading from Trados', description: errorMessage(error), error, component: 'projects' });
      });
      return hostSync;
    },

    async openInEditor(fileId, segment) {
      const project = get().project;
      const file = project?.files.find((f) => f.id === fileId);
      if (!project || !file) return;
      if (get().hostStatus?.state !== 'ready') {
        get().toast({ tone: 'error', title: 'Trados Studio is not available', description: 'The Editor can be opened again once Trados answers.', component: 'editor' });
        return;
      }
      try {
        const { positioned } = await services.documents.openInEditor(project, file, segment);
        get().toast({
          tone: positioned || !segment ? 'success' : 'info',
          title: `${file.name} is open in the Trados Editor`,
          description: segment ? (positioned ? `Segment ${segment.id} is selected.` : `Go to segment ${segment.id} if the Editor did not select it.`) : undefined,
        });
      } catch (error) {
        if (!reportHostError(error)) get().toast({ tone: 'error', title: 'Could not open the Trados Editor', description: errorMessage(error), error, component: 'editor' });
      }
    },

    noteDocumentChange({ projectId, fileIds, isDirty }) {
      const project = get().project;
      if (!project || !projectId || `prj_${projectId}`.toLowerCase() !== project.id.toLowerCase()) return;
      const changed = new Set((fileIds ?? []).map((id) => `f_${id}`.toLowerCase()));
      const ids = project.files.filter((f) => changed.has(f.id.toLowerCase())).map((f) => f.id);
      if (ids.length === 0) return;
      set({
        project: { ...project, files: project.files.map((f) => (ids.includes(f.id) ? { ...f, editorState: isDirty ? 'unsaved' : 'open' } : f)) },
        staleFileIds: get().currentRunId ? [...new Set([...get().staleFileIds, ...ids])] : get().staleFileIds,
        documentRevision: get().documentRevision + 1,
        fileRevisions: { ...get().fileRevisions, ...Object.fromEntries(ids.map((id) => [id, (get().fileRevisions[id] ?? 0) + 1])) },
      });
    },

    reportHostError(error) {
      return reportHostError(error);
    },

    async segmentsSaved(file, segments, inEditor, options) {
      if (segments.length === 0) return null;
      if (inEditor) {
        // Not saved yet: the review mark waits for Trados' save (recheckPendingEdits).
        const pending = { ...get().pendingEdits };
        for (const s of segments) {
          const key = segmentEditKey(file.id, s.paragraphUnitId, s.id);
          pending[key] = { target: s.target, confirmation: s.confirmation, review: options?.review || pending[key]?.review, reviewAi: pending[key]?.reviewAi };
        }
        set({ pendingEdits: pending });
        return null;
      }
      const refs = segments.map((s) => ({ paragraphUnitId: s.paragraphUnitId, id: s.id }));
      if (!options?.review) return get().recheckSegments(file, refs, options);
      const since = new Date().toISOString();
      await markReviewed(file, refs);
      const result = await get().recheckSegments(file, refs, options);
      await reviewSavedFindings(file, refs, since);
      return result;
    },

    async recheckPendingEdits(file) {
      const keys = Object.keys(get().pendingEdits).filter((key) => key.startsWith(`${file.id}\u0001`) && !rechecking.has(key));
      if (keys.length === 0) return;
      for (const key of keys) rechecking.add(key);
      try {
        const refs = (list: string[]) => list.map((key) => key.split('\u0001')).map(([, paragraphUnitId, id]) => ({ paragraphUnitId, id }));
        // Trados saved the document: the user's edits in it are saved now.
        const reviewed = keys.filter((key) => get().pendingEdits[key]?.review);
        const aiFixed = new Set(keys.filter((key) => get().pendingEdits[key]?.reviewAi));
        const since = new Date().toISOString();
        if (reviewed.length > 0) await markReviewed(file, refs(reviewed));
        await get().recheckSegments(file, refs(keys));
        if (reviewed.length > 0) await reviewSavedFindings(file, refs(reviewed), since);
        // Fix with AI wrote these segments: their AI findings are reviewed now that the correction is saved.
        const aiIds = get()
          .issues.filter((i) => i.origin === 'ai' && i.status === 'open' && aiFixed.has(segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId)))
          .map((i) => i.id);
        if (aiIds.length > 0) await get().updateIssueStatus(aiIds, 'reviewed');
      } finally {
        for (const key of keys) rechecking.delete(key);
      }
    },

    async recheckSegments(file, refs, options) {
      const { project, runs, currentRunId, config, ignoreRules } = get();
      const run = runs.find((r) => r.id === currentRunId);
      const engine = services.engine;
      if (!project || !run || run.projectId !== project.id || !engine.recheckSegments || refs.length === 0 || !run.files.some((f) => f.fileId === file.id)) return null;
      try {
        const result = await engine.recheckSegments({ project, run, configuration: config, ignoreRules, file, segments: refs });
        // The user may have opened another run meanwhile: its findings are not touched.
        if (get().currentRunId !== run.id) return null;
        // Read and write the findings in one step: another re-check finishing meanwhile is not overwritten.
        const merged = mergeRechecked(get().issues, result);
        const latest = get().runs.find((r) => r.id === run.id) ?? run;
        const updated = { ...recountRun(latest, merged.issues), findingsResolved: (latest.findingsResolved ?? 0) + merged.fixed };
        const pending = { ...get().pendingEdits };
        for (const r of refs) delete pending[segmentEditKey(file.id, r.paragraphUnitId, r.id)];
        const nextRuns = get().runs.map((r) => (r.id === run.id ? updated : r));
        set({ issues: merged.issues, runs: nextRuns, recentProjects: withLastRun(get().recentProjects, nextRuns), pendingEdits: pending });
        await saveRunNow(run.id);
        if (!options?.quiet) {
          const what = refs.length === 1 ? `segment ${refs[0].id}` : `${refs.length} segments`;
          const changes = [merged.fixed > 0 && `${merged.fixed} issue${merged.fixed === 1 ? '' : 's'} fixed`, merged.added > 0 && `${merged.added} new issue${merged.added === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
          get().toast({
            tone: merged.added > 0 ? 'warning' : 'success',
            title: `Re-checked ${what}: ${changes || 'findings unchanged'}`,
            description: 'Consistency and AI findings are updated by the next QA run.',
          });
        }
        return { fixed: merged.fixed, added: merged.added };
      } catch (error) {
        if (!get().reportHostError(error)) get().toast({ tone: 'error', title: 'The edited segment could not be re-checked', description: error instanceof Error ? error.message : String(error), error, component: 'qa' });
        return null;
      }
    },

    async recheckTargets() {
      const { project } = get();
      const check = services.batchTasks?.checkTargets;
      if (!project || !check) return;
      const targetOf = (path: string) => pathKey(path.replace(/\.sdlxliff$/i, ''));
      // Moves the targets now found from the missing list to the written one.
      const moved = <T extends { created: string[]; missing: string[] }>(lists: T, found: Set<string>): T => ({
        ...lists,
        created: [...lists.created, ...lists.missing.filter((m) => found.has(pathKey(m)))],
        missing: lists.missing.filter((m) => !found.has(pathKey(m))),
      });
      try {
        // The last batch: targets newer than its start.
        const batch = get().batchRun;
        const targets = batch?.projectId === project.id ? batch.result?.targets : undefined;
        if (batch?.result && targets && targets.missing.length > 0) {
          const missing = new Set(targets.missing.map(pathKey));
          const files = project.files.filter((f) => missing.has(targetOf(f.path)));
          const found = await check(project, files.map((f) => ({ fileId: f.id, since: batch.result?.startedAt ?? batch.startedAt })));
          const current = get().batchRun;
          if (current?.result?.targets && current.startedAt === batch.startedAt) set({ batchRun: { ...current, result: { ...current.result, targets: moved(current.result.targets, new Set(found.created.map(pathKey))) } } });
        }
        // Files corrected in QA: a target newer than the file's last correction.
        const run = get().runs.find((r) => r.id === get().currentRunId && r.projectId === project.id);
        if (!run?.batch) return;
        const stale = summarizeCorrections(run, project.files).files.filter((f) => f.target === 'missing');
        if (stale.length === 0) return;
        const found = new Set((await check(project, stale.map((f) => ({ fileId: f.fileId, since: f.lastAt })))).created.map(pathKey));
        if (found.size === 0) return;
        const latest = get().runs.find((r) => r.id === run.id);
        if (!latest?.batch) return;
        const lists = moved({ created: latest.batch.targetsCreated, missing: latest.batch.targetsMissing }, found);
        set({ runs: get().runs.map((r) => (r.id === latest.id ? { ...latest, batch: { ...latest.batch!, targetsCreated: lists.created, targetsMissing: lists.missing } } : r)) });
        void saveRunNow(latest.id);
        logInfo('batch', 'Target files checked again', { context: { found: found.size, checked: stale.length } });
      } catch (error) {
        if (!reportHostError(error)) logError('batch', 'The target files could not be checked again', { error });
      }
    },

    rememberSegmentStatus(confirmation) {
      set({ lastSegmentStatus: confirmation });
    },

    termbaseChanged() {
      set({ terminologyRevision: get().terminologyRevision + 1 });
    },

    async fixWithAi(issues) {
      const { project, hostStatus, activeRun, aiSettings, lastSegmentStatus, aiFixProgress } = get();
      const ai = services.ai;
      if (!project || issues.length === 0) return [];
      if (!services.documents.canEdit || !ai.fixSegment) {
        get().toast({ tone: 'error', title: 'Fix with AI needs the Fidelis plug-in in Trados Studio', description: 'Fidelis writes the corrected translation to the Trados file.', component: 'ai' });
        return [];
      }
      const aiMethod = aiSettings.enabled ? await chooseAiMethod(get, 'Fix with AI') : null;
      const connection = aiMethod ? connectionFor(aiSettings, aiMethod) : null;
      if (!connection?.model) {
        if (!aiMethod) get().toast({ tone: 'warning', title: 'AI is not set up', description: 'Turn on AI assistance, connect an account or save an API key, and choose a model in AI Settings.' });
        else get().toast({ tone: 'warning', title: 'Choose a model', description: `No model is chosen for ${connectionLabel(connection!)} in AI Settings.` });
        get().navigate('ai');
        return [];
      }
      if (aiFixProgress) {
        get().toast({ tone: 'info', title: 'Fix with AI is still running' });
        return [];
      }
      if (services.hostStatus && hostStatus?.state !== 'ready') {
        get().toast({ tone: 'error', title: 'Trados Studio is not answering', description: 'No segment was changed.', component: 'ai' });
        return [];
      }
      if (activeRun?.progress.phase === 'running') {
        get().toast({ tone: 'warning', title: 'A QA run is reading the files', description: 'Fix the segments when it has finished.' });
        return [];
      }
      // One entry per segment, with every open finding of that segment as a problem to fix.
      const byFile = new Map<string, Map<string, string[]>>();
      const keyOf = (i: { paragraphUnitId: string; segmentId: string }) => `${i.paragraphUnitId}|${i.segmentId}`;
      const wanted = new Set(issues.map((i) => `${i.fileId}|${keyOf(i)}`));
      for (const issue of get().issues) {
        if (!wanted.has(`${issue.fileId}|${keyOf(issue)}`) || issue.status === 'ignored') continue;
        const segments = byFile.get(issue.fileId) ?? new Map<string, string[]>();
        byFile.set(issue.fileId, segments);
        const problems = segments.get(keyOf(issue)) ?? [];
        problems.push([issue.message, issue.detail, issue.suggestion ? `A reviewer suggested: ${issue.suggestion}` : ''].filter(Boolean).join(' · '));
        segments.set(keyOf(issue), problems);
      }
      const total = [...byFile.values()].reduce((sum, s) => sum + s.size, 0);
      if (total === 0) return [];
      if (total > 1) {
        const ok = await get().confirm({
          title: `Fix ${total} segments with AI?`,
          message: `Each segment (source, translation and its findings) is sent to ${connectionLabel(connection)}. The corrected translations are written to ${byFile.size === 1 ? '1 file' : `${byFile.size} files`}: a file open in the Trados Editor changes in the open document (save it in Trados); any other file is saved at once, in one write, with a backup of its previous version. Tags stay unchanged; a correction that changes them is not applied.`,
          confirmLabel: 'Fix with AI',
        });
        if (!ok) return [];
      }

      const changes: AiFixChange[] = [];
      // Segments written into an open Trados document that is not saved yet.
      const unsaved = new Set<string>();
      const failures: string[] = [];
      let unchanged = 0;
      let skipped = 0;
      let done = 0;
      let unsavedDocs = 0;
      let stopped = 0;
      set({ aiFixProgress: { done: 0, total }, aiFixStopRequested: false });
      try {
        for (const [fileId, wantedSegments] of byFile) {
          const file = project.files.find((f) => f.id === fileId);
          if (!file) {
            skipped += wantedSegments.size;
            continue;
          }
          try {
            const { segments } = await services.documents.getSegments(project, file);
            const edits: { segment: DocumentSegment; texts: string[]; confirmation: SegmentConfirmationLevel; change: Omit<AiFixChange, 'written' | 'reviewedIssueIds'> }[] = [];
            for (const segment of segments) {
              const problems = wantedSegments.get(keyOf({ paragraphUnitId: segment.paragraphUnitId, segmentId: segment.id }));
              if (!problems) continue;
              if (get().aiFixStopRequested) {
                stopped++;
                continue;
              }
              if (!segment.trados?.editable) {
                skipped++;
                continue;
              }
              const editable = toEditable(segment.trados.tokens);
              try {
                const answer = await ai.fixSegment({
                  sourceLanguage: project.sourceLanguage,
                  targetLanguage: file.targetLanguage,
                  source: segment.source,
                  translation: editable.text,
                  legend: editable.legend.filter((l) => l.marker !== l.label).map((l) => `${l.marker} = ${l.label}`),
                  problems,
                  method: aiMethod ?? undefined,
                });
                const parsed = parseEditable(answer.translation, editable.markers, editable.text, editable.legend);
                if ('error' in parsed) failures.push(`Segment ${segment.id}: the AI correction changed the tags (${parsed.error}). Not applied.`);
                else if (answer.translation === editable.text) unchanged++;
                else {
                  const previous = parseEditable(editable.text, editable.markers, editable.text);
                  const confirmation = lastSegmentStatus ?? (segment.confirmation === 'notTranslated' || segment.confirmation === 'draft' ? 'translated' : segment.confirmation);
                  edits.push({
                    segment,
                    texts: parsed.texts,
                    confirmation,
                    change: {
                      fileId,
                      paragraphUnitId: segment.paragraphUnitId,
                      segmentId: segment.id,
                      before: segment.target,
                      after: segment.target,
                      explanation: answer.explanation,
                      inEditor: Boolean(segment.trados.inEditor),
                      previousTexts: 'texts' in previous ? previous.texts : [],
                      previousConfirmation: segment.confirmation,
                    },
                  });
                }
              } catch (error) {
                failures.push(`Segment ${segment.id}: ${error instanceof Error ? error.message : String(error)}`);
              }
              set({ aiFixProgress: { done: ++done, total } });
            }
            if (edits.length === 0) continue;
            const result = await services.documents.updateSegments(project, file, edits);
            if (result.isDirty) unsavedDocs++;
            get().recordCorrections(file, result.segments, 'ai');
            const written = new Map(result.segments.map((s) => [keyOf({ paragraphUnitId: s.paragraphUnitId, segmentId: s.id }), s]));
            for (const e of edits) {
              const segment = written.get(keyOf(e.change));
              if (segment) changes.push({ ...e.change, after: segment.target, written: segment, reviewedIssueIds: [] });
            }
            get().noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
            await get().segmentsSaved(file, result.segments, result.isDirty, { quiet: true });
            if (result.isDirty) {
              // Written into the open Trados document, not saved yet: its AI findings are reviewed when Trados saves it.
              const pending = { ...get().pendingEdits };
              for (const s of result.segments) {
                const key = segmentEditKey(file.id, s.paragraphUnitId, s.id);
                unsaved.add(key);
                if (pending[key]) pending[key] = { ...pending[key], reviewAi: true };
              }
              set({ pendingEdits: pending });
            }
          } catch (error) {
            if (get().reportHostError(error)) {
              failures.push(`${file.name}: Trados Studio is not answering.`);
              break;
            }
            logError('ai', 'Fix with AI could not write the corrections of a file', { error, context: { file: file.name } });
            failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      } finally {
        set({ aiFixProgress: null, aiFixStopRequested: false });
      }
      // The open AI findings of a corrected segment are Reviewed (the rule-based ones were re-checked above).
      const changeOf = new Map(changes.map((c) => [segmentEditKey(c.fileId, c.paragraphUnitId, c.segmentId), c]));
      const run = get().runs.find((r) => r.id === get().currentRunId);
      if (run && changeOf.size > 0) {
        const now = new Date().toISOString();
        let marked = 0;
        const next = get().issues.map((i) => {
          const key = segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId);
          const change = i.origin === 'ai' && i.status === 'open' && !unsaved.has(key) ? changeOf.get(key) : undefined;
          if (!change) return i;
          change.reviewedIssueIds.push(i.id);
          marked++;
          return { ...i, status: 'reviewed' as const, statusChangedAt: now, note: i.note || 'Fixed with AI' };
        });
        if (marked > 0) {
          const latest = get().runs.find((r) => r.id === run.id) ?? run;
          const updated = { ...recountRun(latest, next), findingsResolved: (latest.findingsResolved ?? 0) + marked };
          const nextRuns = get().runs.map((r) => (r.id === run.id ? updated : r));
          set({ issues: next, runs: nextRuns, recentProjects: withLastRun(get().recentProjects, nextRuns) });
          await saveRunNow(run.id);
        }
      }
      if (changes.length > 0) set({ lastAiFixes: changes });
      const notes = [
        stopped > 0 && `stopped: ${stopped} segment${stopped === 1 ? '' : 's'} not sent`,
        unchanged > 0 && `${unchanged} left as they were (the AI found nothing to change)`,
        skipped > 0 && `${skipped} locked or not found, skipped`,
        unsavedDocs > 0 && `save ${unsavedDocs === 1 ? 'the open document' : `the ${unsavedDocs} open documents`} in Trados to keep the changes`,
      ].filter(Boolean);
      const single = total === 1 && changes.length === 1;
      get().toast({
        tone: failures.length > 0 ? (changes.length > 0 ? 'warning' : 'error') : changes.length > 0 ? 'success' : 'info',
        title:
          changes.length === 0
            ? failures.length > 0
              ? 'Nothing was fixed with AI'
              : 'The AI found nothing to change'
            : single
              ? `Segment ${changes[0].segmentId} fixed with AI`
              : `${changes.length === 1 ? '1 segment' : `${changes.length} segments`} fixed with AI`,
        description: [single ? changes[0].explanation : '', notes.join(' · '), ...failures.slice(0, 5), failures.length > 5 ? `…and ${failures.length - 5} more` : ''].filter(Boolean).join('\n') || undefined,
      });
      return changes;
    },

    async undoAiFix(change) {
      const { project } = get();
      const file = project?.files.find((f) => f.id === change.fileId);
      if (!project || !file) return false;
      try {
        const result = await services.documents.updateSegment(project, file, change.written, change.previousTexts, change.previousConfirmation);
        get().noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
        await get().segmentsSaved(file, [result.segment], result.isDirty, { quiet: true });
        set({ lastAiFixes: get().lastAiFixes.filter((c) => c !== change) });
        const reopen = new Set(change.reviewedIssueIds);
        const current = get().runs.find((r) => r.id === get().currentRunId);
        if (current) {
          const withoutCorrection = { ...current, corrections: removeCorrection(current.corrections, change) };
          set({ runs: get().runs.map((r) => (r.id === current.id ? withoutCorrection : r)) });
          if (reopen.size === 0) void saveRunNow(current.id);
        }
        const run = get().runs.find((r) => r.id === get().currentRunId);
        if (run && reopen.size > 0) {
          const next = get().issues.map((i) => (reopen.has(i.id) && i.status === 'reviewed' ? { ...i, status: 'open' as const, statusChangedAt: new Date().toISOString(), note: i.note === 'Fixed with AI' ? undefined : i.note } : i));
          const updated = { ...recountRun(run, next), findingsResolved: Math.max(0, (run.findingsResolved ?? 0) - reopen.size) };
          const nextRuns = get().runs.map((r) => (r.id === run.id ? updated : r));
          set({ issues: next, runs: nextRuns, recentProjects: withLastRun(get().recentProjects, nextRuns) });
          await saveRunNow(run.id);
        }
        get().toast({ tone: 'success', title: `Segment ${change.segmentId} put back`, description: result.isDirty ? 'Save the document in Trados to keep it.' : undefined });
        return true;
      } catch (error) {
        if (!get().reportHostError(error)) get().toast({ tone: 'error', title: 'The previous translation could not be put back', description: error instanceof Error ? error.message : String(error), error, component: 'ai' });
        return false;
      }
    },

    dismissAiFixes() {
      set({ lastAiFixes: [] });
    },

    async applyCorrections(edits, by) {
      const { project, lastSegmentStatus, hostStatus, activeRun } = get();
      const keyOf = (file: ProjectFile, s: { paragraphUnitId: string; id: string }) => segmentEditKey(file.id, s.paragraphUnitId, s.id);
      const outcomes: CorrectionOutcome[] = [];
      const refuse = (reason: string) => edits.map((e) => ({ key: keyOf(e.file, e.segment), outcome: 'failed' as const, reason }));
      if (!project || !services.documents.canEdit) return refuse('Corrections are written by the Fidelis plug-in in Trados Studio.');
      if (services.hostStatus && hostStatus?.state !== 'ready') return refuse('Trados Studio is not answering.');
      if (activeRun?.progress.phase === 'running') return refuse('A QA run is reading the files: apply the corrections when it has finished.');
      const byFile = new Map<string, CorrectionEdit[]>();
      for (const e of edits) byFile.set(e.file.id, [...(byFile.get(e.file.id) ?? []), e]);
      const confirmationOf = (s: DocumentSegment) => lastSegmentStatus ?? (s.confirmation === 'notTranslated' || s.confirmation === 'draft' ? 'translated' : s.confirmation);
      let stopped = false;
      for (const list of byFile.values()) {
        const file = list[0].file;
        if (stopped) {
          outcomes.push(...list.map((e) => ({ key: keyOf(file, e.segment), outcome: 'failed' as const, reason: 'Trados Studio is not answering.' })));
          continue;
        }
        // Read again: a segment changed since it was reviewed is not overwritten (unsaved Editor edits included).
        let current: DocumentSegment[];
        try {
          current = (await services.documents.getSegments(project, file)).segments;
        } catch (error) {
          stopped = get().reportHostError(error);
          outcomes.push(...list.map((e) => ({ key: keyOf(file, e.segment), outcome: 'failed' as const, reason: stopped ? 'Trados Studio is not answering.' : `The file could not be read: ${errorMessage(error)}` })));
          continue;
        }
        const ready: { segment: DocumentSegment; texts: string[]; confirmation: SegmentConfirmationLevel }[] = [];
        for (const e of list) {
          const now = current.find((s) => s.paragraphUnitId === e.segment.paragraphUnitId && s.id === e.segment.id);
          const why = now && notEditableReason(now);
          if (!now) outcomes.push({ key: keyOf(file, e.segment), outcome: 'failed', reason: 'Not found in the file any more' });
          else if (now.trados?.signature !== e.segment.trados?.signature) outcomes.push({ key: keyOf(file, e.segment), outcome: 'skipped', reason: 'Changed since it was reviewed: not overwritten. Scan again.' });
          else if (why) outcomes.push({ key: keyOf(file, e.segment), outcome: 'skipped', reason: why });
          else ready.push({ segment: now, texts: e.texts, confirmation: confirmationOf(now) });
        }
        if (ready.length === 0) continue;
        const written = async (result: { segments: DocumentSegment[]; isDirty: boolean }) => {
          outcomes.push(...result.segments.map((s) => ({ key: keyOf(file, s), outcome: 'applied' as const, inEditor: result.isDirty })));
          get().recordCorrections(file, result.segments, by);
          get().noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
          await get().segmentsSaved(file, result.segments, result.isDirty, { quiet: true, review: true });
        };
        const one = async (e: (typeof ready)[number]) => {
          try {
            const result = await services.documents.updateSegment(project, file, e.segment, e.texts, e.confirmation);
            await written({ segments: [result.segment], isDirty: result.isDirty });
          } catch (error) {
            stopped = get().reportHostError(error);
            outcomes.push({ key: keyOf(file, e.segment), outcome: 'failed', reason: stopped ? 'Trados Studio is not answering.' : errorMessage(error) });
          }
        };
        // An open Editor document takes the segments one by one (each its own undoable step); a closed file one
        // verified write, or each segment on its own when that write is refused, so one bad segment stops no other.
        if (ready.some((e) => e.segment.trados?.inEditor) || ready.length === 1) {
          for (const e of ready) if (!stopped) await one(e);
          else outcomes.push({ key: keyOf(file, e.segment), outcome: 'failed', reason: 'Trados Studio is not answering.' });
          continue;
        }
        try {
          await written(await services.documents.updateSegments(project, file, ready));
        } catch (error) {
          if (get().reportHostError(error)) {
            stopped = true;
            outcomes.push(...ready.map((e) => ({ key: keyOf(file, e.segment), outcome: 'failed' as const, reason: 'Trados Studio is not answering.' })));
            continue;
          }
          logWarning('editor', 'A bulk correction write was refused; writing the segments one by one', { error, context: { file: file.name, segments: ready.length } });
          for (const e of ready) if (!stopped) await one(e);
          else outcomes.push({ key: keyOf(file, e.segment), outcome: 'failed', reason: 'Trados Studio is not answering.' });
        }
      }
      const count = (o: CorrectionOutcome['outcome']) => outcomes.filter((x) => x.outcome === o).length;
      logInfo('editor', 'Corrections applied', { context: { by, files: byFile.size, applied: count('applied'), skipped: count('skipped'), failed: count('failed') } });
      return outcomes;
    },

    async prepareAi(purpose) {
      const { aiSettings } = get();
      if (!aiSettings.enabled || !services.ai.correctTerm) return null;
      const method = await chooseAiMethod(get, purpose);
      if (!method) return null;
      const connection = connectionFor(aiSettings, method);
      if (!connection.model) {
        get().toast({ tone: 'warning', title: 'Choose a model', description: `No model is chosen for ${connectionLabel(connection)} in AI Settings: corrections are prepared without AI.` });
        return null;
      }
      return method;
    },

    matchingCorrection: null,
    openMatchingCorrection(request) {
      set({ matchingCorrection: request });
    },
    closeMatchingCorrection() {
      set({ matchingCorrection: null });
    },
    termCorrection: null,
    openTermCorrection(spec) {
      set({ termCorrection: spec });
    },
    closeTermCorrection() {
      set({ termCorrection: null });
    },

    recordCorrections(file, segments, by) {
      const run = get().runs.find((r) => r.id === get().currentRunId);
      if (!run || run.projectId !== get().project?.id || segments.length === 0) return;
      const at = new Date().toISOString();
      const corrections = addCorrections(run.corrections, segments.map((s) => ({ fileId: file.id, fileName: file.name, paragraphUnitId: s.paragraphUnitId, segmentId: s.id, by, at })));
      set({ runs: get().runs.map((r) => (r.id === run.id ? { ...r, corrections } : r)) });
      void saveRunNow(run.id);
    },


    stopAiFix() {
      if (get().aiFixProgress) set({ aiFixStopRequested: true });
    },

    setProjectCreatedFilter(filter) {
      set({ projectCreatedFilter: filter });
    },

    setSegmentDraft(key, draft) {
      const drafts = { ...get().segmentDrafts };
      if (draft) drafts[key] = draft;
      else if (key in drafts) delete drafts[key];
      else return;
      set({ segmentDrafts: drafts });
    },

    async setSegmentStatus(issues, confirmation) {
      const { project, hostStatus, activeRun } = get();
      if (!project || !services.documents.canEdit || issues.length === 0) return false;
      if (services.hostStatus && hostStatus?.state !== 'ready') {
        get().toast({ tone: 'error', title: 'Trados Studio is not answering', description: 'No status was changed.', component: 'editor' });
        return false;
      }
      if (activeRun?.progress.phase === 'running') {
        get().toast({ tone: 'warning', title: 'A QA run is reading the files', description: 'Set the status when it has finished.' });
        return false;
      }
      // One entry per segment (a segment can have several findings), grouped by file.
      const byFile = new Map<string, Set<string>>();
      for (const issue of issues) byFile.set(issue.fileId, (byFile.get(issue.fileId) ?? new Set()).add(`${issue.paragraphUnitId}|${issue.segmentId}`));
      const total = [...byFile.values()].reduce((sum, refs) => sum + refs.size, 0);
      const label = CONFIRMATION_LABELS[confirmation];
      const ok = await get().confirm({
        title: `Set ${total === 1 ? '1 segment' : `${total} segments`} to “${label}”?`,
        message: `${total === 1 ? 'The segment is' : `The segments are`} in ${byFile.size === 1 ? '1 file' : `${byFile.size} files`}. Translations do not change. A file open in the Trados Editor changes in the open document (save it in Trados); any other file is saved at once, in one write, with a backup of its previous version.`,
        confirmLabel: 'Set status',
      });
      if (!ok) return false;
      get().rememberSegmentStatus(confirmation);

      let changed = 0;
      let already = 0;
      let skipped = 0;
      let unsavedDocs = 0;
      let fixedByRecheck = 0;
      let addedByRecheck = 0;
      const failures: string[] = [];
      for (const [fileId, refs] of byFile) {
        const file = project.files.find((f) => f.id === fileId);
        if (!file) {
          skipped += refs.size;
          continue;
        }
        try {
          const { segments } = await services.documents.getSegments(project, file);
          const found = segments.filter((s) => refs.has(`${s.paragraphUnitId}|${s.id}`));
          const editable = found.filter((s) => s.trados?.editable);
          const targets = editable.filter((s) => s.confirmation !== confirmation);
          skipped += refs.size - editable.length;
          already += editable.length - targets.length;
          if (targets.length === 0) continue;
          const result = await services.documents.setStatus(project, file, targets, confirmation);
          changed += targets.length;
          if (result.isDirty) unsavedDocs += 1;
          const rechecked = await get().segmentsSaved(file, targets.map((s) => ({ ...s, confirmation })), result.isDirty, { quiet: true });
          if (rechecked) {
            fixedByRecheck += rechecked.fixed;
            addedByRecheck += rechecked.added;
          }
          get().noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
        } catch (error) {
          if (get().reportHostError(error)) {
            failures.push(`${file.name}: Trados Studio is not answering.`);
            break;
          }
          failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const notes = [
        already > 0 && `${already} already had this status`,
        skipped > 0 && `${skipped} locked or not found, skipped`,
        unsavedDocs > 0 && `save ${unsavedDocs === 1 ? 'the open document' : `the ${unsavedDocs} open documents`} in Trados to keep it`,
        fixedByRecheck > 0 && `re-checked: ${fixedByRecheck} issue${fixedByRecheck === 1 ? '' : 's'} no longer apply`,
        addedByRecheck > 0 && `re-checked: ${addedByRecheck} new issue${addedByRecheck === 1 ? '' : 's'}`,
      ].filter(Boolean);
      get().toast({
        tone: failures.length > 0 ? 'error' : 'success',
        title: `${changed === 1 ? '1 segment' : `${changed} segments`} set to ${label}`,
        description: [notes.join(' · '), ...failures].filter(Boolean).join('\n') || undefined,
      });
      return failures.length === 0;
    },

    async runFinishTasks(fileIds) {
      const { project, activeRun, hostStatus, batchRun } = get();
      if (!services.batchTasks || !project) return;
      if (batchRun?.running) {
        get().toast({ tone: 'info', title: 'The batch tasks are still running' });
        return;
      }
      if (hostStatus?.state !== 'ready') {
        get().toast({ tone: 'error', title: 'Trados Studio is not answering', description: 'Batch tasks can run once Trados answers again.', component: 'batch' });
        return;
      }
      if (activeRun?.progress.phase === 'running') {
        get().toast({ tone: 'warning', title: 'A QA run is in progress', description: 'Run the batch tasks when it has finished.' });
        return;
      }
      const selected = fileIds?.length ? project.files.filter((f) => fileIds.includes(f.id)) : project.files;
      if (selected.length === 0) return;
      const some = selected.length < project.files.length;
      const unsaved = selected.filter((f) => f.editorState === 'unsaved');
      if (unsaved.length > 0) {
        get().toast({ tone: 'warning', title: 'Save the open documents first', description: `${unsaved.map((f) => f.name).join(', ')} ${unsaved.length === 1 ? 'has' : 'have'} unsaved changes in the Trados Editor; the tasks use the saved files.` });
        return;
      }
      const confirmed = await get().confirm({
        title: 'Run Trados batch tasks?',
        message: `Update Main Translation Memories, then Generate Target Translations, on ${some ? `${selected.length} selected file${selected.length === 1 ? '' : 's'} of ${project.files.length}` : `all ${project.files.length} files`} of ${project.name}. Trados uses the project's own task settings: translated segments are added to the main translation memories (GroupShare included) and target files are created in the project folder.`,
        confirmLabel: 'Run tasks',
      });
      if (!confirmed) return;
      const startedAt = new Date().toISOString();
      set({ batchRun: { projectId: project.id, projectName: project.name, running: true, percent: 0, startedAt, fileCount: some ? selected.length : undefined } });
      try {
        const result = await services.batchTasks.run(
          project,
          ['updateMainTranslationMemories', 'generateTargetTranslations'],
          (percent, message) => {
            const current = get().batchRun;
            if (current?.running && current.startedAt === startedAt) set({ batchRun: { ...current, percent, message } });
          },
          some ? selected.map((f) => f.id) : undefined,
        );
        const finishedAt = new Date().toISOString();
        set({ batchRun: { ...get().batchRun!, running: false, percent: 100, result, finishedAt } });
        let correctedNote = '';
        const qaRun = get().runs.find((r) => r.id === get().currentRunId && r.projectId === project.id);
        if (qaRun && result.targets) {
          const updated = { ...qaRun, batch: { finishedAt, startedAt: result.startedAt ?? startedAt, status: result.status, targetsCreated: result.targets.created, targetsMissing: result.targets.missing } };
          set({ runs: get().runs.map((r) => (r.id === qaRun.id ? updated : r)) });
          void saveRunNow(qaRun.id);
          const corrected = summarizeCorrections(updated, project.files);
          if (corrected.files.length > 0) correctedNote = ` · targets of ${corrected.regenerated} of ${corrected.files.length} file${corrected.files.length === 1 ? '' : 's'} corrected in QA run #${qaRun.number} regenerated`;
        }
        const errors = result.tasks.reduce((sum, t) => sum + t.errors, 0);
        const warnings = result.tasks.reduce((sum, t) => sum + t.warnings, 0);
        // Trados may report "Completed" without writing anything: the target check says what was produced.
        const missing = result.targets?.missing.length ?? 0;
        log(result.status !== 'Completed' || errors > 0 || missing > 0 ? 'WARNING' : 'INFO', 'batch', `Batch tasks finished: ${result.status}`, {
          context: { files: some ? selected.length : project.files.length, errors, warnings, targetsWritten: result.targets?.created.length, targetsMissing: missing, error: result.error },
        });
        get().toast({
          component: 'batch',
          tone: result.status !== 'Completed' || errors > 0 ? 'error' : missing > 0 ? 'warning' : 'success',
          title: result.status !== 'Completed' ? `Batch tasks: ${result.status}` : missing > 0 ? 'Trados finished, but target files are missing' : 'Batch tasks finished',
          description:
            result.error ??
            (missing > 0
              ? `No new target file for ${missing} of ${result.targets!.created.length + missing} files in ${result.targets!.folder ?? 'the target folder'}. Open the task report in Projects.`
              : `Errors: ${errors}, Warnings: ${warnings}${result.targets ? ` · ${result.targets.created.length} target files written` : ''}${correctedNote}`),
        });
      } catch (error) {
        const lost = reportHostError(error);
        const message = lost ? 'Trados stopped answering. Check the tasks in Trados.' : errorMessage(error);
        set({ batchRun: { ...get().batchRun!, running: false, error: message, finishedAt: new Date().toISOString() } });
        if (!lost) get().toast({ tone: 'error', title: 'Could not run the batch tasks', description: message, error, component: 'batch' });
      }
    },

    // --------------------------------------------------------- configuration

    setCheckEnabled(checkId, enabled) {
      updateConfig((c) => {
        c.checks[checkId].enabled = enabled;
      });
    },

    setCheckSeverity(checkId, severity) {
      updateConfig((c) => {
        c.checks[checkId].severity = severity;
      });
    },

    setCheckOption(checkId, optionId, value) {
      updateConfig((c) => {
        c.checks[checkId].options[optionId] = value;
      });
    },

    setCategoryEnabled(categoryId, enabled) {
      set({ config: setCategoryChecks(get().config, categoryId, enabled) });
    },

    setAllChecksEnabled(enabled) {
      set({ config: setAllChecks(get().config, enabled) });
    },

    resetConfigToDefault() {
      set({ config: createDefaultConfiguration() });
      get().toast({ tone: 'info', title: 'Checks reset to factory defaults', description: 'Save the profile to keep this configuration.' });
    },

    revertConfig() {
      const profile = get().profiles.find((p) => p.id === get().activeProfileId);
      if (profile) set({ config: normalizeConfiguration(profile.configuration) });
    },

    setScope(patch) {
      updateConfig((c) => {
        c.scope = { ...c.scope, ...patch };
      });
    },

    upsertCustomRule(rule) {
      updateConfig((c) => {
        const index = c.customRules.findIndex((r) => r.id === rule.id);
        if (index >= 0) c.customRules[index] = rule;
        else c.customRules.push(rule);
      });
    },

    deleteCustomRule(ruleId) {
      updateConfig((c) => {
        c.customRules = c.customRules.filter((r) => r.id !== ruleId);
      });
    },

    loadProfile(profileId) {
      const profile = get().profiles.find((p) => p.id === profileId);
      if (!profile) return;
      set({ activeProfileId: profile.id, config: normalizeConfiguration(profile.configuration) });
      persistSession({ activeProfileId: profile.id });
      get().toast({ tone: 'info', title: `Profile “${profile.name}” loaded` });
    },

    async saveProfile() {
      const profile = get().profiles.find((p) => p.id === get().activeProfileId);
      if (!profile || profile.builtIn) return;
      try {
        const saved = await services.profiles.saveProfile({ ...profile, configuration: cloneConfiguration(get().config) });
        set({ profiles: get().profiles.map((p) => (p.id === saved.id ? saved : p)) });
        get().toast({ tone: 'success', title: `Profile “${saved.name}” saved` });
      } catch (error) {
        get().toast({ tone: 'error', title: 'Could not save profile', description: errorMessage(error), error, component: 'settings' });
      }
    },

    async saveProfileAs(name, description) {
      const now = new Date().toISOString();
      try {
        const saved = await services.profiles.saveProfile({
          id: makeId('profile'),
          name: name.trim(),
          description: description.trim(),
          builtIn: false,
          createdAt: now,
          updatedAt: now,
          configuration: cloneConfiguration(get().config),
        });
        const profiles = await services.profiles.listProfiles();
        set({ profiles, activeProfileId: saved.id });
        persistSession({ activeProfileId: saved.id });
        get().toast({ tone: 'success', title: `Profile “${saved.name}” saved` });
      } catch (error) {
        get().toast({ tone: 'error', title: 'Could not save profile', description: errorMessage(error), error, component: 'settings' });
      }
    },

    async deleteProfile(profileId) {
      await services.profiles.deleteProfile(profileId);
      const profiles = await services.profiles.listProfiles();
      set({ profiles });
      if (get().activeProfileId === profileId) get().loadProfile(DEFAULT_PROFILE_ID);
    },

    // ---------------------------------------------------------- ignore rules

    async addIgnoreRule(input) {
      const rule = await services.ignoreRules.addRule(input);
      set({ ignoreRules: [rule, ...get().ignoreRules] });
      const { currentRunId, issues, runs } = get();
      const run = runs.find((r) => r.id === currentRunId);
      let affected = 0;
      if (run) {
        const ids = issues.filter((i) => i.status !== 'ignored' && matchesIgnoreRule(rule, i, run.projectId)).map((i) => i.id);
        affected = ids.length;
        if (ids.length > 0) {
          const updated = await writeInOrder(() => services.results.updateIssues(run.id, ids, { status: 'ignored', ignoredByRuleId: rule.id }));
          const byId = new Map(updated.map((i) => [i.id, i]));
          set({ issues: get().issues.map((i) => byId.get(i.id) ?? i) });
        }
      }
      get().toast({
        tone: 'success',
        title: 'Ignore rule added',
        description: affected > 0 ? `${affected} matching issue${affected === 1 ? '' : 's'} in this run marked as ignored.` : 'Future QA runs will skip matching findings.',
      });
    },

    async removeIgnoreRule(ruleId) {
      await services.ignoreRules.removeRule(ruleId);
      set({ ignoreRules: get().ignoreRules.filter((r) => r.id !== ruleId) });
      const { currentRunId, issues } = get();
      const ids = issues.filter((i) => i.ignoredByRuleId === ruleId).map((i) => i.id);
      if (currentRunId && ids.length > 0) {
        const updated = await writeInOrder(() => services.results.updateIssues(currentRunId, ids, { status: 'open', ignoredByRuleId: null }));
        const byId = new Map(updated.map((i) => [i.id, i]));
        set({ issues: get().issues.map((i) => byId.get(i.id) ?? i) });
      }
      get().toast({ tone: 'info', title: 'Ignore rule removed', description: ids.length > 0 ? `${ids.length} issue${ids.length === 1 ? '' : 's'} reopened in this run.` : undefined });
    },

    // -------------------------------------------------------------------- AI

    async saveAiSettings(settings, apiKey, keyFor) {
      // Applied at once, so a QA run started right after Save uses the new settings; put back if saving fails.
      const previous = get().aiSettings;
      set({ aiSettings: { ...settings, apiKeyHint: previous.apiKeyHint } });
      let aiSettings: AiSettings;
      try {
        aiSettings = await services.ai.saveSettings(settings, apiKey, keyFor);
      } catch (error) {
        set({ aiSettings: previous });
        throw error;
      }
      set({ aiSettings });
      await get().refreshAiConnections();
      logInfo('settings', 'AI settings saved', { context: { enabled: settings.enabled, provider: settings.provider, method: settings.method, fallback: settings.fallbackToApiKey, keyChanged: apiKey !== undefined } });
      get().toast({ tone: 'success', title: 'AI settings saved' });
    },

    async refreshAiConnections() {
      if (!services.ai.getConnections) return;
      const [aiConnections, aiSettings] = await Promise.all([services.ai.getConnections(), services.ai.getSettings()]);
      // The key hint changes with removals from the connections list; the rest of the settings stay as saved
      // (a new settings object would reset unsaved edits in AI Settings).
      set((state) => ({ aiConnections, ...(state.aiSettings.apiKeyHint === aiSettings.apiKeyHint ? {} : { aiSettings: { ...state.aiSettings, apiKeyHint: aiSettings.apiKeyHint } }) }));
    },

    // ------------------------------------------------------------------ runs

    async startRun(options) {
      const { ignoreRules, activeRun } = get();
      let project = get().project;
      if (activeRun?.progress.phase === 'running') {
        get().navigate('run');
        return;
      }
      if (get().externalRunning) {
        get().toast({ tone: 'info', title: 'A QA run on external files is in progress', description: 'Start the project run when it has finished, or cancel it in QA Run → External files.' });
        return;
      }
      if (services.hostStatus && !get().hostStatus) {
        get().toast({ tone: 'info', title: 'The project is still being read', description: 'Start the QA run in a moment.' });
        return;
      }
      if (services.hostStatus && get().hostStatus?.state !== 'ready') {
        // The engine refuses as well (preflight); this only avoids starting a run that cannot work.
        get().toast({ tone: 'error', title: 'QA runs are disabled', description: 'Trados Studio is not answering. The data on screen is the last state loaded.', component: 'qa' });
        return;
      }
      if (!project) {
        get().openDialog('selectProject');
        get().toast({ tone: 'info', title: 'Select a Trados project first' });
        return;
      }
      if (services.hostStatus) {
        // Check the project as Trados has it now: files saved since it was loaded, Editor state.
        try {
          project = await services.projects.getProject(project.id);
          set({ project });
          // QA settings changed in Trados since the project was loaded apply to this run.
          await refreshProfiles();
        } catch (error) {
          if (!reportHostError(error)) get().toast({ tone: 'error', title: 'Cannot start QA', description: errorMessage(error), error, component: 'qa' });
          return;
        }
      }
      const { config, activeProfileId, profiles } = get();
      // Run on selected files: the engine gets the project with those files only.
      const selectedIds = options?.fileIds?.length ? new Set(options.fileIds) : null;
      const scopedFiles = selectedIds ? project.files.filter((f) => selectedIds.has(f.id)) : project.files;
      if (scopedFiles.length === 0) {
        get().toast({ tone: 'warning', title: 'None of the selected files is in the project any more', description: 'Select the files again in Projects.' });
        return;
      }
      const partial = scopedFiles.length < project.files.length;
      const totalFiles = project.files.length;
      if (partial) project = { ...project, files: scopedFiles };
      if (services.hostStatus) {
        const unsaved = project.files.filter((f) => f.editorState === 'unsaved');
        if (unsaved.length > 0) {
          get().toast({
            tone: 'warning',
            title: `${unsaved.length} file${unsaved.length === 1 ? ' has' : 's have'} unsaved changes in Trados`,
            description: 'QA checks the saved files. Save in the Trados Editor and run QA again to include those edits.',
          });
        }
      }
      const ai = await aiRunRequest('this QA run');
      const aiActive = ai.enabled;
      if (countEnabledChecks(config, aiActive).runnable === 0) {
        get().toast({ tone: 'warning', title: 'No checks enabled', description: 'Enable at least one check in QA Configuration.' });
        get().navigate('config');
        return;
      }
      const profile = profiles.find((p) => p.id === activeProfileId);
      const dirty = profile ? JSON.stringify(profile.configuration) !== JSON.stringify(config) : false;
      const profileName = `${profile?.name ?? 'Custom'}${dirty ? ' (modified)' : ''}`;

      const handle = services.engine.startRun(
        {
          project,
          profile: { id: profile?.id ?? 'custom', name: profileName },
          configuration: cloneConfiguration(config),
          ignoreRules,
          ai,
        },
        (progress) => {
          const current = get().activeRun;
          if (current && current.runId === progress.runId) set({ activeRun: { ...current, progress } });
        },
      );
      runHandle = handle;
      set({
        view: 'run',
        activeRun: {
          runId: handle.runId,
          projectId: project.id,
          projectName: project.name,
          profileName,
          progress: {
            runId: handle.runId,
            runNumber: 0,
            phase: 'running',
            stages: [],
            percent: 0,
            filesProcessed: 0,
            filesTotal: project.files.length,
            segmentsProcessed: 0,
            segmentsTotal: project.files.reduce((sum, f) => sum + f.segmentCount, 0),
            issuesFound: 0,
            issuesBySeverity: { error: 0, warning: 0, info: 0 },
            elapsedMs: 0,
            log: [],
            recentIssues: [],
          },
        },
      });

      const outcome = await handle.done;
      if (runHandle === handle) runHandle = null;
      if (partial && outcome.status === 'completed') outcome.run.fileScope = { total: totalFiles };
      try {
        await finishRun(outcome, handle.runId);
      } finally {
        // A project change in Trados during the run is applied once its results are saved.
        if (deferredSync) {
          const reason = deferredSync;
          deferredSync = null;
          void get().syncWithTrados(reason);
        }
      }
    },

    cancelRun() {
      runHandle?.cancel();
      runHandle = null;
    },

    dismissRun() {
      if (get().activeRun?.progress.phase !== 'running') set({ activeRun: null });
    },

    async pruneHistory() {
      const { settings, runs, currentRunId } = get();
      const remove = runsToRemove(runs, settings.historyKeepRuns, settings.historyKeepDays, new Date(), new Set(currentRunId ? [currentRunId] : []));
      if (remove.length === 0) return 0;
      await services.results.deleteRuns(remove);
      const next = await services.results.listRuns();
      set({ runs: next, recentProjects: withLastRun(get().recentProjects, next) });
      logInfo('history', 'QA history cleaned up', { context: { removed: remove.length } });
      return remove.length;
    },

    async openRun(runId, options) {
      set({ issuesLoading: true, currentRunId: runId, selectedIssueId: null, lastAiFixes: [] });
      try {
        const issues = await services.results.getIssues(runId);
        if (get().currentRunId !== runId) return;
        set({ issues, issuesLoading: false, issueViews: clearedViews(get().issueViews, true) });
        const run = get().runs.find((r) => r.id === runId);
        if (run) persistSession({ lastRunByProject: { ...get().session.lastRunByProject, [run.projectId]: runId } });
        if (options?.navigate) get().navigate('results');
      } catch (error) {
        set({ issuesLoading: false });
        get().toast({ tone: 'error', title: 'Could not load results', description: errorMessage(error), error, component: 'qa' });
      }
    },

    // --------------------------------------------------------------- results

    setFilters(patch, screen) {
      const views = get().issueViews;
      set({ issueViews: { ...views, [screen]: { ...views[screen], filters: { ...views[screen].filters, ...patch } } } });
    },

    resetFilters(screen) {
      const views = get().issueViews;
      set({ issueViews: { ...views, [screen]: { ...views[screen], filters: EMPTY_FILTERS } } });
    },

    showIssues(filters, screen = 'results') {
      const views = get().issueViews;
      const view = views[screen];
      set({
        issueViews: { ...views, [screen]: { ...view, filters: { ...EMPTY_FILTERS, ...filters }, request: view.request + 1, reveal: false } },
        selectedIssueId: null,
        view: screen,
        dialog: null,
      });
    },

    openInTranslation(issueId) {
      const views = get().issueViews;
      set({ issueViews: { ...views, translation: { ...views.translation, request: views.translation.request + 1, reveal: true } }, selectedIssueId: issueId, view: 'translation', dialog: null });
    },

    setSort(sort, screen) {
      const views = get().issueViews;
      set({ issueViews: { ...views, [screen]: { ...views[screen], sort } } });
    },

    selectIssue(issueId) {
      set({ selectedIssueId: issueId });
    },

    async updateIssueStatus(issueIds, status) {
      const runId = get().currentRunId;
      if (!runId || issueIds.length === 0) return;
      // Optimistic update keeps keyboard triage instant.
      const ids = new Set(issueIds);
      const previous = get().issues;
      // Taken back out of Ignored: a false-positive mark goes, with its record (the linguist changed their mind).
      const withdrawn = status === 'ignored' ? [] : previous.filter((i) => ids.has(i.id) && i.falsePositiveId).map((i) => i.falsePositiveId!);
      set({
        issues: previous.map((i) =>
          ids.has(i.id) ? { ...i, status, ignoredByRuleId: status === 'ignored' ? i.ignoredByRuleId : undefined, falsePositiveId: status === 'ignored' ? i.falsePositiveId : undefined } : i,
        ),
      });
      if (withdrawn.length) {
        const kept = get().falsePositives.filter((f) => !withdrawn.includes(f.id));
        set({ falsePositives: kept });
        localStore.write('falsePositives', kept);
      }
      try {
        await writeInOrder(() => services.results.updateIssues(runId, issueIds, { status, ...(status !== 'ignored' ? { ignoredByRuleId: null, falsePositiveId: null } : {}) }));
      } catch (error) {
        set({ issues: previous });
        get().toast({ tone: 'error', title: 'Could not update issue status', description: errorMessage(error), error, component: 'qa' });
      }
    },

    async markFalsePositive(issueId, note) {
      const { currentRunId: runId, issues, project } = get();
      const issue = issues.find((i) => i.id === issueId);
      if (!runId || !issue) return;
      const projectId = get().runs.find((r) => r.id === runId)?.projectId ?? project?.id ?? '';
      const record = recordFalsePositive(issue, projectId, note, makeId('fp'), new Date().toISOString());
      const records = [record, ...get().falsePositives.filter((f) => f.fingerprint !== record.fingerprint)];
      set({ falsePositives: records });
      localStore.write('falsePositives', records);
      // The user's explanation becomes the reviewer note (reports show it), unless the finding has one already.
      const notePatch = record.note && !issue.note?.trim() ? { note: `False positive: ${record.note}` } : {};
      set({ issues: issues.map((i) => (i.id === issueId ? { ...i, status: 'ignored', falsePositiveId: record.id, ignoredByRuleId: undefined, ...notePatch } : i)) });
      try {
        await writeInOrder(() => services.results.updateIssues(runId, [issueId], { status: 'ignored', falsePositiveId: record.id, ignoredByRuleId: null, ...notePatch }));
        logInfo('qa', 'Finding marked as a false positive', { context: { checkId: issue.checkId } });
      } catch (error) {
        set({ issues });
        get().toast({ tone: 'error', title: 'Could not mark the finding', description: errorMessage(error), error, component: 'qa' });
      }
    },

    clearFalsePositives() {
      set({ falsePositives: [] });
      localStore.write('falsePositives', []);
    },

    async setIssueNote(issueId, note) {
      const runId = get().currentRunId;
      if (!runId) return;
      set({ issues: get().issues.map((i) => (i.id === issueId ? { ...i, note } : i)) });
      await writeInOrder(() => services.results.updateIssues(runId, [issueId], { note }));
    },

    // --------------------------------------------------------------- reports

    async generateReport(request) {
      try {
        const record = await services.reports.generateReport(request);
        set({ reports: [record, ...get().reports] });
        get().toast({
          tone: 'success',
          title: `Report created: ${record.fileName}`,
          description: record.saved
            ? `Saved to ${record.outputPath}`
            : services.mode === 'mock'
              ? 'Mock mode: the file was not written to disk.'
              : 'Use Download to save a copy.',
        });
        return record;
      } catch (error) {
        if (!reportHostError(error)) get().toast({ tone: 'error', title: 'Report failed', description: errorMessage(error), error, component: 'reports' });
        return null;
      }
    },

    async downloadReport(record) {
      try {
        await services.reports.download(record);
      } catch (error) {
        get().toast({ tone: 'error', title: 'Download failed', description: errorMessage(error), error, component: 'reports' });
      }
    },

    async deleteReport(reportId) {
      await services.reports.deleteReport(reportId);
      set({ reports: get().reports.filter((r) => r.id !== reportId) });
    },

    // -------------------------------------------------------------- settings

    async updateSettings(patch) {
      // Applied at once, so a second change made before this one is saved builds on it (two toggles switched
      // quickly each started from the old settings, and one change was lost).
      set({ settings: { ...get().settings, ...patch } });
      const save = settingsSave.then(() => services.settings.saveSettings(get().settings));
      settingsSave = save.catch(() => undefined);
      await save;
      logInfo('settings', 'Settings saved', { context: { changed: Object.keys(patch).join(', ') } });
      // A new default QA profile applies to the open project at once, not only to the next one opened.
      const { project } = get();
      if (patch.defaultProfileId !== undefined && project) applyDefaultProfile(project);
    },

    async resetDemoData() {
      await services.settings.resetAll();
      window.location.reload();
    },

    async rescanLocalData() {
      if (!services.dataSource) return;
      await services.dataSource.rescan();
      const [recentProjects, profiles] = await Promise.all([services.projects.listRecentProjects(), services.profiles.listProfiles()]);
      set({ recentProjects, profiles });
      const project = get().project;
      if (project && get().activeRun?.progress.phase !== 'running') {
        try {
          set({ project: await services.projects.getProject(project.id) });
        } catch {
          // The project disappeared from the folder: keep showing the last state.
        }
      }
    },
  };
});

/** Recent projects enriched with their latest run digest. */
export function withLastRun(projects: ProjectSummary[], runs: QaRun[]): ProjectSummary[] {
  return projects.map((p) => {
    const latest = runs.find((r) => r.projectId === p.id && r.status === 'completed');
    return latest ? { ...p, lastRun: runDigest(latest) } : p;
  });
}

/**
 * The AI part of a QA run request, from AI Settings: AI off, or the sign-in to use (asked when there are several) once
 * sending segment text to the provider is allowed. Used by project runs and external-file runs alike.
 */
export async function aiRunRequest(purpose: string): Promise<{ enabled: boolean; model?: string; method?: AiAuthMethod; via?: string }> {
  const get = useAppStore.getState;
  const method = get().aiSettings.enabled ? await chooseAiMethod(get, purpose) : null;
  if (!method) return { enabled: false };
  const connection = connectionFor(get().aiSettings, method);
  return { enabled: true, model: connection.model, method, via: connectionLabel(connection) };
}
