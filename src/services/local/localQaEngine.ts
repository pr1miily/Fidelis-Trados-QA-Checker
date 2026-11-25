import type {
  IgnoreRule,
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
  TradosProject,
} from '../../models';
import { formatDuration, formatNumber } from '../../lib/format';
import { makeId } from '../../lib/ids';
import { categoryLabel, getCheck } from '../../qa/checkCatalog';
import { activeChecks, type ActiveCheck } from '../../qa/configuration';
import { segmentEditKey, type RecheckResult } from '../../qa/recheck';
import { compileCustomRule, evaluateCustomRule, type CompiledRule } from '../../qa/engine/customRules';
import { inconsistentSources, inconsistentTargets, maxCharacters, type LocatedFinding } from '../../qa/engine/projectChecks';
import { SEGMENT_CHECKS } from '../../qa/engine/segmentChecks';
import { isEmptyTarget, plainText } from '../../qa/engine/text';
import { termbaseFindings, type TerminologyLookup } from '../../qa/engine/terminology';
import { tmFindings, type TmLookup } from '../../qa/engine/translationMemory';
import type { Finding, QaFileInput, QaSegment } from '../../qa/engine/types';
import { findMatchingRule } from '../../qa/ignoreRules';
import { scopeKey } from '../../qa/issueFilters';
import { summarizeRun } from '../../qa/runSummary';
import type { AiReviewSegment, AiService, QaEngine, RecheckRequest } from '../types';
import { logError, logInfo, logWarning } from '../diagnostics/logger';
import type { FileFingerprint } from './fileBridge';
import type { QaDataService } from './qaDataService';
import type { ReferenceFileService } from './referenceFileService';

export const LOCAL_ENGINE_VERSION = 1;

interface EngineDeps {
  data: QaDataService;
  references: ReferenceFileService;
  nextRunNumber(projectId: string): number;
  /** Runs before anything is read; throwing refuses the run (inside Trados: the Trados API must answer). */
  preflight?: (project: TradosProject) => Promise<void>;
  /** Termbase search (inside Trados only); without it the termbase check is skipped. */
  terminology?: TerminologyLookup;
  /** TM search (inside Trados only); without it the TM consistency check is skipped. */
  tm?: TmLookup;
  /** AI review (Trados plug-in); without it the AI checks are skipped. */
  ai?: AiService;
}

type StageKind = 'load' | 'read' | 'scan' | 'project' | 'ai' | 'skip' | 'verify' | 'compile';

interface PlannedStage {
  id: string;
  label: string;
  kind: StageKind;
  categoryId?: QaCategoryId;
  checks: ActiveCheck[];
  weight: number;
  skippedReason?: string;
  status: QaStage['status'];
  issues: number;
}

const SCAN_ORDER: { category: QaCategoryId; label: string }[] = [
  { category: 'untranslated', label: 'Checking untranslated text' },
  { category: 'tags', label: 'Checking HTML/XML tags' },
  { category: 'placeholders', label: 'Checking variables & placeholders' },
  { category: 'numbers', label: 'Checking numbers' },
  { category: 'spacing', label: 'Checking spacing' },
  { category: 'punctuation', label: 'Checking punctuation' },
  { category: 'specialCharacters', label: 'Checking special characters' },
  { category: 'capitalization', label: 'Checking capitalization' },
  { category: 'repeatedWords', label: 'Checking repeated words' },
  { category: 'length', label: 'Checking source/target length' },
  { category: 'custom', label: 'Running custom and Trados rules' },
];

const LOG_LIMIT = 300;
/** Work runs in slices of about this length, then the page gets a turn to paint and react (cancel). */
const SLICE_MS = 40;

class Cancelled extends Error {}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 100% and context matches from a translation memory. */
function isExactMatch(segment: QaSegment): boolean {
  return segment.origin === 'tm' && (segment.percent ?? 0) >= 100;
}

/** Segments translated by PerfectMatch (Trados origin "document-match"). */
function isPerfectMatch(segment: QaSegment): boolean {
  return segment.origin === 'document-match';
}

/** Position of each segment in its file, built once per file: a large run has thousands of findings. */
const segmentIndexes = new WeakMap<QaFileInput, Map<QaSegment, number>>();
function positionOf(input: QaFileInput, segment: QaSegment): number {
  let positions = segmentIndexes.get(input);
  if (!positions) segmentIndexes.set(input, (positions = new Map(input.segments.map((s, i) => [s, i]))));
  return positions.get(segment) ?? -1;
}

/** Identity of a finding: an identical one for the same segment is a duplicate; a different range or text is a distinct error. */
function duplicateKey(finding: Finding, segment: QaSegment): string {
  const ranges = (list: Finding['sourceHighlights']) => (list ?? []).map((r) => `${r.start}-${r.end}`).join(',');
  return [segment.fileId, segment.paragraphUnitId, segment.id, finding.checkId, finding.message, finding.detail, ranges(finding.sourceHighlights), ranges(finding.targetHighlights)].join('\u0001');
}

interface SearchFile {
  input: QaFileInput;
  segments: QaSegment[];
  /** Segments with a translation and source text: the ones searched. */
  candidates: QaSegment[];
  texts: Set<string>;
}

/**
 * The files of a run grouped by language pair, with each file's distinct source texts. The termbase and TM are
 * searched once per pair: a text several files share is searched once, and the requests are full (three termbase
 * requests run at once, so a project of many small files is no longer searched one small request at a time).
 */
function searchGroups(scope: Map<QaFileInput, QaSegment[]>): { files: SearchFile[]; texts: string[] }[] {
  const groups = new Map<string, SearchFile[]>();
  for (const [input, segments] of scope) {
    const candidates = segments.filter((s) => !isEmptyTarget(s.target) && plainText(s.source).trim());
    const key = `${input.sourceLanguage}\u0001${input.targetLanguage}`;
    groups.set(key, [...(groups.get(key) ?? []), { input, segments, candidates, texts: new Set(candidates.map((s) => plainText(s.source))) }]);
  }
  return [...groups.values()].map((files) => ({ files, texts: [...new Set(files.flatMap((f) => [...f.texts]))] }));
}

/** A search started before its step: what it reported so far is handed over when the step begins. */
interface SearchAhead<G, T> {
  group: G;
  result: Promise<T>;
  follow(listener: (done: number, searched?: string[]) => void): void;
}

/** Starts one search per group, one group after the other (a failure stops the rest); each is awaited in its step. */
function searchAhead<G, T>(groups: G[], start: (group: G, onProgress: (done: number, searched?: string[]) => void) => Promise<T>, check: () => void): SearchAhead<G, T>[] {
  let previous: Promise<unknown> = Promise.resolve();
  return groups.map((group) => {
    const seen: [number, string[] | undefined][] = [];
    let listener: ((done: number, searched?: string[]) => void) | undefined;
    const result = previous.then(() => {
      check();
      return start(group, (done, searched) => {
        check();
        seen.push([done, searched]);
        listener?.(done, searched);
      });
    });
    // A failure surfaces in its step; a cancelled run never gets there.
    result.catch(() => undefined);
    previous = result;
    return {
      group,
      result,
      follow(next) {
        for (const [done, searched] of seen) next(done, searched);
        listener = next;
      },
    };
  });
}

/** A finding as a QaIssue of a run (open; ignore rules are applied by the caller). */
function issueFrom(finding: Finding, segment: QaSegment, input: QaFileInput, check: ActiveCheck, runId: string, id: string): QaIssue {
  const list = input.segments;
  const index = positionOf(input, segment);
  const snippet = (s: QaSegment | undefined) => (s ? { segmentNumber: s.number, source: s.source.text, target: s.target.text } : undefined);
  return {
    id,
    runId,
    fileId: segment.fileId,
    fileName: segment.fileName,
    targetLanguage: input.targetLanguage,
    segmentNumber: segment.number,
    segmentId: segment.id,
    paragraphUnitId: segment.paragraphUnitId,
    checkId: finding.checkId,
    categoryId: check.categoryId,
    severity: check.severity,
    origin: check.categoryId === 'ai' ? 'ai' : 'rule',
    message: finding.message,
    detail: finding.detail,
    expected: finding.expected,
    source: segment.source.text,
    target: segment.target.text,
    lookupSource: plainText(segment.source),
    lookupTarget: plainText(segment.target),
    sourceHighlights: finding.sourceHighlights ?? [],
    targetHighlights: finding.targetHighlights ?? [],
    suggestion: finding.suggestion !== undefined && finding.suggestion !== segment.target.text ? finding.suggestion : undefined,
    segmentStatus: segment.status,
    matchInfo: segment.matchInfo,
    locked: segment.locked,
    status: 'open',
    context: { previous: snippet(list[index - 1]), next: snippet(list[index + 1]) },
    relatedSegments: finding.relatedSegments,
    reference: finding.reference,
    sourceRef: segment.sourceRef,
    comments: segment.comments.length > 0 ? segment.comments : undefined,
    aiConfidence: finding.confidence,
    aiModel: finding.aiModel,
  };
}

/** Rule-based QA engine working on the files in "Reference Files". Opens files read-only. */
export class LocalQaEngine implements QaEngine {
  readonly name = 'Fidelis rule-based QA (local files)';

  constructor(private readonly deps: EngineDeps) {}

  /**
   * Re-checks segments of one file after an edit was saved: the saved file is read again (as a run reads it)
   * and the run's segment checks (rules, custom rules, maximum length) run on those segments, with the run's
   * scope. Termbase terms and TM matches (inside Trados) are searched again for those segments when the run
   * checked them. Consistency checks need the whole project and AI checks a provider: they are left for the next run.
   */
  async recheckSegments(request: RecheckRequest): Promise<RecheckResult> {
    const { project, run, configuration, file } = request;
    this.deps.references.forget(file.path);
    const input = await this.deps.data.loadFile(project, file);
    const wanted = new Set(request.segments.map((s) => `${s.paragraphUnitId}\u0001${s.id}`));
    const segments = input.segments.filter((s) => wanted.has(`${s.paragraphUnitId}\u0001${s.id}`));
    const ran = new Set(run.checks.map((c) => c.checkId));
    const checks = activeChecks(configuration, false).filter((c) => ran.has(c.checkId) && (c.categoryId === 'custom' || c.checkId === 'length.maxCharacters' || c.checkId in SEGMENT_CHECKS));
    const scope = configuration.scope;
    const inScope = segments.filter(
      (s) =>
        scope.segmentStatuses.includes(s.status) &&
        (!s.locked || scope.includeLockedSegments) &&
        !(scope.skipExactMatches && isExactMatch(s)) &&
        !(scope.skipPerfectMatches && isPerfectMatch(s)),
    );
    const translated = inScope.filter((s) => !isEmptyTarget(s.target));
    const customRules = new Map<string, CompiledRule>();
    for (const rule of configuration.customRules.filter((r) => r.enabled)) {
      const compiled = compileCustomRule(rule);
      if (!('error' in compiled)) customRules.set(compiled.checkId, compiled);
    }
    const issues: QaIssue[] = [];
    const reported = new Set<string>();
    const stamp = Date.now().toString(36);
    const addFor = (check: ActiveCheck) => (finding: Finding, segment: QaSegment) => {
      if (finding.checkId !== check.checkId) return;
      const key = duplicateKey(finding, segment);
      if (reported.has(key)) return;
      reported.add(key);
      const issue = issueFrom(finding, segment, input, check, run.id, `${run.id}_r${stamp}_${issues.length + 1}`);
      const rule = findMatchingRule(request.ignoreRules, issue, project.id);
      if (rule) {
        issue.status = 'ignored';
        issue.ignoredByRuleId = rule.id;
      }
      issues.push(issue);
    };
    for (const check of checks) {
      const add = addFor(check);
      const context = { sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, options: configuration.checks[check.checkId]?.options ?? {} };
      if (check.categoryId === 'custom') {
        const compiled = customRules.get(check.checkId);
        if (compiled) for (const s of translated) for (const f of evaluateCustomRule(compiled, s, input.targetLanguage)) add(f, s);
      } else if (check.checkId === 'length.maxCharacters') {
        for (const f of maxCharacters(translated, context.options)) add(f, f.segment);
      } else {
        for (const s of check.checkId === 'untranslated.empty' ? inScope : translated) for (const f of SEGMENT_CHECKS[check.checkId](s, context)) add(f, s);
      }
    }
    // The edit replaced the whole translation: a term fixed by it closes its finding too.
    const termCheck = ran.has('terminology.termbase') && this.deps.terminology ? activeChecks(configuration, false).find((c) => c.checkId === 'terminology.termbase') : undefined;
    let termChecked = false;
    if (termCheck && this.deps.terminology) {
      const candidates = translated.filter((s) => plainText(s.source).trim());
      try {
        const hits = await this.deps.terminology.lookup(project, input.sourceLanguage, input.targetLanguage, [...new Set(candidates.map((s) => plainText(s.source)))], () => undefined);
        const add = addFor(termCheck);
        for (const s of candidates) for (const f of termbaseFindings(s, hits.get(plainText(s.source)) ?? [])) add(f, s);
        termChecked = true;
      } catch (error) {
        // Not searched: the segment's termbase findings stay until the next run.
        logWarning('termbase', 'Termbase not searched for the re-check', { error, context: { runId: run.id, segments: candidates.length } });
      }
    }
    // The same for a translation that now follows (or no longer follows) the TM.
    const tmCheck = ran.has('terminology.tmConsistency') && this.deps.tm ? activeChecks(configuration, false).find((c) => c.checkId === 'terminology.tmConsistency') : undefined;
    let tmChecked = false;
    if (tmCheck && this.deps.tm) {
      const options = configuration.checks['terminology.tmConsistency']?.options ?? {};
      const minMatch = typeof options.minMatch === 'number' ? options.minMatch : 100;
      const ignoreCase = options.ignoreCase !== false;
      const candidates = translated.filter((s) => plainText(s.source).trim());
      try {
        const search = await this.deps.tm.lookup(project, input.sourceLanguage, input.targetLanguage, [...new Set(candidates.map((s) => plainText(s.source)))], minMatch, () => undefined);
        if (search.tms.length > 0) {
          const add = addFor(tmCheck);
          for (const s of candidates) for (const f of tmFindings(s, search.matches.get(plainText(s.source)) ?? [], { minMatch, ignoreCase })) add(f, s);
          tmChecked = true;
        }
      } catch (error) {
        // Not searched: the segment's TM findings stay until the next run.
        logWarning('tm', 'TM not searched for the re-check', { error, context: { runId: run.id, segments: candidates.length } });
      }
    }
    return {
      fileId: file.id,
      checkIds: [...checks.map((c) => c.checkId), ...(termChecked ? ['terminology.termbase'] : []), ...(tmChecked ? ['terminology.tmConsistency'] : [])],
      segments: segments.map((s) => ({ paragraphUnitId: s.paragraphUnitId, id: s.id, source: s.source.text, target: s.target.text, lookupTarget: plainText(s.target), status: s.status })),
      issues,
    };
  }

  startRun(request: QaRunRequest, onProgress: (progress: QaProgress) => void): QaRunHandle {
    const runId = makeId('run');
    const runNumber = request.source?.runNumber ?? this.deps.nextRunNumber(request.project.id);
    // External files come with their own reading and fingerprints; project files are read from the project folder.
    const loadFile = request.source ? (file: ProjectFile) => request.source!.load(file) : (file: ProjectFile) => this.deps.data.loadFile(request.project, file);
    const fingerprint = request.source ? (paths: string[]) => request.source!.fingerprint(paths) : (paths: string[]) => this.deps.references.fingerprint(paths);
    const { project, configuration } = request;
    const languages = configuration.scope.targetLanguages;
    const files = project.files.filter((f) => languages.length === 0 || languages.includes(f.targetLanguage));
    const checks = activeChecks(configuration, request.ai.enabled);
    const checkById = new Map(checks.map((c) => [c.checkId, c]));
    const startedAt = new Date();
    const startTime = performance.now();
    const segmentsTotal = files.reduce((sum, f) => sum + f.segmentCount, 0);

    // ------------------------------------------------------------ plan
    const plan: PlannedStage[] = [
      { id: 'load', label: 'Loading project', kind: 'load', checks: [], weight: 2, status: 'pending', issues: 0 },
      { id: 'read', label: 'Reading files (read-only)', kind: 'read', checks: [], weight: 8, status: 'pending', issues: 0 },
    ];
    for (const { category, label } of SCAN_ORDER) {
      const own = checks.filter((c) => c.categoryId === category);
      if (own.length > 0) plan.push({ id: category, label, kind: 'scan', categoryId: category, checks: own, weight: 2 + own.length, status: 'pending', issues: 0 });
    }
    const consistency = checks.filter((c) => c.checkId === 'terminology.inconsistentTarget' || c.checkId === 'terminology.inconsistentSource');
    if (consistency.length > 0) plan.push({ id: 'consistency', label: 'Checking translation consistency', kind: 'project', categoryId: 'consistency', checks: consistency, weight: 4, status: 'pending', issues: 0 });
    const termbase = checks.filter((c) => c.checkId === 'terminology.termbase');
    if (termbase.length > 0) {
      const enabledTermbases = project.resources ? project.resources.filter((r) => r.kind === 'termbase' && r.enabled).map((r) => r.name) : project.termbases;
      const skippedReason =
        enabledTermbases.length === 0 ? 'The project has no termbase' : !this.deps.terminology ? 'Termbase lookups need the Fidelis plug-in in Trados Studio' : undefined;
      plan.push({
        id: 'terminology',
        label: `Checking terminology (${enabledTermbases.join(', ') || 'termbase'})`,
        kind: skippedReason ? 'skip' : 'project',
        categoryId: 'terminology',
        checks: termbase,
        weight: skippedReason ? 0 : 8,
        status: skippedReason ? 'skipped' : 'pending',
        issues: 0,
        skippedReason,
      });
    }
    // Only a profile with the TM consistency check on queries the TMs; otherwise no stage and no TM request at all.
    const tmCheck = checks.filter((c) => c.checkId === 'terminology.tmConsistency');
    if (tmCheck.length > 0) {
      const enabledTms = (project.resources ?? []).filter((r) => r.kind === 'translationMemory' && r.enabled).map((r) => r.name);
      const skippedReason = !this.deps.tm ? 'TM lookups need the Fidelis plug-in in Trados Studio' : project.resources && enabledTms.length === 0 ? 'The project has no translation memory' : undefined;
      plan.push({
        id: 'tm',
        label: `Checking translation memory consistency (${enabledTms.join(', ') || 'TM'})`,
        kind: skippedReason ? 'skip' : 'project',
        categoryId: 'consistency',
        checks: tmCheck,
        weight: skippedReason ? 0 : 8,
        status: skippedReason ? 'skipped' : 'pending',
        issues: 0,
        skippedReason,
      });
    }
    const aiChecks = checks.filter((c) => c.categoryId === 'ai');
    const aiSkipped = !request.ai.enabled
      ? (request.ai.reason ?? 'AI assistance is disabled or not connected (no API key or account sign-in)')
      : !this.deps.ai?.review
        ? 'AI requests need the Fidelis plug-in in Trados Studio'
        : aiChecks.length === 0
          ? 'No AI check is enabled in the QA profile'
          : undefined;
    plan.push({
      id: 'ai',
      label: `Running AI-assisted checks${request.ai.via ? ` (${request.ai.via})` : request.ai.model ? ` (${request.ai.model})` : ''}`,
      kind: aiSkipped ? 'skip' : 'ai',
      categoryId: 'ai',
      checks: aiChecks,
      weight: aiSkipped ? 0 : 12,
      status: aiSkipped ? 'skipped' : 'pending',
      issues: 0,
      skippedReason: aiSkipped,
    });
    plan.push({ id: 'verify', label: 'Verifying files are unchanged', kind: 'verify', checks: [], weight: 3, status: 'pending', issues: 0 });
    plan.push({ id: 'compile', label: 'Compiling results', kind: 'compile', checks: [], weight: 1, status: 'pending', issues: 0 });
    const totalWeight = plan.reduce((sum, s) => sum + s.weight, 0);

    // ------------------------------------------------------------ state
    const log: QaLogEntry[] = [];
    const addLog = (level: QaLogEntry['level'], message: string) => {
      log.push({ at: new Date().toISOString(), level, message });
      if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
    };
    const issues: QaIssue[] = [];
    let issueCounter = 0;
    let cancelled = false;
    // Also stops the AI request in progress, not only the next one.
    const abort = new AbortController();
    let settled = false;
    let current: PlannedStage | undefined;
    let stageFraction = 0;
    let currentFile: string | undefined;
    /** Place of currentFile among the run's files, from 1: set as a file starts, so it does not move on before the next one. */
    let currentFileNumber: number | undefined;
    let currentCheck: string | undefined;
    let filesProcessed = 0;
    let segmentsProcessed = 0;
    let resolveDone: (outcome: QaRunOutcome) => void = () => undefined;
    const done = new Promise<QaRunOutcome>((resolve) => {
      resolveDone = resolve;
    });

    const percent = () => {
      let completed = 0;
      for (const stage of plan) {
        if (stage.status === 'done') completed += stage.weight;
        else if (stage === current) completed += stage.weight * stageFraction;
      }
      return Math.min(99.5, (completed / totalWeight) * 100);
    };

    const counted = () => issues.filter((i) => i.status !== 'ignored');

    const emit = (phase: QaProgress['phase'] = 'running') => {
      const visible = counted();
      const bySeverity: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
      for (const issue of visible) bySeverity[issue.severity]++;
      const elapsed = performance.now() - startTime;
      const p = phase === 'completed' ? 100 : percent();
      const stages: QaStage[] = plan.map((stage) => ({
        id: stage.id,
        label: stage.label,
        status: stage.status,
        categoryId: stage.categoryId,
        detail:
          stage.status === 'skipped'
            ? stage.skippedReason
            : stage.status === 'done' && (stage.kind === 'scan' || stage.kind === 'project' || stage.kind === 'ai')
              ? stage.issues > 0
                ? `${formatNumber(stage.issues)} issue${stage.issues === 1 ? '' : 's'}`
                : 'No issues'
              : undefined,
      }));
      const preview = (issue: QaIssue): QaIssuePreview => ({ id: issue.id, fileName: issue.fileName, segmentNumber: issue.segmentNumber, severity: issue.severity, categoryId: issue.categoryId, message: issue.message });
      onProgress({
        runId,
        runNumber,
        phase,
        stages,
        percent: p,
        currentStageId: phase === 'running' ? current?.id : undefined,
        currentFile: phase === 'running' ? currentFile : undefined,
        currentFileNumber: phase === 'running' ? currentFileNumber : undefined,
        currentCheck: phase === 'running' ? currentCheck : undefined,
        filesProcessed,
        filesTotal: files.length,
        segmentsProcessed,
        segmentsTotal,
        issuesFound: visible.length,
        issuesBySeverity: bySeverity,
        elapsedMs: elapsed,
        estimatedRemainingMs: phase === 'running' && p > 5 ? (elapsed * (100 - p)) / p : phase === 'completed' ? 0 : undefined,
        log: [...log],
        recentIssues: visible.slice(-8).reverse().map(preview),
      });
    };

    const checkCancelled = () => {
      if (cancelled) throw new Cancelled();
    };

    let sliceStart = performance.now();
    /** Yields to the page between files when the current slice of work is used up (no fixed pause per file). */
    const breathe = async () => {
      if (performance.now() - sliceStart < SLICE_MS) return;
      await pause(0);
      sliceStart = performance.now();
    };

    const begin = (stage: PlannedStage) => {
      current = stage;
      stage.status = 'running';
      stageFraction = 0;
      // Per-file stages count up from zero; the final steps cover everything that was read.
      const wholeRun = stage.kind === 'verify' || stage.kind === 'compile';
      filesProcessed = wholeRun ? files.length : 0;
      segmentsProcessed = wholeRun ? segmentsTotal : 0;
      currentFile = currentFileNumber = undefined;
      currentCheck = stage.checks[0]?.label;
      emit();
      return performance.now();
    };

    /** A file of the run starts (none: between files). */
    const startFile = (name: string | undefined) => {
      currentFile = name;
      currentFileNumber = name === undefined ? undefined : Math.min(filesProcessed + 1, files.length);
    };

    // Time each stage took (before the minimum display time), for the run's log entry: where a slow run spends its time.
    const stageMs: Record<string, number> = {};
    const finish = async (stage: PlannedStage, began: number) => {
      stageMs[stage.id] = Math.round(performance.now() - began);
      // A turn for the page between steps (paint, cancel).
      await breathe();
      checkCancelled();
      stage.status = 'done';
      stageFraction = 0;
    };

    const ignoreRules: IgnoreRule[] = request.ignoreRules;
    const reported = new Set<string>();
    const addFinding = (finding: Finding, segment: QaSegment, input: QaFileInput, stage: PlannedStage) => {
      const check = checkById.get(finding.checkId);
      if (!check) return;
      const key = duplicateKey(finding, segment);
      if (reported.has(key)) return;
      reported.add(key);
      const issue = issueFrom(finding, segment, input, check, runId, `${runId}_${++issueCounter}`);
      const rule = findMatchingRule(ignoreRules, issue, project.id);
      if (rule) {
        issue.status = 'ignored';
        issue.ignoredByRuleId = rule.id;
      } else {
        stage.issues++;
      }
      issues.push(issue);
    };

    // ------------------------------------------------------------- run
    const execute = async () => {
      const inputs: QaFileInput[] = [];
      let before: FileFingerprint[] = [];
      const notes: string[] = [];
      /** Files that could not be read are reported, never counted as passed. */
      const unreadable = new Map<string, string>();
      await this.deps.preflight?.(project);
      addLog('info', `QA run #${runNumber} started · profile “${request.profile.name}” · ${checks.length} checks`);
      for (const stage of plan) if (stage.skippedReason) addLog('info', `${stage.label} skipped: ${stage.skippedReason}`);

      // Load
      const load = plan[0];
      let began = begin(load);
      currentFile = project.projectFilePath.split(/[\\/]/).pop();
      addLog('success', `Project: ${project.name} · ${project.sourceLanguage} → ${project.targetLanguages.join(', ')} · ${files.length} files`);
      // An unfound template's name already says so ("Not found in Settings & Templates").
      if (project.template) addLog('info', `Template: ${project.template.name}`);
      await finish(load, began);

      // Read
      const read = plan[1];
      began = begin(read);
      // A fresh listing makes the cache re-read every file saved since the project was loaded.
      currentCheck = 'Listing project files';
      emit();
      if (!request.source) await this.deps.references.inventory(true);
      const unsaved = files.filter((f) => f.editorState === 'unsaved');
      if (unsaved.length > 0) {
        const message = `${formatNumber(unsaved.length)} file${unsaved.length === 1 ? ' has' : 's have'} unsaved changes in the Trados Editor (${unsaved.map((f) => f.name).join(', ')}). QA checks the saved files.`;
        addLog('warn', message);
        notes.push(message);
      }
      currentCheck = 'Reading bilingual files and source workbooks';
      for (const file of files) {
        checkCancelled();
        startFile(file.name);
        stageFraction = filesProcessed / Math.max(1, files.length);
        emit();
        try {
          const input = await loadFile(file);
          inputs.push(input);
          segmentsProcessed += input.segments.length;
          const rows = input.segments.filter((s) => s.sourceRef).length;
          addLog('info', `Read ${file.name} · ${formatNumber(input.segments.length)} segment${input.segments.length === 1 ? '' : 's'}${input.mode === 'bilingual' ? (rows > 0 ? ` · linked to ${formatNumber(rows)} workbook rows` : '') : ' · from workbook columns'}`);
          for (const note of input.notes) addLog('warn', `${file.name}: ${note}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const reference = logError('parser', 'A file could not be read for QA', { error, context: { file: file.name, runId } });
          unreadable.set(file.id, message);
          notes.push(`${file.name}: ${message}`);
          addLog('error', `Could not read ${file.name}: ${message} · reference ${reference}`);
        }
        filesProcessed++;
        await breathe();
      }
      checkCancelled();
      const inputPaths = [...new Set(inputs.flatMap((i) => i.inputPaths))];
      currentCheck = 'Fingerprinting input files (SHA-256)';
      emit();
      before = await fingerprint(inputPaths);
      addLog('success', `${formatNumber(inputs.length)} files opened read-only · ${formatNumber(inputPaths.length)} input files fingerprinted (SHA-256)`);
      await finish(read, began);

      // Scope
      const scope = configuration.scope;
      const seenSources = new Set<string>();
      const inScope = new Map<QaFileInput, QaSegment[]>();
      // Per file, the segments left out: Translation tells them from checked segments without findings.
      const outOfScope = new Map<string, string[]>();
      let skipped = 0;
      for (const input of inputs) {
        const list: QaSegment[] = [];
        for (const segment of input.segments) {
          const repetitionKey = `${input.targetLanguage}\u0001${plainText(segment.source).trim().toLowerCase()}`;
          const repeated = seenSources.has(repetitionKey);
          seenSources.add(repetitionKey);
          if (
            !scope.segmentStatuses.includes(segment.status) ||
            (segment.locked && !scope.includeLockedSegments) ||
            (scope.skipExactMatches && isExactMatch(segment)) ||
            (scope.skipPerfectMatches && isPerfectMatch(segment)) ||
            (scope.skipRepetitions && repeated)
          ) {
            skipped++;
            const left = outOfScope.get(segment.fileId) ?? [];
            left.push(scopeKey(segment.paragraphUnitId, segment.id));
            outOfScope.set(segment.fileId, left);
            continue;
          }
          list.push(segment);
        }
        inScope.set(input, list);
      }
      const scopedTotal = [...inScope.values()].reduce((sum, l) => sum + l.length, 0);
      if (skipped > 0) addLog('info', `${formatNumber(skipped)} segments outside the QA scope (status, locked, exact matches or repetitions) · ${formatNumber(scopedTotal)} checked`);

      const failedChecks = new Set<string>();
      const customRules = new Map<string, CompiledRule>();
      for (const rule of configuration.customRules.filter((r) => r.enabled)) {
        const compiled = compileCustomRule(rule);
        if ('error' in compiled) addLog('warn', compiled.error);
        else customRules.set(compiled.checkId, compiled);
      }

      // Category scans
      for (const stage of plan.filter((s) => s.kind === 'scan')) {
        began = begin(stage);
        for (const [input, segments] of inScope) {
          checkCancelled();
          startFile(input.fileName);
          stageFraction = filesProcessed / Math.max(1, inScope.size);
          // The file shown is the one being checked (the page is drawn only when the engine yields).
          emit();
          await breathe();
          for (const check of stage.checks) {
            currentCheck = check.label;
            const context = { sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, options: configuration.checks[check.checkId]?.options ?? {} };
            let segmentId: string | undefined;
            // A failing check is logged and reported as not run; the other checks go on.
            try {
              if (check.categoryId === 'custom') {
                const compiled = customRules.get(check.checkId);
                if (!compiled) continue;
                for (const segment of segments) {
                  segmentId = segment.id;
                  if (!isEmptyTarget(segment.target)) for (const f of evaluateCustomRule(compiled, segment, input.targetLanguage)) addFinding(f, segment, input, stage);
                }
                continue;
              }
              if (check.checkId === 'length.maxCharacters') {
                for (const f of maxCharacters(segments.filter((s) => !isEmptyTarget(s.target)), context.options)) addFinding(f, f.segment, input, stage);
                continue;
              }
              const run = SEGMENT_CHECKS[check.checkId];
              if (!run) continue;
              for (const segment of segments) {
                segmentId = segment.id;
                if (check.checkId !== 'untranslated.empty' && isEmptyTarget(segment.target)) continue;
                for (const finding of run(segment, context)) addFinding(finding, segment, input, stage);
              }
            } catch (error) {
              if (error instanceof Cancelled) throw error;
              const reference = logError('qa', `QA check ${check.checkId} failed`, { error, context: { check: check.checkId, file: input.fileName, segment: segmentId, runId } });
              failedChecks.add(check.checkId);
              const where = segmentId ? ` (segment ${segmentId})` : '';
              addLog('error', `${check.label} failed on ${input.fileName}${where}: ${error instanceof Error ? error.message : String(error)} · reference ${reference}. The check is reported as not run; the other checks continue.`);
            }
          }
          filesProcessed++;
          segmentsProcessed += segments.length;
          emit();
          await breathe();
        }
        await finish(stage, began);
        const name = stage.categoryId ? categoryLabel(stage.categoryId) : stage.label;
        const fileCount = new Set(issues.filter((i) => i.categoryId === stage.categoryId && i.status !== 'ignored').map((i) => i.fileId)).size;
        addLog(stage.issues > 0 ? 'warn' : 'success', stage.issues > 0 ? `${name}: ${formatNumber(stage.issues)} issue${stage.issues === 1 ? '' : 's'} in ${fileCount} file${fileCount === 1 ? '' : 's'}` : `${name}: no issues found`);
      }

      // Project-wide consistency
      const consistencyStage = plan.find((s) => s.id === 'consistency');
      if (consistencyStage) {
        began = begin(consistencyStage);
        const all = [...inScope.values()].flat();
        const owner = new Map<QaSegment, QaFileInput>();
        for (const [input, segments] of inScope) for (const s of segments) owner.set(s, input);
        const languageOf = (s: QaSegment) => owner.get(s)?.targetLanguage ?? '';
        const results: LocatedFinding[] = [];
        for (const check of consistencyStage.checks) {
          currentCheck = check.label;
          stageFraction = 0.5;
          emit();
          const options = configuration.checks[check.checkId]?.options ?? {};
          results.push(...(check.checkId === 'terminology.inconsistentTarget' ? inconsistentTargets(all, languageOf, options) : inconsistentSources(all, languageOf, options, (s) => owner.get(s)?.sourceLanguage ?? '')));
        }
        for (const f of results) addFinding(f, f.segment, owner.get(f.segment)!, consistencyStage);
        filesProcessed = inScope.size;
        segmentsProcessed = all.length;
        await finish(consistencyStage, began);
        addLog(consistencyStage.issues > 0 ? 'warn' : 'success', consistencyStage.issues > 0 ? `Consistency: ${formatNumber(consistencyStage.issues)} inconsistent segment${consistencyStage.issues === 1 ? '' : 's'} across the project` : 'Consistency: no issues found');
      }

      // A file of a search group counts as processed once every one of its texts has been searched.
      const searchProgress = (files: SearchFile[]) => {
        const waiting = new Map(files.map((f) => [f, new Set(f.texts)]));
        return (searched?: string[]) => {
          for (const [file, left] of waiting) {
            if (searched) for (const text of searched) left.delete(text);
            if (searched && left.size > 0) continue;
            waiting.delete(file);
            filesProcessed++;
            segmentsProcessed += file.segments.length;
          }
          // The file searched now: the first with texts left (texts are searched in the order of the files).
          startFile(waiting.keys().next().value?.input.fileName);
        };
      };

      // The TM is searched while the termbase is: nearly all of a run is these two waiting on their servers (98% of the
      // time in real runs). Findings are still added step by step, so their order does not depend on which answers first.
      const tmStage = plan.find((s) => s.id === 'tm' && s.kind === 'project');
      const tmOptions = configuration.checks['terminology.tmConsistency']?.options ?? {};
      const tmMinMatch = typeof tmOptions.minMatch === 'number' ? tmOptions.minMatch : 100;
      const tmStarted = performance.now();
      const tmSearches =
        tmStage && this.deps.tm
          ? searchAhead(searchGroups(inScope), (group, onProgress) => this.deps.tm!.lookup(project, group.files[0].input.sourceLanguage, group.files[0].input.targetLanguage, group.texts, tmMinMatch, onProgress), checkCancelled)
          : [];
      if (tmStage && tmSearches.length > 0) tmStage.status = 'running';
      void Promise.allSettled(tmSearches.map((s) => s.result)).then(() => {
        stageMs.tmSearch = Math.round(performance.now() - tmStarted);
      });

      // Termbase (inside Trados): every source segment is searched in the project's termbases, once per language pair.
      const termStage = plan.find((s) => s.id === 'terminology' && s.kind === 'project');
      if (termStage && this.deps.terminology) {
        began = begin(termStage);
        try {
          const groups = searchGroups(inScope);
          const total = groups.reduce((n, g) => n + g.texts.length, 0);
          let before = 0;
          for (const { files, texts } of groups) {
            const settle = searchProgress(files);
            settle([]);
            currentCheck = `Searching the termbase · ${formatNumber(texts.length)} segments`;
            emit();
            const hits = await this.deps.terminology.lookup(project, files[0].input.sourceLanguage, files[0].input.targetLanguage, texts, (searched, batch) => {
              checkCancelled();
              settle(batch ?? []);
              stageFraction = (before + searched) / Math.max(1, total);
              emit();
            });
            settle();
            for (const file of files) for (const segment of file.candidates) for (const f of termbaseFindings(segment, hits.get(plainText(segment.source)) ?? [])) addFinding(f, segment, file.input, termStage);
            before += texts.length;
            emit();
          }
          await finish(termStage, began);
          addLog(termStage.issues > 0 ? 'warn' : 'success', termStage.issues > 0 ? `Terminology: ${formatNumber(termStage.issues)} termbase term${termStage.issues === 1 ? '' : 's'} not used` : 'Terminology: all recognised termbase terms are used');
        } catch (error) {
          if (error instanceof Cancelled) throw error;
          // Not searched: reported as not checked, never as passed.
          const message = error instanceof Error ? error.message : String(error);
          const reference = logWarning('termbase', 'Termbase check not run', { error, context: { runId } });
          termStage.status = 'skipped';
          termStage.skippedReason = `Termbase not searched: ${message}`;
          addLog('error', `Terminology not checked: ${message} · reference ${reference}`);
        }
      }

      if (tmStage && this.deps.tm) {
        began = begin(tmStage);
        const minMatch = tmMinMatch;
        const ignoreCase = tmOptions.ignoreCase !== false;
        try {
          let searched = 0;
          const reported = new Set<string>();
          const total = tmSearches.reduce((n, s) => n + s.group.texts.length, 0);
          let before = 0;
          for (const { group: { files, texts }, result, follow } of tmSearches) {
            const settle = searchProgress(files);
            settle([]);
            currentCheck = `Searching the translation memories · ${formatNumber(texts.length)} segments`;
            emit();
            follow((done, batch) => {
              settle(batch ?? []);
              stageFraction = (before + done) / Math.max(1, total);
              emit();
            });
            const search = await result;
            settle();
            // A TM that cannot be opened or searched is named in the log; the others are still used.
            for (const problem of search.problems) {
              if (reported.has(problem.tm)) continue;
              reported.add(problem.tm);
              addLog('warn', `TM ${problem.tm} not searched: ${problem.reason}`);
              notes.push(`TM ${problem.tm} not searched: ${problem.reason}`);
            }
            searched = Math.max(searched, search.tms.length);
            if (search.tms.length > 0) {
              for (const file of files) for (const segment of file.candidates) for (const f of tmFindings(segment, search.matches.get(plainText(segment.source)) ?? [], { minMatch, ignoreCase })) addFinding(f, segment, file.input, tmStage);
            }
            before += texts.length;
            emit();
          }
          if (searched === 0) throw new Error(reported.size > 0 ? 'no translation memory of the project could be searched' : 'the project has no translation memory for this language pair');
          await finish(tmStage, began);
          addLog(tmStage.issues > 0 ? 'warn' : 'success', tmStage.issues > 0 ? `TM consistency: ${formatNumber(tmStage.issues)} translation${tmStage.issues === 1 ? '' : 's'} differ from the TM` : 'TM consistency: translations match the TM');
        } catch (error) {
          if (error instanceof Cancelled) throw error;
          // Not searched: reported as not checked, never as passed.
          const message = error instanceof Error ? error.message : String(error);
          const reference = logWarning('tm', 'TM consistency check not run', { error, context: { runId } });
          tmStage.status = 'skipped';
          tmStage.skippedReason = `TM not searched: ${message}`;
          addLog('error', `TM consistency not checked: ${message} · reference ${reference}`);
        }
      }

      // AI review: one request per batch of segments, within the limits of AI Settings.
      const aiStage = plan.find((s) => s.id === 'ai' && s.kind === 'ai');
      if (aiStage && this.deps.ai?.review) {
        began = begin(aiStage);
        try {
          const flagged = new Set(issues.filter((i) => i.status !== 'ignored').map((i) => segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId)));
          const located = new Map<string, { segment: QaSegment; input: QaFileInput }>();
          // shortcut: one review per language pair, so maxSegmentsPerRun applies per pair; fine while runs hold one or two pairs.
          const byPair = new Map<string, { input: QaFileInput; segments: AiReviewSegment[]; files: number; scoped: number }>();
          for (const [input, segments] of inScope) {
            const all = input.segments;
            const pair = `${input.sourceLanguage}\u0001${input.targetLanguage}`;
            const group = byPair.get(pair) ?? { input, segments: [], files: 0, scoped: 0 };
            byPair.set(pair, group);
            group.files++;
            group.scoped += segments.length;
            for (const segment of segments) {
              if (isEmptyTarget(segment.target) || !plainText(segment.source).trim()) continue;
              const key = segmentEditKey(segment.fileId, segment.paragraphUnitId, segment.id);
              const index = all.indexOf(segment);
              located.set(key, { segment, input });
              group.segments.push({ key, source: segment.source.text, target: segment.target.text, previous: all[index - 1]?.target.text, next: all[index + 1]?.target.text });
            }
          }
          const checksForAi = aiStage.checks.map((c) => ({ id: c.checkId, label: c.label, description: getCheck(c.checkId)?.description ?? c.label }));
          let pairIndex = 0;
          let reviewed = 0;
          for (const { input, segments, files: pairFiles, scoped } of byPair.values()) {
            startFile(input.fileName);
            currentCheck = `Sending ${formatNumber(segments.length)} segments to ${request.ai.via ?? 'the AI model'}`;
            emit();
            const result = await this.deps.ai.review(
              { sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, checks: checksForAi, segments, flagged, method: request.ai.method, signal: abort.signal },
              (done, total) => {
                checkCancelled();
                currentCheck = `AI review · ${formatNumber(done)} of ${formatNumber(total)} segments`;
                stageFraction = (pairIndex + done / Math.max(1, total)) / Math.max(1, byPair.size);
                emit();
              },
            );
            checkCancelled();
            reviewed += result.reviewed;
            for (const note of result.notes) {
              addLog('warn', `AI: ${note}`);
              notes.push(`AI: ${note}`);
            }
            for (const f of result.findings) {
              const at = located.get(f.key);
              if (!at) continue;
              addFinding(
                { checkId: f.checkId, message: f.problem, detail: f.explanation, expected: f.correction ? 'See the suggested correction.' : '', suggestion: f.correction, confidence: f.confidence, aiModel: request.ai.via ?? request.ai.model },
                at.segment,
                at.input,
                aiStage,
              );
            }
            pairIndex++;
            filesProcessed += pairFiles;
            segmentsProcessed += scoped;
            emit();
          }
          await finish(aiStage, began);
          addLog(aiStage.issues > 0 ? 'warn' : 'success', `AI review: ${formatNumber(reviewed)} segment${reviewed === 1 ? '' : 's'} reviewed · ${aiStage.issues > 0 ? `${formatNumber(aiStage.issues)} finding${aiStage.issues === 1 ? '' : 's'}` : 'no issues found'}`);
        } catch (error) {
          if (error instanceof Cancelled) throw error;
          checkCancelled();
          // Not reviewed: reported as not checked, never as passed.
          const message = error instanceof Error ? error.message : String(error);
          const reference = logError('ai', 'AI review not run', { error, context: { runId } });
          aiStage.status = 'skipped';
          aiStage.skippedReason = `AI review failed: ${message}`;
          addLog('error', `AI checks not run: ${message} · reference ${reference}`);
          notes.push(`AI checks not run: ${message}`);
        }
      }

      // Read-only verification
      const verify = plan.find((s) => s.id === 'verify')!;
      began = begin(verify);
      currentCheck = 'Comparing SHA-256 fingerprints';
      const after = new Map((await fingerprint(inputPaths)).map((f) => [f.path, f]));
      const changed = before.filter((b) => b.sha256 && after.get(b.path)?.sha256 !== b.sha256);
      await finish(verify, began);
      if (changed.length === 0) addLog('success', `Read-only check passed: all ${formatNumber(before.length)} input files are unchanged`);
      else addLog('error', `${changed.length} input file${changed.length === 1 ? '' : 's'} changed on disk during the run (saved by another program, for example Trados Studio): ${changed.map((c) => c.path.split(/[\\/]/).pop()).join(', ')}. Fidelis did not write them; run QA again to check the saved version.`);

      // Compile
      const compile = plan.find((s) => s.id === 'compile')!;
      began = begin(compile);
      currentCheck = 'Building summary';
      const elapsed = performance.now() - startTime;
      const run = summarizeRun({
        runId,
        number: runNumber,
        project,
        profile: request.profile,
        configuration,
        aiEnabled: request.ai.enabled,
        issues,
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Math.round(elapsed),
        engineMeta: {
          engine: 'local',
          version: LOCAL_ENGINE_VERSION,
          configuration: { customRules: configuration.customRules },
          inputs: before.map((b) => ({ path: b.path, sha256: b.sha256, sizeBytes: b.sizeBytes })),
          unchangedAfterRun: changed.length === 0,
          segmentsInScope: scopedTotal,
          notes,
        },
      });
      // Checks that could not run (termbase, AI) are not reported as passed.
      const skippedChecks = new Set([...plan.filter((s) => s.status === 'skipped').flatMap((s) => s.checks.map((c) => c.checkId)), ...failedChecks]);
      if (failedChecks.size > 0) notes.push(`${failedChecks.size} check${failedChecks.size === 1 ? '' : 's'} failed and ${failedChecks.size === 1 ? 'is' : 'are'} reported as not run: ${[...failedChecks].join(', ')}`);
      run.checks = run.checks.filter((c) => !skippedChecks.has(c.checkId));
      run.summary.checksRun = run.checks.length;
      run.summary.checksPassed = run.checks.filter((c) => c.passed).length;
      // Each file with the fingerprint it was read with: a different one later means it changed since this run.
      const shaByPath = new Map(before.map((b) => [b.path, b.sha256]));
      for (const file of run.files) {
        file.sha256 = shaByPath.get(file.filePath) ?? undefined;
        if (outOfScope.has(file.fileId)) file.outOfScope = outOfScope.get(file.fileId);
      }
      // Files that could not be read were not checked: they must not appear as "passed".
      if (unreadable.size > 0) {
        run.failedFiles = files.filter((f) => unreadable.has(f.id)).map((f) => ({ fileId: f.id, fileName: f.name, error: unreadable.get(f.id)! }));
        run.files = run.files.filter((f) => !unreadable.has(f.fileId));
        run.summary.filesChecked = run.files.length;
        run.summary.segmentsChecked = run.files.reduce((sum, f) => sum + f.segments, 0);
        run.summary.wordsChecked = run.files.reduce((sum, f) => sum + f.words, 0);
        addLog('error', `${unreadable.size} file${unreadable.size === 1 ? ' was' : 's were'} not checked because ${unreadable.size === 1 ? 'it' : 'they'} could not be read`);
      }
      await finish(compile, began);
      addLog(
        'success',
        `QA run completed in ${formatDuration(performance.now() - startTime)} · ${formatNumber(run.summary.totalIssues)} issues (${formatNumber(run.summary.errors)} errors, ${formatNumber(run.summary.warnings)} warnings, ${formatNumber(run.summary.infos)} info)`,
      );
      logInfo('qa', `QA run #${runNumber} completed`, {
        context: { runId, files: run.summary.filesChecked, segments: run.summary.segmentsChecked, issues: run.summary.totalIssues, checks: run.summary.checksRun, failedChecks: failedChecks.size, unreadableFiles: unreadable.size, durationMs: Math.round(performance.now() - startTime), stageMs },
      });
      if (settled) return;
      settled = true;
      current = undefined;
      emit('completed');
      resolveDone({ status: 'completed', run, issues });
    };

    // Start on the next tick so the caller holds the handle before the first progress event.
    setTimeout(() => {
      void execute().catch((error: unknown) => {
        if (error instanceof Cancelled || settled) return;
        settled = true;
        const message = error instanceof Error ? error.message : String(error);
        const reference = logError('qa', `QA run #${runNumber} failed`, { error, context: { runId, stage: current?.label } });
        addLog('error', `QA run failed: ${message} · reference ${reference}`);
        if (current) current.status = 'pending';
        emit('failed');
        resolveDone({ status: 'failed', error: message });
      });
    }, 0);

    return {
      runId,
      done,
      cancel: () => {
        if (settled) return;
        settled = true;
        cancelled = true;
        abort.abort();
        addLog('warn', 'QA run cancelled by user · no results were saved');
        for (const stage of plan) if (stage.status === 'running') stage.status = 'pending';
        emit('cancelled');
        resolveDone({ status: 'cancelled' });
      },
    };
  }
}
