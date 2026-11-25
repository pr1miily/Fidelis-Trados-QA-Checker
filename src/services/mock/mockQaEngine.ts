import type {
  MockRunSpeed,
  ProjectFile,
  QaCategoryId,
  QaIssue,
  QaIssuePreview,
  QaLogEntry,
  QaProgress,
  QaRunHandle,
  QaRunOutcome,
  QaRunRequest,
  QaStage,
  Severity,
} from '../../models';
import { formatDuration, formatNumber } from '../../lib/format';
import { hashString, makeId } from '../../lib/ids';
import { categoryLabel } from '../../qa/checkCatalog';
import { activeChecks, type ActiveCheck } from '../../qa/configuration';
import type { QaEngine } from '../types';
import { generateIssues } from './data/issueGenerator';
import { applyIgnoreRules, summarizeRun } from '../../qa/runSummary';

export const MOCK_ENGINE_VERSION = 1;

/** Stored on the run (engineMeta.recipe) so the mock can regenerate identical findings later. */
export interface MockRunRecipe {
  version: number;
  seed: number;
  intensity: number;
  aiEnabled: boolean;
  configuration: QaRunRequest['configuration'];
  ignoreRules: QaRunRequest['ignoreRules'];
}

interface MockEngineDeps {
  getSpeed(): MockRunSpeed;
  nextRunNumber(projectId: string): number;
}

type StageKind = 'load' | 'read' | 'scan' | 'project' | 'ai' | 'compile';

interface PlannedStage {
  id: string;
  label: string;
  kind: StageKind;
  categoryId?: QaCategoryId;
  weight: number;
  checkLabels: string[];
  skippedReason?: string;
  issues: QaIssue[];
}

const SCAN_ORDER: { category: QaCategoryId; label: string }[] = [
  { category: 'tags', label: 'Checking HTML/XML tags' },
  { category: 'placeholders', label: 'Checking variables & placeholders' },
  { category: 'numbers', label: 'Checking numbers' },
  { category: 'spacing', label: 'Checking spacing' },
  { category: 'punctuation', label: 'Checking punctuation' },
  { category: 'specialCharacters', label: 'Checking special characters' },
  { category: 'capitalization', label: 'Checking capitalization' },
  { category: 'repeatedWords', label: 'Checking repeated words' },
  { category: 'length', label: 'Checking source/target length' },
  { category: 'untranslated', label: 'Checking untranslated text' },
  { category: 'custom', label: 'Running custom checks' },
];

const BASE_DURATION: Record<MockRunSpeed, number> = { fast: 6500, realistic: 15000, slow: 30000 };
const TICK_MS = 90;
const LOG_LIMIT = 250;

function stageKeyForIssue(issue: QaIssue): string {
  if (issue.checkId === 'terminology.termbase') return 'terminology';
  if (issue.categoryId === 'ai') return 'ai';
  return issue.categoryId;
}

function planStages(checks: ActiveCheck[], issues: QaIssue[], aiRequested: boolean, aiChecksEnabled: boolean): PlannedStage[] {
  const byStage = new Map<string, QaIssue[]>();
  for (const issue of issues) {
    const key = stageKeyForIssue(issue);
    byStage.set(key, [...(byStage.get(key) ?? []), issue]);
  }
  const checksIn = (predicate: (c: ActiveCheck) => boolean) => checks.filter(predicate).map((c) => c.label);

  const stages: PlannedStage[] = [
    { id: 'load', label: 'Loading project', kind: 'load', weight: 3, checkLabels: ['Reading project settings'], issues: [] },
    { id: 'read', label: 'Reading files', kind: 'read', weight: 9, checkLabels: ['Parsing bilingual file (read-only)'], issues: [] },
  ];

  for (const { category, label } of SCAN_ORDER) {
    const labels = checksIn((c) => c.categoryId === category);
    if (labels.length === 0) continue;
    stages.push({ id: category, label, kind: 'scan', categoryId: category, weight: 2 + labels.length, checkLabels: labels, issues: byStage.get(category) ?? [] });
  }

  const consistency = checksIn((c) => c.checkId === 'terminology.inconsistentTarget' || c.checkId === 'terminology.inconsistentSource');
  if (consistency.length > 0) {
    stages.push({ id: 'consistency', label: 'Checking translation consistency', kind: 'project', categoryId: 'consistency', weight: 6, checkLabels: consistency, issues: byStage.get('consistency') ?? [] });
  }
  const termbase = checksIn((c) => c.checkId === 'terminology.termbase');
  if (termbase.length > 0) {
    stages.push({ id: 'terminology', label: 'Checking terminology (termbase)', kind: 'project', categoryId: 'terminology', weight: 5, checkLabels: ['Termbase lookup'], issues: byStage.get('terminology') ?? [] });
  }

  const aiLabels = checksIn((c) => c.categoryId === 'ai');
  stages.push({
    id: 'ai',
    label: 'Running AI-assisted checks',
    kind: 'ai',
    categoryId: 'ai',
    weight: aiLabels.length > 0 ? 12 : 0,
    checkLabels: aiLabels,
    skippedReason: !aiRequested ? 'AI assistance is disabled' : !aiChecksEnabled ? 'No AI checks enabled in this profile' : undefined,
    issues: byStage.get('ai') ?? [],
  });

  stages.push({ id: 'compile', label: 'Compiling results', kind: 'compile', weight: 2, checkLabels: ['Building summary'], issues: [] });
  return stages;
}

function preview(issue: QaIssue): QaIssuePreview {
  return {
    id: issue.id,
    fileName: issue.fileName,
    segmentNumber: issue.segmentNumber,
    severity: issue.severity,
    categoryId: issue.categoryId,
    message: issue.message,
  };
}

/**
 * MOCK ONLY. Simulates a QA run with realistic staged progress. Findings come
 * from the deterministic generator; no file is opened.
 */
export class MockQaEngine implements QaEngine {
  readonly name = 'Mock QA engine';

  constructor(private readonly deps: MockEngineDeps) {}

  startRun(request: QaRunRequest, onProgress: (progress: QaProgress) => void): QaRunHandle {
    const runId = makeId('run');
    const runNumber = this.deps.nextRunNumber(request.project.id);
    const seed = hashString(runId);
    const intensity = Math.max(0.5, 1.05 - 0.07 * (runNumber - 1)) * (0.92 + (seed % 17) / 100);
    const aiEnabled = request.ai.enabled;
    const { project, configuration } = request;
    const checks = activeChecks(configuration, aiEnabled);
    const scopeLanguages = configuration.scope.targetLanguages;
    const files: ProjectFile[] = project.files.filter((f) => scopeLanguages.length === 0 || scopeLanguages.includes(f.targetLanguage));
    const fileIndex = new Map(files.map((f, i) => [f.id, i]));

    const rawIssues = generateIssues({ runId, project, configuration, aiEnabled, seed, intensity });
    const issues = applyIgnoreRules(rawIssues, request.ignoreRules, project.id);
    const aiChecksEnabled = activeChecks(configuration, true).some((c) => c.categoryId === 'ai');
    const plan = planStages(checks, issues, aiEnabled, aiChecksEnabled);
    const activePlan = plan.filter((s) => !s.skippedReason);
    const totalWeight = activePlan.reduce((sum, s) => sum + s.weight, 0);
    const segmentsTotal = files.reduce((sum, f) => sum + f.segmentCount, 0);
    const sizeFactor = Math.min(1.5, Math.max(0.7, 0.65 + segmentsTotal / 6000));
    const duration = BASE_DURATION[this.deps.getSpeed()] * sizeFactor;
    const startedAt = new Date();
    const startTime = performance.now();

    const log: QaLogEntry[] = [];
    const addLog = (level: QaLogEntry['level'], message: string) => {
      log.push({ at: new Date().toISOString(), level, message });
      if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
    };
    addLog('info', `QA run #${runNumber} started · profile “${request.profile.name}” · ${checks.length} checks`);

    const revealed = new Set<string>();
    const revealedList: QaIssue[] = [];
    const reveal = (issue: QaIssue) => {
      if (revealed.has(issue.id)) return;
      revealed.add(issue.id);
      revealedList.push(issue);
    };
    const startedStages = new Set<string>();
    const finishedStages = new Set<string>();
    const readFilesLogged = new Set<number>();

    let timer: ReturnType<typeof setInterval> | undefined;
    let settled = false;
    let resolveDone: (outcome: QaRunOutcome) => void = () => undefined;
    const done = new Promise<QaRunOutcome>((resolve) => {
      resolveDone = resolve;
    });

    const severityCount = (): Record<Severity, number> => {
      const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
      for (const issue of revealedList) if (issue.status !== 'ignored') counts[issue.severity]++;
      return counts;
    };

    const finishStage = (stage: PlannedStage) => {
      if (finishedStages.has(stage.id)) return;
      finishedStages.add(stage.id);
      stage.issues.forEach(reveal);
      const counted = stage.issues.filter((i) => i.status !== 'ignored');
      if (stage.kind === 'load') addLog('success', `Project loaded: ${project.name} · ${project.sourceLanguage} → ${project.targetLanguages.join(', ')}`);
      else if (stage.kind === 'read') addLog('success', `${files.length} files opened read-only · ${formatNumber(segmentsTotal)} segments`);
      else if (stage.kind === 'compile') addLog('info', 'Results compiled');
      else {
        const fileCount = new Set(counted.map((i) => i.fileId)).size;
        const name = stage.kind === 'scan' && stage.categoryId ? categoryLabel(stage.categoryId) : stage.label.replace(/^(Checking|Running) /, '');
        addLog(
          counted.length > 0 ? 'warn' : 'success',
          counted.length > 0
            ? `${name}: ${formatNumber(counted.length)} issue${counted.length === 1 ? '' : 's'} in ${fileCount} file${fileCount === 1 ? '' : 's'}`
            : `${name}: no issues found`,
        );
      }
    };

    const buildStages = (currentId?: string, phase: QaProgress['phase'] = 'running'): QaStage[] =>
      plan.map((stage) => {
        if (stage.skippedReason) return { id: stage.id, label: stage.label, status: 'skipped', detail: stage.skippedReason, categoryId: stage.categoryId };
        const count = stage.issues.filter((i) => i.status !== 'ignored').length;
        const doneDetail = stage.kind === 'scan' || stage.kind === 'project' || stage.kind === 'ai' ? (count > 0 ? `${formatNumber(count)} issue${count === 1 ? '' : 's'}` : 'No issues') : undefined;
        if (finishedStages.has(stage.id)) return { id: stage.id, label: stage.label, status: 'done', detail: doneDetail, categoryId: stage.categoryId };
        if (stage.id === currentId && phase === 'running') return { id: stage.id, label: stage.label, status: 'running', categoryId: stage.categoryId };
        return { id: stage.id, label: stage.label, status: 'pending', categoryId: stage.categoryId };
      });

    for (const stage of plan) {
      if (stage.skippedReason) addLog('info', `${stage.label} skipped — ${stage.skippedReason}`);
    }

    const emit = (progress: Omit<QaProgress, 'runId' | 'runNumber' | 'log' | 'recentIssues' | 'issuesFound' | 'issuesBySeverity'>) => {
      const bySeverity = severityCount();
      onProgress({
        ...progress,
        runId,
        runNumber,
        issuesFound: bySeverity.error + bySeverity.warning + bySeverity.info,
        issuesBySeverity: bySeverity,
        log: [...log],
        recentIssues: revealedList.filter((i) => i.status !== 'ignored').slice(-8).reverse().map(preview),
      });
    };

    const complete = () => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      activePlan.forEach(finishStage);
      const elapsed = performance.now() - startTime;
      const run = summarizeRun({
        runId,
        number: runNumber,
        project,
        profile: request.profile,
        configuration,
        aiEnabled,
        issues,
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Math.round(elapsed),
        engineMeta: {
          recipe: { version: MOCK_ENGINE_VERSION, seed, intensity, aiEnabled, configuration, ignoreRules: request.ignoreRules } satisfies MockRunRecipe,
        },
      });
      addLog(
        'success',
        `QA run completed in ${formatDuration(elapsed)} · ${formatNumber(run.summary.totalIssues)} issues (${formatNumber(run.summary.errors)} errors, ${formatNumber(run.summary.warnings)} warnings, ${formatNumber(run.summary.infos)} info)`,
      );
      emit({
        phase: 'completed',
        stages: buildStages(undefined, 'completed'),
        percent: 100,
        filesProcessed: files.length,
        filesTotal: files.length,
        segmentsProcessed: segmentsTotal,
        segmentsTotal,
        elapsedMs: elapsed,
        estimatedRemainingMs: 0,
      });
      resolveDone({ status: 'completed', run, issues });
    };

    const tick = () => {
      if (settled) return;
      const elapsed = performance.now() - startTime;
      const fraction = Math.min(1, elapsed / duration);
      if (fraction >= 1) {
        complete();
        return;
      }

      // Locate the current stage by cumulative weight.
      let cursor = 0;
      let current = activePlan[activePlan.length - 1];
      let stageFraction = 1;
      for (const stage of activePlan) {
        const share = stage.weight / totalWeight;
        if (fraction < cursor + share) {
          current = stage;
          stageFraction = (fraction - cursor) / share;
          break;
        }
        finishStage(stage);
        cursor += share;
      }

      if (!startedStages.has(current.id)) {
        startedStages.add(current.id);
        if (current.kind === 'ai') addLog('info', `Sending flagged segments to ${request.ai.model ?? 'the AI provider'} in batches (simulated)`);
      }

      const fileProgress = stageFraction * files.length;
      const processedFiles = Math.min(files.length, Math.floor(fileProgress));
      const activeFile = files[Math.min(files.length - 1, processedFiles)];
      const segmentsDone =
        files.slice(0, processedFiles).reduce((sum, f) => sum + f.segmentCount, 0) +
        (activeFile && processedFiles < files.length ? Math.floor((fileProgress - processedFiles) * activeFile.segmentCount) : 0);

      let currentFile: string | undefined = activeFile?.name;
      let currentCheck = current.checkLabels.length > 0 ? current.checkLabels[Math.floor(elapsed / 420) % current.checkLabels.length] : undefined;

      switch (current.kind) {
        case 'load':
          currentFile = project.projectFilePath.split('\\').pop();
          break;
        case 'read':
          for (let i = 0; i < processedFiles; i++) {
            if (!readFilesLogged.has(i)) {
              readFilesLogged.add(i);
              addLog('info', `Read ${files[i].name} · ${formatNumber(files[i].segmentCount)} segments, ${formatNumber(files[i].wordCount)} words`);
            }
          }
          break;
        case 'scan':
          for (const issue of current.issues) {
            if ((fileIndex.get(issue.fileId) ?? 0) < processedFiles) reveal(issue);
          }
          break;
        case 'project':
        case 'ai': {
          const count = Math.floor(stageFraction * current.issues.length);
          current.issues.slice(0, count).forEach(reveal);
          if (current.kind === 'ai') {
            const batches = Math.max(1, Math.ceil(current.issues.length / 4) + 2);
            currentCheck = `${current.checkLabels[Math.floor(elapsed / 600) % Math.max(1, current.checkLabels.length)] ?? 'AI review'} · batch ${Math.min(batches, Math.floor(stageFraction * batches) + 1)} of ${batches}`;
          }
          break;
        }
        case 'compile':
          currentFile = undefined;
          break;
      }

      const showFileCounters = current.kind !== 'load' && current.kind !== 'compile';
      emit({
        phase: 'running',
        stages: buildStages(current.id),
        percent: Math.min(99.5, fraction * 100),
        currentStageId: current.id,
        currentFile,
        currentFileNumber: showFileCounters && currentFile === activeFile?.name ? Math.min(files.length, processedFiles + 1) : undefined,
        currentCheck,
        filesProcessed: showFileCounters ? processedFiles : current.kind === 'compile' ? files.length : 0,
        filesTotal: files.length,
        segmentsProcessed: showFileCounters ? segmentsDone : current.kind === 'compile' ? segmentsTotal : 0,
        segmentsTotal,
        elapsedMs: elapsed,
        estimatedRemainingMs: Math.max(0, duration - elapsed),
      });
    };

    timer = setInterval(tick, TICK_MS);
    setTimeout(tick, 0);

    return {
      runId,
      done,
      cancel: () => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        addLog('warn', 'QA run cancelled by user · no results were saved');
        const elapsed = performance.now() - startTime;
        emit({
          phase: 'cancelled',
          stages: buildStages(undefined, 'cancelled'),
          percent: Math.min(99.5, (elapsed / duration) * 100),
          filesProcessed: 0,
          filesTotal: files.length,
          segmentsProcessed: 0,
          segmentsTotal,
          elapsedMs: elapsed,
          estimatedRemainingMs: undefined,
        });
        resolveDone({ status: 'cancelled' });
      },
    };
  }
}
