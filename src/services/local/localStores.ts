import type {
  AiConnectionTestResult,
  AiFeatureInfo,
  AiProviderInfo,
  AiSettings,
  AiUsageSnapshot,
  AppSettings,
  IgnoreRule,
  QaIssue,
  QaProfile,
  QaRun,
  ReportFormat,
  ReportOptions,
  ReportRecord,
  ReportRequest,
  SessionState,
} from '../../models';
import { defaultAppSettings } from '../../config/defaults';
import { makeId } from '../../lib/ids';
import { createBuiltInProfiles, DEFAULT_PROFILE_ID, PROJECT_PROFILE_ID } from '../../qa/builtInProfiles';
import { normalizeConfiguration } from '../../qa/configuration';
import { runWithCurrentCategories, withCurrentCategory } from '../../qa/checkCatalog';
import { issuesForReport, issuesToCsv, runToHtml, runToXlsx } from '../../qa/reportFormatters';
import { MockAiService } from '../mock/mockAiService';
import { AI_FEATURES } from '../ai/aiService';
import { AI_PROVIDERS } from '../ai/providers';
import type { IgnoreRuleService, IssuePatch, PlatformService, QaProfileService, QaResultsRepository, ReportService, SettingsService } from '../types';
import type { LocalProjectService } from './localProjectService';
import { BlobStore, localStore } from './store';

/**
 * Local persistence for the live services. All of it lives in the app's own
 * storage (localStorage / IndexedDB), never in the project folders.
 */

export class LocalSettingsService implements SettingsService {
  private settings: AppSettings = LocalSettingsService.load();

  private static load(): AppSettings {
    const stored = localStore.read<Partial<AppSettings>>('settings', {});
    // Up to 0.14.1 the factory value "Default" also meant "the project's own Trados QA settings when it has them".
    if (!stored.profileSettingVersion && (stored.defaultProfileId ?? DEFAULT_PROFILE_ID) === DEFAULT_PROFILE_ID) stored.defaultProfileId = PROJECT_PROFILE_ID;
    return { ...defaultAppSettings(), ...stored, profileSettingVersion: 2 };
  }
  private session: SessionState = { lastRunByProject: {}, ...localStore.read<Partial<SessionState>>('session', {}) };

  constructor(private readonly onReset: () => Promise<void>) {}

  async getSettings(): Promise<AppSettings> {
    return { ...this.settings };
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    this.settings = { ...settings };
    localStore.write('settings', this.settings);
    return { ...this.settings };
  }

  async getSession(): Promise<SessionState> {
    return structuredClone(this.session);
  }

  async saveSession(session: SessionState): Promise<void> {
    this.session = structuredClone(session);
    localStore.write('session', this.session);
  }

  /** Clears Fidelis's own data (history, review state, profiles). Never touches the data folders. */
  async resetAll(): Promise<void> {
    localStore.clearAll();
    await this.onReset();
  }
}

/** Built-in profiles, one read-only profile per Trados project, and the user's own profiles. */
export class LocalProfileService implements QaProfileService {
  private userProfiles: QaProfile[] = localStore.read<QaProfile[]>('userProfiles', []);

  constructor(private readonly projects: LocalProjectService) {}

  async listProfiles(): Promise<QaProfile[]> {
    const trados = await this.projects.tradosProfiles().catch(() => []);
    const user = this.userProfiles.map((p) => ({ ...p, configuration: normalizeConfiguration(p.configuration) }));
    return [
      ...createBuiltInProfiles(),
      ...trados.map((p) => ({ ...p, configuration: normalizeConfiguration(p.configuration) })),
      ...user.sort((a, b) => a.name.localeCompare(b.name)),
    ];
  }

  async saveProfile(profile: QaProfile): Promise<QaProfile> {
    if (profile.builtIn) throw new Error('Built-in and Trados profiles are read-only. Save a copy instead.');
    const saved: QaProfile = { ...profile, updatedAt: new Date().toISOString() };
    this.userProfiles = [saved, ...this.userProfiles.filter((p) => p.id !== profile.id)];
    localStore.write('userProfiles', this.userProfiles);
    return saved;
  }

  async deleteProfile(profileId: string): Promise<void> {
    this.userProfiles = this.userProfiles.filter((p) => p.id !== profileId);
    localStore.write('userProfiles', this.userProfiles);
  }
}

export class LocalIgnoreRuleService implements IgnoreRuleService {
  private rules: IgnoreRule[] = localStore.read<IgnoreRule[]>('ignoreRules', []);

  async listRules(): Promise<IgnoreRule[]> {
    return [...this.rules].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async addRule(rule: Omit<IgnoreRule, 'id' | 'createdAt'>): Promise<IgnoreRule> {
    const created: IgnoreRule = { ...rule, id: makeId('ign'), createdAt: new Date().toISOString() };
    this.rules = [created, ...this.rules];
    localStore.write('ignoreRules', this.rules);
    return created;
  }

  async removeRule(ruleId: string): Promise<void> {
    this.rules = this.rules.filter((r) => r.id !== ruleId);
    localStore.write('ignoreRules', this.rules);
  }
}

/**
 * A safety limit for all projects together: the run records are kept in the WebView's local storage (about 10 MB).
 * The QA history settings decide how many runs each project keeps (appStore.pruneHistory).
 */
const MAX_RUNS = 500;
/** Findings kept in memory after being read (about 2 KB each); more are read from IndexedDB again when needed. */
const FINDINGS_IN_MEMORY = 50_000;

/** Run records in localStorage; findings (with review state) in IndexedDB. */
export class LocalResultsRepository implements QaResultsRepository {
  private runs: QaRun[] = localStore.read<QaRun[]>('runs', []);
  readonly issueStore = new BlobStore<QaIssue[]>((issues) => issues.length, FINDINGS_IN_MEMORY);

  allRuns(): QaRun[] {
    return this.runs;
  }

  // Runs and findings saved before a check moved to another category are read as counted now (checkCatalog.ts).
  async listRuns(): Promise<QaRun[]> {
    return [...this.runs].sort((a, b) => b.completedAt.localeCompare(a.completedAt)).map(runWithCurrentCategories);
  }

  async getRun(runId: string): Promise<QaRun | null> {
    const run = this.runs.find((r) => r.id === runId);
    return run ? runWithCurrentCategories(run) : null;
  }

  async getIssues(runId: string): Promise<QaIssue[]> {
    return ((await this.issueStore.get(runId)) ?? []).map(withCurrentCategory);
  }

  async saveRun(run: QaRun, issues: QaIssue[]): Promise<void> {
    this.runs = [run, ...this.runs.filter((r) => r.id !== run.id)];
    const dropped = this.runs.slice(MAX_RUNS);
    this.runs = this.runs.slice(0, MAX_RUNS);
    // Storage full: the oldest runs of all projects go first, never the run being saved.
    while (!localStore.tryWrite('runs', this.runs) && this.runs.length > 1) dropped.push(this.runs.pop()!);
    await this.issueStore.set(run.id, issues);
    for (const old of dropped) await this.issueStore.delete(old.id);
  }

  async deleteRuns(runIds: string[]): Promise<void> {
    const ids = new Set(runIds);
    this.runs = this.runs.filter((r) => !ids.has(r.id));
    localStore.write('runs', this.runs);
    for (const id of ids) await this.issueStore.delete(id);
  }

  async updateIssues(runId: string, issueIds: string[], patch: IssuePatch): Promise<QaIssue[]> {
    const ids = new Set(issueIds);
    const at = new Date().toISOString();
    const updated: QaIssue[] = [];
    const next = (await this.getIssues(runId)).map((issue) => {
      if (!ids.has(issue.id)) return issue;
      const merged: QaIssue = { ...issue, statusChangedAt: at };
      if (patch.status) merged.status = patch.status;
      if (patch.note !== undefined) merged.note = patch.note;
      if (patch.ignoredByRuleId !== undefined) merged.ignoredByRuleId = patch.ignoredByRuleId ?? undefined;
      if (patch.falsePositiveId !== undefined) merged.falsePositiveId = patch.falsePositiveId ?? undefined;
      updated.push(merged);
      return merged;
    });
    await this.issueStore.set(runId, next);
    return updated;
  }
}

/** CSV and HTML reports are built from the real findings and downloaded; Excel/PDF are not produced yet. */
export class LocalReportService implements ReportService {
  private reports: ReportRecord[] = localStore.read<ReportRecord[]>('reports', []);

  constructor(
    private readonly results: QaResultsRepository,
    private readonly platform: PlatformService,
  ) {}

  async listReports(): Promise<ReportRecord[]> {
    return [...this.reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** The report file, built from the run's findings. */
  private async render(run: QaRun, issues: QaIssue[], format: ReportFormat, options: ReportOptions): Promise<{ data: Uint8Array; mime: string }> {
    const text = (value: string) => new TextEncoder().encode(value);
    switch (format) {
      case 'csv':
        return { data: text(issuesToCsv(run, issues, options)), mime: 'text/csv;charset=utf-8' };
      case 'html':
        return { data: text(runToHtml(run, issues, options)), mime: 'text/html;charset=utf-8' };
      case 'xlsx':
        return { data: runToXlsx(run, issues, options), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      case 'pdf':
        if (!this.platform.printToPdf) throw new Error('PDF reports need Trados Studio. In the browser preview, create an HTML report and print it.');
        return { data: await this.platform.printToPdf(runToHtml(run, issues, options)), mime: 'application/pdf' };
      default:
        throw new Error(`Unknown report format: ${String(format)}`);
    }
  }

  async generateReport(request: ReportRequest): Promise<ReportRecord> {
    const run = await this.results.getRun(request.runId);
    if (!run) throw new Error('The selected QA run no longer exists.');
    const issues = await this.results.getIssues(request.runId);
    const included = issuesForReport(issues, request.options);
    const folder = request.outputFolder.replace(/[\\/]+$/, '');
    const fileName = `${request.fileName}.${request.format}`;
    const { data } = await this.render(run, issues, request.format, request.options);
    // Inside Trados the plug-in writes the file into the folder; elsewhere it is downloaded on request.
    const savedPath = this.platform.saveReportFile ? await this.platform.saveReportFile(folder, fileName, data) : undefined;
    const record: ReportRecord = {
      id: makeId('rpt'),
      runId: run.id,
      runNumber: run.number,
      projectName: run.projectName,
      format: request.format,
      fileName: savedPath ? (savedPath.split(/[\\/]/).pop() ?? fileName) : fileName,
      outputPath: savedPath ?? `${folder}\\${fileName}`,
      saved: Boolean(savedPath),
      createdAt: new Date().toISOString(),
      sizeBytes: data.length,
      issueCount: included.length,
      options: request.options,
    };
    this.reports = [record, ...this.reports];
    localStore.write('reports', this.reports);
    return record;
  }

  canDownload(record: ReportRecord): boolean {
    return record.format !== 'pdf' || Boolean(this.platform.printToPdf);
  }

  async download(record: ReportRecord): Promise<void> {
    const run = await this.results.getRun(record.runId);
    if (!run) throw new Error('The QA run for this report no longer exists.');
    const issues = await this.results.getIssues(record.runId);
    const { data, mime } = await this.render(run, issues, record.format, record.options);
    this.platform.downloadFile(record.fileName, data, mime);
  }

  async deleteReport(reportId: string): Promise<void> {
    this.reports = this.reports.filter((r) => r.id !== reportId);
    localStore.write('reports', this.reports);
  }
}

/** Browser preview: AI settings are kept, but no request can be sent (the API key needs the host). */
export class LocalAiService extends MockAiService {
  /** No AI request can be sent from here: AI Settings and the QA run say so. */
  readonly available = false;

  listProviders(): AiProviderInfo[] {
    return AI_PROVIDERS;
  }

  listFeatures(): AiFeatureInfo[] {
    return AI_FEATURES;
  }

  async testConnection(settings: AiSettings): Promise<AiConnectionTestResult> {
    return {
      ok: false,
      testedAt: new Date().toISOString(),
      model: settings.model,
      message: 'Not connected: AI requests need the Fidelis plug-in in Trados Studio, which keeps the API key. Settings are saved locally; AI checks are skipped during QA runs.',
    };
  }

  async getUsage(): Promise<AiUsageSnapshot> {
    const period = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date());
    return { periodLabel: period, tokensUsed: 0, requests: 0, segmentsReviewed: 0, estimatedCostUsd: 0 };
  }
}
