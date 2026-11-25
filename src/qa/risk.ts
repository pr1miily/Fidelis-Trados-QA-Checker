import type { ProjectResource, QaRun } from '../models';
import { EMPTY_ANALYTICS_FILTER, analyze, breakdown, compareSnapshots, hotspots, isActive, pairOf, type FindingRef } from './analytics';
import { getCheck } from './checkCatalog';
import type { FileScan } from './fileScan';
import { compareRuns, type ProjectHistory } from './history';

/*
 * Predictive QA: where quality problems are likely next, from the QA history (the same runs, findings and comparisons
 * as QA History and Analytics) and the project as it is now (files changed or not scanned, TM and termbase
 * availability, checks switched off). Rule-based and explainable: every level comes from the indicators below, each
 * with its threshold, its evidence and a preventive action. A risk is a prediction, never a finding: only the QA
 * engine reports errors. Read only.
 *
 * Level of a file, language pair, category or the project:
 *   - the highest level of its indicators; two "high" indicators or more make it "critical";
 *   - no indicator and at least MIN_SCANS scans: "low";
 *   - no indicator and fewer scans: "insufficient data" (never "low").
 * The project's level is the highest of its own indicators and of its files, pairs and categories.
 * Changing a threshold changes RULES_VERSION, recorded with every assessment kept.
 */

// 2: a rescan of an unchanged file (same SHA-256) no longer counts as another delivery for unresolved findings.
export const RULES_VERSION = 2;
/** Scans of a file (runs of a pair or category) before "no indicator" may mean low risk. */
export const MIN_SCANS = 2;

export type RiskLevel = 'critical' | 'high' | 'moderate' | 'low' | 'insufficient';
export type RiskScope = 'project' | 'delivery' | 'file' | 'pair' | 'category';
export type IndicatorId = 'unresolved' | 'repeated' | 'recurring' | 'density' | 'terminology' | 'consistency' | 'pattern' | 'increase' | 'changed' | 'notScanned' | 'failed' | 'resources' | 'checksOff' | 'deteriorating';

export const LEVEL_RANK: Record<RiskLevel, number> = { insufficient: 0, low: 1, moderate: 2, high: 3, critical: 4 };
export const LEVEL_LABEL: Record<RiskLevel, string> = { critical: 'Critical risk', high: 'High risk', moderate: 'Moderate risk', low: 'Low risk', insufficient: 'Insufficient data' };

export interface RiskIndicator {
  id: IndicatorId;
  level: 'moderate' | 'high' | 'critical';
  /** What may go wrong. */
  title: string;
  /** Why Fidelis says so: the rule and its threshold. */
  why: string;
  /** The facts, with their numbers. */
  evidence: string[];
  /** The previous findings it rests on (none for the project's state now). */
  findings: FindingRef[];
  /** Recommended preventive action; nothing is changed automatically. */
  action: string;
  /** How much history it rests on. */
  strength: 'strong' | 'moderate' | 'limited';
}

export interface RiskEntity {
  scope: RiskScope;
  id: string;
  level: RiskLevel;
  indicators: RiskIndicator[];
  /** Scans (files) or runs (pairs, categories, project) the assessment rests on. */
  scans: number;
  /** Findings (not ignored) of the latest scans. */
  findings: number;
}

export interface RiskAssessment {
  rulesVersion: number;
  at: string;
  latestRun?: QaRun;
  project: RiskEntity;
  /** The latest delivery (run): its own indicators, and its files to review (high or critical). */
  delivery?: RiskEntity & { reviewFiles: string[] };
  files: RiskEntity[];
  pairs: RiskEntity[];
  categories: RiskEntity[];
}

export interface RiskInput {
  history: ProjectHistory;
  /** The project's files now (by Trados file id), with their state against their last scan, when known. */
  projectFiles?: { id: string; name: string; targetLanguage: string }[];
  fileStates?: Map<string, FileScan>;
  resources?: ProjectResource[];
  /** Checks on in the QA profile now. */
  enabledChecks?: Set<string>;
  /** A check's name for the evidence (its id otherwise). */
  checkName?: (checkId: string) => string;
  now?: string;
}

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const strengthOf = (scans: number): RiskIndicator['strength'] => (scans >= 4 ? 'strong' : scans >= MIN_SCANS ? 'moderate' : 'limited');
// Terminology: termbase (TB) findings. Consistency: TM and repeated-segment findings. Their check ids share the
// "terminology." prefix (kept for stored data): the category tells them apart.
const isTerminology = (checkId: string) => getCheck(checkId)?.categoryId === 'terminology';
const isConsistency = (checkId: string) => getCheck(checkId)?.categoryId === 'consistency';
const pairOfRef = (ref: FindingRef) => pairOf(ref.run.sourceLanguage, ref.issue.targetLanguage);

export function levelOf(indicators: RiskIndicator[], scans: number): RiskLevel {
  if (!indicators.length) return scans >= MIN_SCANS ? 'low' : 'insufficient';
  if (indicators.some((i) => i.level === 'critical') || indicators.filter((i) => i.level === 'high').length >= 2) return 'critical';
  return indicators.some((i) => i.level === 'high') ? 'high' : 'moderate';
}
const highest = (levels: RiskLevel[]) => levels.reduce<RiskLevel>((top, l) => (LEVEL_RANK[l] > LEVEL_RANK[top] ? l : top), 'insufficient');
const sortEntities = (list: RiskEntity[]) => list.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.indicators.length - a.indicators.length || b.findings - a.findings || a.id.localeCompare(b.id));

/** The risk assessment of a project's history and state now. */
export function assessRisk(input: RiskInput): RiskAssessment {
  const { history } = input;
  const at = input.now ?? new Date().toISOString();
  const name = input.checkName ?? ((id: string) => id);
  const a = analyze(history, EMPTY_ANALYTICS_FILTER, 'run', input.projectFiles);
  const latestRun = a.runs[a.runs.length - 1];
  const runs = history.runs.length;

  const scansOfKey = new Map<string, number>();
  // Each finding (file, check, source) with the runs that found it.
  const groupRuns = new Map<string, { last: FindingRef; runs: Set<string> }>();
  for (const run of history.runs)
    for (const f of run.files) {
      const key = history.keyOf(run.id, f.fileId);
      const scan = key ? history.scan(run.id, key) : undefined;
      if (!key || !scan) continue;
      scansOfKey.set(key, (scansOfKey.get(key) ?? 0) + 1);
      for (const issue of scan.issues) {
        const group = isActive(issue) ? history.groupOf(run.id, issue) : undefined;
        if (!group) continue;
        const g = groupRuns.get(group) ?? { last: { issue, run, key }, runs: new Set<string>() };
        g.last = { issue, run, key };
        g.runs.add(run.id);
        groupRuns.set(group, g);
      }
    }
  const repeatedGroups = [...groupRuns.values()].filter((g) => g.runs.size >= 2).map((g) => g.last);
  const unresolvedByKey = new Map<string, typeof a.resolution.unresolved>();
  for (const u of a.resolution.unresolved) unresolvedByKey.set(u.ref.key, [...(unresolvedByKey.get(u.ref.key) ?? []), u]);
  const recurringByKey = new Map<string, FindingRef[]>();
  for (const e of a.events.items) if (e.class === 'recurring') recurringByKey.set(e.ref.key, [...(recurringByKey.get(e.ref.key) ?? []), e.ref]);
  const fileRows = new Map(breakdown(history, a, 'file').map((row) => [row.id, row]));
  const latestFindings = (keep: (ref: FindingRef) => boolean) => a.overview.items.filter((ref) => isActive(ref.issue) && keep(ref)).length;

  // ---------------------------------------------------------------- files
  const keyOfProjectFile = new Map<string, string>();
  for (const f of input.projectFiles ?? []) keyOfProjectFile.set(f.id, history.runs.map((run) => history.keyOf(run.id, f.id)).filter((k): k is string => Boolean(k)).pop() ?? f.id);
  const keys = new Set<string>([...scansOfKey.keys(), ...keyOfProjectFile.values()]);
  const files: RiskEntity[] = [];
  for (const key of keys) {
    const scans = scansOfKey.get(key) ?? 0;
    const strength = strengthOf(scans);
    const indicators: RiskIndicator[] = [];
    const unresolved = unresolvedByKey.get(key) ?? [];
    if (unresolved.length) {
      const errorsLong = unresolved.filter((u) => u.ref.issue.severity === 'error' && u.scans >= 3);
      indicators.push({
        id: 'unresolved',
        level: errorsLong.length ? 'critical' : unresolved.length >= 3 ? 'high' : 'moderate',
        title: 'Findings carried over from delivery to delivery',
        why: 'Findings still found by 2 scans in a row or more: an error found by 3 scans in a row or more is critical; 3 findings or more high; fewer moderate.',
        evidence: [`${s(unresolved.length, 'finding')} still found by ${Math.min(...unresolved.map((u) => u.scans))} to ${Math.max(...unresolved.map((u) => u.scans))} scans in a row`, ...(errorsLong.length ? [`${s(errorsLong.length, 'error')} among them for 3 scans or more`] : [])],
        findings: unresolved.map((u) => u.ref),
        action: 'Review the unresolved findings of this file before the delivery is completed; mark those that are not errors as false positives.',
        strength,
      });
    }
    const repeated = repeatedGroups.filter((ref) => ref.key === key);
    if (repeated.length >= 3)
      indicators.push({
        id: 'repeated',
        level: repeated.length >= 10 ? 'high' : 'moderate',
        title: 'The same problems keep being found in this file',
        why: 'Findings (the same check on the same source text) found by two runs or more: 3 or more is moderate, 10 or more high.',
        evidence: [`${s(repeated.length, 'finding')} found by two runs or more`],
        findings: repeated,
        action: 'Correct the repeated findings where they come from (TM entry, termbase entry, translator brief), so the next delivery does not bring them back.',
        strength,
      });
    const recurring = recurringByKey.get(key) ?? [];
    if (recurring.length)
      indicators.push({
        id: 'recurring',
        level: recurring.length >= 3 ? 'high' : 'moderate',
        title: 'Corrections that did not hold',
        why: 'Findings resolved by one scan and found again by a later one: 3 or more is high, fewer moderate.',
        evidence: [`${s(recurring.length, 'finding')} came back after being resolved`],
        findings: recurring,
        action: 'Check where the corrected text came from: a TM or an earlier file version may bring the error back. Update the TM after correcting.',
        strength,
      });
    const row = fileRows.get(key);
    if (row?.unusual)
      indicators.push({
        id: 'density',
        level: row.severity.error > 0 ? 'high' : 'moderate',
        title: 'Far more findings than the other files',
        why: 'Findings per 1,000 segments at least twice the median of the files with 50 segments or more, and 5 more; high with errors among them.',
        evidence: [`${row.density?.toFixed(1)} findings per 1,000 segments in scope (${row.findings} findings, ${row.segments} segments)`],
        findings: row.items.filter((x) => isActive(x.issue)),
        action: 'Give this file a full linguistic review, not only its QA findings.',
        strength,
      });
    const terminology = repeated.filter((ref) => isTerminology(ref.issue.checkId));
    if (terminology.length >= 2)
      indicators.push({
        id: 'terminology',
        level: terminology.length >= 5 ? 'high' : 'moderate',
        title: 'Terminology problems keep coming back',
        why: 'Terminology (termbase) findings found by two runs or more: 2 or more is moderate, 5 or more high.',
        evidence: [`${s(terminology.length, 'terminology finding')} found by two runs or more`],
        findings: terminology,
        action: 'Recheck the terms of this file against the termbase before delivery; add missing entries to the termbase.',
        strength,
      });
    const consistency = repeated.filter((ref) => isConsistency(ref.issue.checkId));
    if (consistency.length >= 2)
      indicators.push({
        id: 'consistency',
        level: consistency.length >= 5 ? 'high' : 'moderate',
        title: 'Consistency problems keep coming back',
        why: 'Consistency findings (translation memory, repeated segments) found by two runs or more: 2 or more is moderate, 5 or more high.',
        evidence: [`${s(consistency.length, 'consistency finding')} found by two runs or more`],
        findings: consistency,
        action: 'Align the repeated segments of this file with each other and with the TM before delivery; update the TM with the approved translation.',
        strength,
      });
    // A check that found something in this file in each of its last 3 scans: a pattern of the translation.
    const lastScans = history.runs.filter((run) => history.scan(run.id, key)).slice(-3);
    if (lastScans.length === 3) {
      const checks = lastScans.map((run) => new Set(history.scan(run.id, key)!.issues.filter(isActive).map((i) => i.checkId)));
      const always = [...checks[0]].filter((c) => checks.every((set) => set.has(c)) && !isTerminology(c) && !isConsistency(c));
      if (always.length) {
        const last = lastScans[2];
        indicators.push({
          id: 'pattern',
          level: 'moderate',
          title: 'The same kind of problem in every recent scan',
          why: 'The same check found something in this file in each of its last 3 scans.',
          evidence: always.map((c) => `${name(c)} in runs ${lastScans.map((x) => `#${x.number}`).join(', ')}`),
          findings: history.scan(last.id, key)!.issues.filter((i) => isActive(i) && always.includes(i.checkId)).map((issue) => ({ issue, run: last, key })),
          action: 'Brief the translator on this kind of problem (tags, numbers, punctuation…) and check the file for it before the next delivery.',
          strength,
        });
      }
    }
    // The file now, against its last scan.
    const projectFileId = [...keyOfProjectFile.entries()].find(([, k]) => k === key)?.[0];
    const state = projectFileId ? input.fileStates?.get(projectFileId) : undefined;
    if (state?.status === 'changed')
      indicators.push({
        id: 'changed',
        level: unresolved.length || repeated.length ? 'high' : 'moderate',
        title: 'Changed since its last QA scan',
        why: 'Its SHA-256 now differs from its last scan: the changes have not been checked. High when the file has unresolved or repeated findings.',
        evidence: [`Last scanned by Run #${state.runNumber}`],
        findings: [],
        action: 'Run QA on this file before the delivery is completed.',
        strength,
      });
    if (state?.status === 'notScanned') indicators.push({ id: 'notScanned', level: 'moderate', title: 'Never checked', why: 'No QA run has read this file: nothing is known about it.', evidence: ['No scan'], findings: [], action: 'Run QA on this file.', strength: 'limited' });
    const failed = a.coverage.failed.filter((f) => f.key === key);
    if (failed.length)
      indicators.push({
        id: 'failed',
        level: 'high',
        title: 'Its last QA scan failed',
        why: 'The latest attempt could not read the file: its earlier findings can be neither confirmed nor resolved.',
        evidence: failed.map((f) => `Run #${f.run.number} could not read it`),
        findings: [],
        action: 'Make the file readable (close it in other programs, check its path) and run QA on it again.',
        strength,
      });
    files.push({ scope: 'file', id: key, level: levelOf(indicators, scans), indicators, scans, findings: latestFindings((x) => x.key === key) });
  }

  // ---------------------------------------------------------------- language pairs
  const pairs: RiskEntity[] = [];
  const pairRows = breakdown(history, a, 'pair');
  const projectRate = a.overview.density ?? 0;
  for (const h of hotspots(history, a, 'pair')) {
    const strength = strengthOf(h.scans);
    const indicators: RiskIndicator[] = [];
    const row = pairRows.find((x) => x.id === h.id);
    if (h.unresolved >= 3)
      indicators.push({ id: 'unresolved', level: h.unresolved >= 10 ? 'high' : 'moderate', title: 'Unresolved findings in this language pair', why: 'Findings still found by 2 scans in a row or more: 3 or more is moderate, 10 or more high.', evidence: [`${s(h.unresolved, 'finding')} unresolved`], findings: a.resolution.unresolved.filter((u) => pairOfRef(u.ref) === h.id).map((u) => u.ref), action: 'Review the unresolved findings of this language pair with its translator.', strength });
    const terminology = repeatedGroups.filter((ref) => isTerminology(ref.issue.checkId) && pairOfRef(ref) === h.id);
    if (terminology.length >= 3)
      indicators.push({ id: 'terminology', level: terminology.length >= 10 ? 'high' : 'moderate', title: 'Recurring terminology problems', why: 'Terminology (termbase) findings found by two runs or more in this pair: 3 or more is moderate, 10 or more high.', evidence: [`${s(terminology.length, 'terminology finding')} repeated`], findings: terminology, action: 'Recheck the terminology of this language pair against its termbase entries.', strength });
    const consistency = repeatedGroups.filter((ref) => isConsistency(ref.issue.checkId) && pairOfRef(ref) === h.id);
    if (consistency.length >= 3)
      indicators.push({ id: 'consistency', level: consistency.length >= 10 ? 'high' : 'moderate', title: 'Recurring consistency problems', why: 'Consistency findings (translation memory, repeated segments) found by two runs or more in this pair: 3 or more is moderate, 10 or more high.', evidence: [`${s(consistency.length, 'consistency finding')} repeated`], findings: consistency, action: 'Align the repeated segments of this language pair between files and with its TM.', strength });
    if (row && pairRows.length >= 2 && (row.segments ?? 0) >= 200 && projectRate > 0 && (row.density ?? 0) >= projectRate * 1.5)
      indicators.push({ id: 'density', level: 'moderate', title: 'More findings than the other language pairs', why: 'Findings per 1,000 segments at least 1.5 times the project rate, with 200 segments or more.', evidence: [`${row.density?.toFixed(1)} per 1,000 segments against ${projectRate.toFixed(1)} for the project`], findings: row.items.filter((x) => isActive(x.issue)), action: 'Plan additional review for this language pair.', strength });
    const trend = trendOf(history, { ...EMPTY_ANALYTICS_FILTER, languagePairs: [h.id] });
    if (trend) indicators.push(trend);
    pairs.push({ scope: 'pair', id: h.id, level: levelOf(indicators, h.scans), indicators, scans: h.scans, findings: h.findings });
  }

  // ---------------------------------------------------------------- categories
  const categories: RiskEntity[] = [];
  const offByCategory = new Map<string, string[]>();
  if (input.enabledChecks && latestRun) for (const c of latestRun.checks) if (!input.enabledChecks.has(c.checkId)) offByCategory.set(c.categoryId, [...(offByCategory.get(c.categoryId) ?? []), c.checkId]);
  for (const h of hotspots(history, a, 'category')) {
    const strength = strengthOf(h.scans);
    const indicators: RiskIndicator[] = [];
    if (h.labels.includes('frequent') || h.labels.includes('repeated'))
      indicators.push({ id: 'repeated', level: 'moderate', title: 'Found again and again', why: 'Findings in at least 3 of every 4 runs, or 3 findings or more found by two runs or more (with 3 runs or more).', evidence: [`Findings in ${h.scansWithFindings} of ${h.scans} runs`, `${s(h.repeated, 'finding')} found by two runs or more`], findings: h.items, action: 'Address the cause of this category: style guide, termbase, TM or translator brief.', strength });
    if (h.labels.includes('unresolved')) indicators.push({ id: 'unresolved', level: 'high', title: 'Persistent unresolved findings', why: '3 findings or more still found by two scans in a row or more.', evidence: [`${s(h.unresolved, 'finding')} unresolved`], findings: a.resolution.unresolved.filter((u) => u.ref.issue.categoryId === h.id).map((u) => u.ref), action: 'Review the unresolved findings of this category.', strength });
    if (h.labels.includes('deteriorating') && h.change)
      indicators.push({ id: 'deteriorating', level: 'high', title: 'Occurring more often', why: 'The rate is 25% higher or more in the last period than in the first, the two periods comparable.', evidence: [`${h.change.before.toFixed(1)} → ${h.change.after.toFixed(1)} findings per 1,000 segments`], findings: h.items, action: 'Find what changed (new translator, new content, TM update) and brief the team.', strength });
    const off = offByCategory.get(h.id);
    if (off?.length && h.findings + h.repeated > 0) indicators.push({ id: 'checksOff', level: 'moderate', title: 'Checks switched off that found problems before', why: 'Checks of this category are off in the QA profile now, but found findings in earlier runs.', evidence: off.map((c) => `${name(c)} is off`), findings: h.items, action: 'Switch the checks on again in QA Configuration, or confirm they are not needed for this project.', strength });
    categories.push({ scope: 'category', id: h.id, level: levelOf(indicators, h.scans), indicators, scans: h.scans, findings: h.findings });
  }

  // ---------------------------------------------------------------- the project
  const project: RiskIndicator[] = [];
  const trend = trendOf(history, EMPTY_ANALYTICS_FILTER);
  if (trend) project.push(trend);
  const unresolved = a.resolution.unresolved.length;
  if (unresolved >= 3) project.push({ id: 'unresolved', level: unresolved >= 10 ? 'high' : 'moderate', title: 'Unresolved findings carried across deliveries', why: 'Findings still found by 2 scans in a row or more: 3 or more is moderate, 10 or more high.', evidence: [`${s(unresolved, 'finding')} unresolved`], findings: a.resolution.unresolved.map((u) => u.ref), action: 'Review the unresolved findings before the next delivery is completed.', strength: strengthOf(runs) });
  for (const kind of ['translationMemory', 'termbase'] as const) {
    const list = (input.resources ?? []).filter((x) => x.kind === kind);
    const name = kind === 'termbase' ? 'termbase' : 'TM';
    const missing = list.filter((x) => x.enabled && x.availability === 'missing');
    if (missing.length) project.push({ id: 'resources', level: 'high', title: `A ${name} of the project is missing`, why: `An enabled ${name} cannot be found where the project says it is: QA cannot check against it.`, evidence: missing.map((x) => `${x.name}: missing`), findings: [], action: `Restore or relink the ${name} in the project settings before the delivery.`, strength: 'strong' });
    else if (input.resources && !list.some((x) => x.enabled)) project.push({ id: 'resources', level: 'moderate', title: `No ${name} in the project`, why: `Without an enabled ${name}, the ${kind === 'termbase' ? 'termbase' : 'TM consistency'} checks have nothing to check against.`, evidence: [`No enabled ${name}`], findings: [], action: `Add the client's ${name} to the project, if there is one.`, strength: 'strong' });
  }
  const changed = files.filter((f) => f.indicators.some((i) => i.id === 'changed')).length;
  const notScanned = files.filter((f) => f.indicators.some((i) => i.id === 'notScanned')).length;
  if (changed || notScanned) project.push({ id: 'changed', level: 'moderate', title: 'Files not checked as they are now', why: 'Files changed since their last scan or never scanned: their QA results are out of date or missing.', evidence: [...(changed ? [`${s(changed, 'file')} changed since their last scan`] : []), ...(notScanned ? [`${s(notScanned, 'file')} never scanned`] : [])], findings: [], action: 'Run QA on the changed and new files (QA History → Re-QA) before the delivery.', strength: 'strong' });
  if (a.coverage.failed.length) project.push({ id: 'failed', level: 'high', title: 'Files the last QA could not read', why: 'Their findings can be neither confirmed nor resolved.', evidence: a.coverage.failed.map((f) => `${f.fileName} (Run #${f.run.number})`), findings: [], action: 'Make the files readable and run QA on them again.', strength: 'strong' });
  const own = levelOf(project, runs);
  const level = highest([own, ...[...files, ...pairs, ...categories].map((x) => x.level)]);
  // Never low on too little history.
  const projectLevel: RiskLevel = (level === 'low' || level === 'insufficient') && runs < MIN_SCANS ? 'insufficient' : level === 'insufficient' ? own : level;

  // ---------------------------------------------------------------- the latest delivery
  let delivery: RiskAssessment['delivery'];
  if (latestRun) {
    const keysOfRun = new Set(latestRun.files.map((f) => history.keyOf(latestRun.id, f.fileId)).filter((k): k is string => Boolean(k)));
    const inRun = files.filter((f) => keysOfRun.has(f.id));
    const indicators: RiskIndicator[] = trend ? [trend] : [];
    const c = compareRuns(history, latestRun.id);
    const arrived = c ? c.findings.filter((f) => (f.class === 'new' || f.class === 'recurring') && f.current && isActive(f.current)) : [];
    if (arrived.length >= 10 && runs >= 2)
      indicators.push({ id: 'increase', level: 'moderate', title: 'Many new or returning findings in this delivery', why: '10 findings or more new or back since the previous scan of their files.', evidence: [`${s(arrived.length, 'finding')} new or back`], findings: arrived.map((f) => ({ issue: f.current!, run: latestRun, key: history.keyOf(latestRun.id, f.current!.fileId)! })), action: 'Review the new findings before completing the delivery.', strength: strengthOf(runs) });
    delivery = {
      scope: 'delivery',
      id: latestRun.id,
      level: highest([levelOf(indicators, runs), ...inRun.map((f) => f.level)]),
      indicators,
      scans: runs,
      findings: inRun.reduce((sum, f) => sum + f.findings, 0),
      reviewFiles: inRun.filter((f) => LEVEL_RANK[f.level] >= LEVEL_RANK.high).map((f) => f.id),
    };
  }

  return {
    rulesVersion: RULES_VERSION,
    at,
    latestRun,
    project: { scope: 'project', id: latestRun?.projectId ?? '', level: projectLevel, indicators: project, scans: runs, findings: a.overview.counts.findings },
    delivery,
    files: sortEntities(files),
    pairs: sortEntities(pairs),
    categories: sortEntities(categories),
  };
}

/** A sudden increase: the rate of the last run against the run before it, when the two compare. */
function trendOf(history: ProjectHistory, filter: typeof EMPTY_ANALYTICS_FILTER): RiskIndicator | undefined {
  const a = analyze(history, filter, 'run');
  const last = a.trend[a.trend.length - 1];
  const before = a.trend[a.trend.length - 2];
  if (!last || !before || before.snapshot.density === undefined || last.snapshot.density === undefined) return undefined;
  if (!compareSnapshots(before.snapshot, last.snapshot).comparable) return undefined;
  const rise = last.snapshot.density - before.snapshot.density;
  const change = before.snapshot.density === 0 ? (rise > 0 ? Infinity : 0) : rise / before.snapshot.density;
  if (change < 0.25 || rise < 1) return undefined;
  return {
    id: 'increase',
    level: change >= 0.5 ? 'high' : 'moderate',
    title: 'Sudden increase in findings',
    why: 'Findings per 1,000 segments of the last run against the run before it, the two comparable: 25% more or more is moderate, 50% high.',
    evidence: [`${before.snapshot.density.toFixed(1)} → ${last.snapshot.density.toFixed(1)} findings per 1,000 segments (${before.label} → ${last.label})`],
    findings: last.snapshot.items.filter((x) => isActive(x.issue)),
    action: 'Look at what is new in the last delivery (content, translator, TM) and review its findings first.',
    strength: strengthOf(a.trend.length),
  };
}

// ------------------------------------------------------------------ risk history and feedback

export interface RiskRecord {
  id: string;
  projectId: string;
  at: string;
  rulesVersion: number;
  /** The QA profile the assessment was made with. */
  profile: string;
  latestRunId?: string;
  latestRunNumber?: number;
  level: RiskLevel;
  /** The levels and indicators of the time: the evidence available then. */
  entities: { scope: RiskScope; id: string; level: RiskLevel; indicators: IndicatorId[]; findings: number }[];
  /** Per entity ("file:<key>"): the user's verdict. */
  feedback: Record<string, { verdict: 'useful' | 'falseAlarm'; note?: string; at: string }>;
  /** Per entity and indicator ("file:<key>:unresolved"): when the preventive action was taken. */
  actions: Record<string, string>;
}

export const entityKey = (e: Pick<RiskEntity, 'scope' | 'id'>) => `${e.scope}:${e.id}`;

export function recordOf(assessment: RiskAssessment, projectId: string, profile: string, id: string): RiskRecord {
  return {
    id,
    projectId,
    at: assessment.at,
    rulesVersion: assessment.rulesVersion,
    profile,
    latestRunId: assessment.latestRun?.id,
    latestRunNumber: assessment.latestRun?.number,
    level: assessment.project.level,
    entities: [...assessment.files, ...assessment.pairs, ...assessment.categories].map((e) => ({ scope: e.scope, id: e.id, level: e.level, indicators: e.indicators.map((i) => i.id), findings: e.findings })),
    feedback: {},
    actions: {},
  };
}

/** The same runs, rules, profile and levels need no new record. */
export function sameRecord(a: RiskRecord | undefined, b: RiskRecord): boolean {
  if (!a) return false;
  const sig = (r: RiskRecord) => JSON.stringify([r.latestRunId, r.rulesVersion, r.profile, r.level, r.entities.map((e) => [e.scope, e.id, e.level, e.indicators.join()])]);
  return sig(a) === sig(b);
}

export type Outcome = 'confirmed' | 'falseAlarm' | 'missed' | 'correctLow' | 'pending' | 'notRated';

/**
 * Each file of a record against the next scan of that file after the record's latest run: rated at risk (moderate or
 * more) and findings there (confirmed) or none (false alarm); rated low and new or returning findings there (missed)
 * or none (correct). Not scanned again: pending. Insufficient data: not rated.
 */
export function outcomesOf(record: RiskRecord, history: ProjectHistory): { file: string; level: RiskLevel; outcome: Outcome; run?: QaRun; findings?: number }[] {
  const at = history.runs.findIndex((run) => run.id === record.latestRunId);
  const later = at >= 0 ? history.runs.slice(at + 1) : [];
  return record.entities
    .filter((e) => e.scope === 'file')
    .map((e) => {
      if (e.level === 'insufficient') return { file: e.id, level: e.level, outcome: 'notRated' as Outcome };
      const run = later.find((r) => history.scan(r.id, e.id));
      if (!run) return { file: e.id, level: e.level, outcome: 'pending' as Outcome };
      const active = history.scan(run.id, e.id)!.issues.filter(isActive).length;
      if (LEVEL_RANK[e.level] >= LEVEL_RANK.moderate) return { file: e.id, level: e.level, outcome: (active > 0 ? 'confirmed' : 'falseAlarm') as Outcome, run, findings: active };
      const c = compareRuns(history, run.id);
      const arrived = c ? c.findings.filter((f) => (f.class === 'new' || f.class === 'recurring') && f.current && isActive(f.current) && history.keyOf(run.id, f.current.fileId) === e.id).length : 0;
      return { file: e.id, level: e.level, outcome: (arrived > 0 ? 'missed' : 'correctLow') as Outcome, run, findings: arrived };
    });
}
