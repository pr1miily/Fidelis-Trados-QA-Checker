import type { QaCategoryId, QaIssue, QaRun, Severity } from '../models';
import { compareRuns, findingTimeline, type ComparedFinding, type ProjectHistory, type RunComparison, type ScanOfFile } from './history';

/*
 * Translation quality analytics of a project, computed from its QA history only (the runs kept and the findings stored
 * with them): nothing is estimated, sampled or stored apart. Read only.
 *
 * What it measures: what the QA checks of the profile found, not linguistic quality. A segment without findings can
 * still be wrong, and a finding can be acceptable in context; figures compare like with like only (same checks,
 * language pairs and files, enough segments).
 *
 * Counting rules, shown with the figures:
 * - A file scanned several times in a period counts once, with its latest scan there (no double counting of rescans).
 * - "Findings" are the findings not ignored (open or reviewed). Ignored findings, those ignored by an Ignore Rule and
 *   those marked as false positives are counted apart, never as resolved. Findings fixed in Fidelis after the run (and
 *   re-checked) are no longer findings of that run.
 * - Rates per 1,000 segments use the segments in QA scope of the files scanned (segments the profile leaves out of the
 *   scope — locked, by status, matches — are not in the denominator).
 * - New, recurring and resolved come from comparing each run with the previous successful scan of each of its files;
 *   failed or skipped scans, checks that did not run in both scans and segments outside the scope are never resolved.
 */

export type Period = 'run' | 'day' | 'week' | 'month';
export type FindingState = 'open' | 'reviewed' | 'ignored' | 'ignoredByRule' | 'falsePositive';
export type Direction = 'improving' | 'declining' | 'stable' | 'notComparable';
export type Dimension = 'run' | 'pair' | 'file' | 'sheet' | 'category' | 'check' | 'severity' | 'state';
export type HotspotArea = 'file' | 'category' | 'rule' | 'pair';
export type HotspotLabel = 'frequent' | 'repeated' | 'errors' | 'deteriorating' | 'unresolved';

export const SEVERITY_ORDER: Severity[] = ['error', 'warning', 'info'];
export const STATE_LABEL: Record<FindingState, string> = { open: 'Open', reviewed: 'Reviewed', ignored: 'Ignored', ignoredByRule: 'Ignored by rule', falsePositive: 'False positive' };

/** Below this many segments in scope, a period is too small to call a trend. */
export const MIN_SEGMENTS = 200;
/** A change of findings per 1,000 segments smaller than this (relative) is stable. */
export const TREND_CHANGE = 0.1;
/** Two periods compare when at least this share of their files is the same. */
export const MIN_FILE_OVERLAP = 0.8;
/** An area needs this many scans in the range before it is called a hotspot (or not). */
export const MIN_SCANS_FOR_HOTSPOT = 3;
/** Files need this many segments in scope for their density to be compared with the others. */
export const MIN_FILE_SEGMENTS = 50;

export interface AnalyticsFilter {
  /** Local dates, inclusive (YYYY-MM-DD). */
  from?: string;
  to?: string;
  /** Deliveries (QA runs) chosen; none: every run of the range. */
  runIds: string[];
  /** Language pairs (pairOf), any case. */
  languagePairs: string[];
  targetLanguages: string[];
  /** File keys of the history (a file under one key across its runs). */
  fileKeys: string[];
  categories: QaCategoryId[];
  checkIds: string[];
  severities: Severity[];
}

export const EMPTY_ANALYTICS_FILTER: AnalyticsFilter = { runIds: [], languagePairs: [], targetLanguages: [], fileKeys: [], categories: [], checkIds: [], severities: [] };

/** "en-US → fr-FR". */
export const pairOf = (source: string, target: string) => `${source} → ${target}`;

/** A finding with the run that found it and its file key. */
export interface FindingRef {
  issue: QaIssue;
  run: QaRun;
  key: string;
}

interface FileScanRef {
  run: QaRun;
  key: string;
  scan: ScanOfFile;
}

export interface Counts {
  /** Findings not ignored. */
  findings: number;
  severity: Record<Severity, number>;
  category: Partial<Record<QaCategoryId, number>>;
  state: Record<FindingState, number>;
  /** All ignored ones: by the user, by an Ignore Rule, as false positives. */
  ignored: number;
  /** Not ignored and found by the AI review (suggestions to verify). */
  ai: number;
  /** Not ignored, with a suggested correction. */
  withSuggestion: number;
}

export interface Snapshot {
  runs: QaRun[];
  /** Files scanned: the latest scan of each in the period. */
  files: number;
  /** Every file scan in the period, rescans included. */
  fileScans: number;
  /** File scans a run of the period could not read. */
  failedScans: number;
  segments: number;
  /** Segments of those files left out of the QA scope. */
  outOfScope: number;
  /** Segments in scope with at least one finding (not ignored); the others have none. */
  affectedSegments: number;
  counts: Counts;
  /** Findings per 1,000 segments in scope (undefined without segments). */
  density?: number;
  languages: string[];
  pairs: string[];
  fileKeys: string[];
  checks: string[];
  items: FindingRef[];
}

export type EventClass = ComparedFinding['class'] | 'goneWhileIgnored';

export interface Events {
  new: number;
  recurring: number;
  changed: number;
  persisting: number;
  /** Findings not ignored in the previous scan that the next scan of the file no longer found. */
  resolved: number;
  /** No longer found, but they had been ignored: not counted as resolved. */
  goneWhileIgnored: number;
  notCompared: number;
  items: { class: EventClass; ref: FindingRef }[];
}

export interface Comparability {
  comparable: boolean;
  reasons: string[];
}

export type Trend = Comparability & { direction: Direction; change?: number };

export interface TrendBucket {
  key: string;
  label: string;
  snapshot: Snapshot;
  events: Events;
  /** Against the period before. */
  vsPrevious?: Trend;
  /** Categories whose number of findings changed since the period before, largest change first. */
  categoryShift: { category: QaCategoryId; before: number; after: number }[];
}

export interface BreakdownRow {
  id: string;
  findings: number;
  severity: Record<Severity, number>;
  ignored: number;
  falsePositives: number;
  segments?: number;
  density?: number;
  files?: number;
  /** Share of all findings in the range (not ignored). */
  share: number;
  /** Findings per 1,000 segments at least twice the median of the files large enough to compare. */
  unusual?: boolean;
  items: FindingRef[];
}

export interface UnresolvedFinding {
  ref: FindingRef;
  firstFound: QaRun;
  /** Consecutive scans that found it, up to the end of the range. */
  scans: number;
  ageDays: number;
}

export interface Resolution {
  /** Days from the scan that first found a finding to the scan that no longer found it, for findings resolved in the range. */
  episodes: { checkId: string; days: number; ref: FindingRef; resolvedIn: QaRun }[];
  averageDays?: number;
  medianDays?: number;
  /** Per rescan: findings (not ignored) of a previous scan that the next scan no longer found, of all such findings compared. */
  rate: { resolved: number; base: number };
  /** Of the findings resolved in the range and checked again later, those found again. */
  recurrence: { reappeared: number; base: number };
  goneWhileIgnored: number;
  unresolved: UnresolvedFinding[];
  rules: { checkId: string; recurrences: number; groups: number; open: number }[];
  /** Findings of runs in the range that an edit or Fix with AI in Fidelis resolved (re-checked). */
  fixedInFidelis: number;
}

export interface Hotspot {
  area: HotspotArea;
  id: string;
  /** Runs of the range that checked the area. */
  scans: number;
  scansWithFindings: number;
  findings: number;
  errors: number;
  /** Findings (file, check, source) found by two runs of the range or more. */
  repeated: number;
  /** Findings still found at the end of the range by two scans in a row or more. */
  unresolved: number;
  change?: { before: number; after: number; comparable: boolean };
  labels: HotspotLabel[];
  insufficient: boolean;
  items: FindingRef[];
}

export interface Coverage {
  projectFiles?: number;
  scanned: number;
  /** Files whose latest attempt in the range failed. */
  failed: { key: string; fileName: string; run: QaRun }[];
  /** Project files no run of the range scanned or tried to. */
  notScanned: { id: string; name: string }[];
  /** Runs of the range on selected files only. */
  partialRuns: number;
}

export interface Analytics {
  filter: AnalyticsFilter;
  period: Period;
  runs: QaRun[];
  overview: Snapshot;
  events: Events;
  /** Findings of the latest scans that the previous scan of their file found too (persisting or changed). */
  persisting: FindingRef[];
  coverage: Coverage;
  trend: TrendBucket[];
  /** First period against the last. */
  overall?: Trend;
  resolution: Resolution;
}

// ------------------------------------------------------------------ helpers

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The local date of a timestamp (YYYY-MM-DD). */
export const localDay = (iso: string) => dayOf(new Date(iso));

/** The period a run belongs to: its key (sortable) and label. */
export function periodOf(run: QaRun, period: Period): { key: string; label: string } {
  const day = localDay(run.completedAt);
  if (period === 'run') return { key: `${run.completedAt}|${run.id}`, label: `Run #${run.number}` };
  if (period === 'day') return { key: day, label: day };
  if (period === 'month') return { key: day.slice(0, 7), label: day.slice(0, 7) };
  // Weeks start on Monday.
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return { key: dayOf(d), label: `Week of ${dayOf(d)}` };
}

export function findingState(issue: QaIssue): FindingState {
  if (issue.falsePositiveId) return 'falsePositive';
  if (issue.ignoredByRuleId) return 'ignoredByRule';
  if (issue.status === 'ignored') return 'ignored';
  return issue.status === 'reviewed' ? 'reviewed' : 'open';
}
export const isActive = (issue: QaIssue) => issue.status !== 'ignored';
const segmentsOf = (scan: ScanOfFile) => Math.max(0, scan.file.segments - scan.outOfScope.size);
export const per1000 = (findings: number, segments: number) => (segments > 0 ? (findings / segments) * 1000 : undefined);
const daysBetween = (from: QaRun, to: QaRun) => (Date.parse(to.completedAt) - Date.parse(from.completedAt)) / 86_400_000;
const median = (values: number[]) => {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const zeroCounts = (): Counts => ({ findings: 0, severity: { error: 0, warning: 0, info: 0 }, category: {}, state: { open: 0, reviewed: 0, ignored: 0, ignoredByRule: 0, falsePositive: 0 }, ignored: 0, ai: 0, withSuggestion: 0 });

export function countFindings(items: FindingRef[]): Counts {
  const c = zeroCounts();
  for (const { issue } of items) {
    c.state[findingState(issue)]++;
    if (!isActive(issue)) {
      c.ignored++;
      continue;
    }
    c.findings++;
    c.severity[issue.severity]++;
    c.category[issue.categoryId] = (c.category[issue.categoryId] ?? 0) + 1;
    if (issue.origin === 'ai') c.ai++;
    if (issue.suggestion !== undefined) c.withSuggestion++;
  }
  return c;
}

/** The runs of the range (and the deliveries chosen), oldest first. */
export function runsInRange(history: ProjectHistory, filter: Pick<AnalyticsFilter, 'from' | 'to'> & Partial<Pick<AnalyticsFilter, 'runIds'>>): QaRun[] {
  return history.runs.filter((r) => {
    const day = localDay(r.completedAt);
    return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to) && (!filter.runIds?.length || filter.runIds.includes(r.id));
  });
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
function fileMatches(filter: AnalyticsFilter, key: string, run: QaRun, language: string): boolean {
  return (
    (!filter.fileKeys.length || filter.fileKeys.includes(key)) &&
    (!filter.targetLanguages.length || filter.targetLanguages.some((l) => same(l, language))) &&
    (!filter.languagePairs.length || filter.languagePairs.some((p) => same(p, pairOf(run.sourceLanguage, language))))
  );
}
function issueMatches(filter: AnalyticsFilter, issue: QaIssue): boolean {
  return (!filter.categories.length || filter.categories.includes(issue.categoryId)) && (!filter.checkIds.length || filter.checkIds.includes(issue.checkId)) && (!filter.severities.length || filter.severities.includes(issue.severity));
}
function checksOf(filter: AnalyticsFilter, run: QaRun): string[] {
  return run.checks.filter((c) => (!filter.categories.length || filter.categories.includes(c.categoryId)) && (!filter.checkIds.length || filter.checkIds.includes(c.checkId))).map((c) => c.checkId);
}

/** The scans of the given runs that the filter keeps, oldest first. */
function scansOf(history: ProjectHistory, runs: QaRun[], filter: AnalyticsFilter): FileScanRef[] {
  const list: FileScanRef[] = [];
  for (const run of runs)
    for (const file of run.files) {
      const key = history.keyOf(run.id, file.fileId);
      const scan = key ? history.scan(run.id, key) : undefined;
      if (key && scan && fileMatches(filter, key, run, file.targetLanguage)) list.push({ run, key, scan });
    }
  return list;
}
const latestScans = (scans: FileScanRef[]) => {
  const latest = new Map<string, FileScanRef>();
  for (const s of scans) latest.set(s.key, s);
  return latest;
};

// A file a run could not read has no language there: the language of its scans decides.
function failedMatches(history: ProjectHistory, filter: AnalyticsFilter, run: QaRun, fileId: string): string | undefined {
  const key = history.keyOf(run.id, fileId);
  if (!key || (filter.fileKeys.length && !filter.fileKeys.includes(key))) return undefined;
  if (!filter.targetLanguages.length && !filter.languagePairs.length) return key;
  const other = history.runs.map((r) => history.scan(r.id, key)).find(Boolean);
  return other && fileMatches(filter, key, run, other.file.targetLanguage) ? key : undefined;
}

function snapshotOf(history: ProjectHistory, runs: QaRun[], filter: AnalyticsFilter): Snapshot {
  const all = scansOf(history, runs, filter);
  const latest = latestScans(all);
  const scans = [...latest.values()];
  const items = scans.flatMap(({ run, key, scan }) => scan.issues.filter((i) => issueMatches(filter, i)).map((issue) => ({ issue, run, key })));
  const segments = scans.reduce((sum, s) => sum + segmentsOf(s.scan), 0);
  const counts = countFindings(items);
  const affected = new Set(items.filter((r) => isActive(r.issue)).map((r) => `${r.key}\u0001${r.issue.paragraphUnitId}\u0001${r.issue.segmentId}`));
  return {
    runs,
    files: scans.length,
    fileScans: all.length,
    failedScans: runs.reduce((sum, run) => sum + (run.failedFiles ?? []).filter((f) => failedMatches(history, filter, run, f.fileId)).length, 0),
    segments,
    outOfScope: scans.reduce((sum, s) => sum + s.scan.outOfScope.size, 0),
    affectedSegments: Math.min(segments, affected.size),
    counts,
    density: per1000(counts.findings, segments),
    languages: [...new Set(scans.map((s) => s.scan.file.targetLanguage.toLowerCase()))].sort(),
    pairs: [...new Set(scans.map((s) => pairOf(s.run.sourceLanguage, s.scan.file.targetLanguage)))].sort(),
    fileKeys: [...latest.keys()].sort(),
    checks: [...new Set(runs.flatMap((r) => checksOf(filter, r)))].sort(),
    items,
  };
}

// ------------------------------------------------------------------ comparisons

// Derived once per history (a new run or a removed one builds a new history): the comparison of each run.
const comparisons = new WeakMap<ProjectHistory, Map<string, RunComparison | null>>();
function comparisonOf(history: ProjectHistory, run: QaRun): RunComparison | null {
  let cache = comparisons.get(history);
  if (!cache) comparisons.set(history, (cache = new Map()));
  if (!cache.has(run.id)) cache.set(run.id, compareRuns(history, run.id));
  return cache.get(run.id)!;
}

function eventsOf(history: ProjectHistory, runs: QaRun[], filter: AnalyticsFilter): Events {
  const e: Events = { new: 0, recurring: 0, changed: 0, persisting: 0, resolved: 0, goneWhileIgnored: 0, notCompared: 0, items: [] };
  for (const run of runs) {
    const c = comparisonOf(history, run);
    if (!c) continue;
    for (const f of c.findings) {
      const issue = (f.current ?? f.previous)!;
      const from = f.current ? run : f.previousRun!;
      const key = history.keyOf(from.id, issue.fileId);
      if (!key || !fileMatches(filter, key, from, issue.targetLanguage) || !issueMatches(filter, issue)) continue;
      const ref = { issue, run: from, key };
      // An ignored finding that is gone was not resolved by a correction anyone checked.
      if (f.class === 'resolved' && !isActive(f.previous!)) {
        e.goneWhileIgnored++;
        e.items.push({ class: 'goneWhileIgnored', ref });
        continue;
      }
      // New, recurring, persisting, changed: findings now, so only those not ignored now (ignored ones are counted apart).
      if (f.current && !isActive(f.current)) continue;
      e[f.class]++;
      e.items.push({ class: f.class, ref });
    }
    e.notCompared += c.notCompared;
  }
  return e;
}

/** Whether two periods can be compared: enough segments, the same language pairs, mostly the same files and the same checks. */
export function compareSnapshots(a: Snapshot, b: Snapshot): Comparability {
  const reasons: string[] = [];
  if (a.segments < MIN_SEGMENTS || b.segments < MIN_SEGMENTS) reasons.push(`Fewer than ${MIN_SEGMENTS} segments in scope`);
  if (a.pairs.join().toLowerCase() !== b.pairs.join().toLowerCase()) reasons.push('Different language pairs');
  const common = a.fileKeys.filter((k) => b.fileKeys.includes(k)).length;
  const union = new Set([...a.fileKeys, ...b.fileKeys]).size;
  if (union > 0 && common / union < MIN_FILE_OVERLAP) reasons.push(`Different files (${common} of ${union} in both)`);
  const onlyA = a.checks.filter((c) => !b.checks.includes(c)).length;
  const onlyB = b.checks.filter((c) => !a.checks.includes(c)).length;
  if (onlyA + onlyB > 0) reasons.push(`Different checks (${onlyA} only before, ${onlyB} only after)`);
  return { comparable: reasons.length === 0, reasons };
}

/** Improving, declining or stable by findings per 1,000 segments, when the two periods compare. */
export function directionOf(a: Snapshot, b: Snapshot): Trend {
  const c = compareSnapshots(a, b);
  if (!c.comparable || a.density === undefined || b.density === undefined) return { ...c, direction: 'notComparable' };
  const change = a.density === 0 ? (b.density === 0 ? 0 : Infinity) : (b.density - a.density) / a.density;
  // Under half a finding per 1,000 segments either way is noise.
  const direction: Direction = Math.abs(b.density - a.density) < 0.5 || Math.abs(change) < TREND_CHANGE ? 'stable' : change < 0 ? 'improving' : 'declining';
  return { ...c, direction, change };
}

// ------------------------------------------------------------------ breakdown

/** The findings of the range by one dimension. Run: each run's own scans; the others: the latest scan of each file. */
export function breakdown(history: ProjectHistory, analytics: Analytics, dimension: Dimension): BreakdownRow[] {
  const total = Math.max(1, analytics.overview.counts.findings);
  const row = (id: string, items: FindingRef[], segments?: number, files?: number): BreakdownRow => {
    const c = countFindings(items);
    return { id, findings: c.findings, severity: c.severity, ignored: c.ignored, falsePositives: c.state.falsePositive, segments, density: segments !== undefined ? per1000(c.findings, segments) : undefined, files, share: c.findings / total, items };
  };
  if (dimension === 'run') {
    return [...analytics.runs].reverse().map((run) => {
      const s = snapshotOf(history, [run], analytics.filter);
      return row(run.id, s.items, s.segments, s.files);
    });
  }
  const latest = latestScans(scansOf(history, analytics.runs, analytics.filter));
  const pairOfScan = (s: FileScanRef) => pairOf(s.run.sourceLanguage, s.scan.file.targetLanguage);
  const withSegments = dimension === 'file' || dimension === 'pair';
  const groups = new Map<string, { items: FindingRef[]; segments: number; files: Set<string> }>();
  const group = (id: string) => groups.get(id) ?? (groups.set(id, { items: [], segments: 0, files: new Set() }), groups.get(id)!);
  for (const s of latest.values()) {
    if (!withSegments) continue;
    const g = group(dimension === 'file' ? s.key : pairOfScan(s));
    g.files.add(s.key);
    g.segments += segmentsOf(s.scan);
  }
  for (const ref of analytics.overview.items) {
    const i = ref.issue;
    const id =
      dimension === 'file' ? ref.key
      : dimension === 'pair' ? pairOfScan(latest.get(ref.key)!)
      : dimension === 'sheet' ? `${i.fileName}\u0001${i.sourceRef?.sheet ?? ''}`
      : dimension === 'category' ? i.categoryId
      : dimension === 'check' ? i.checkId
      : dimension === 'severity' ? i.severity
      : findingState(i);
    group(id).items.push(ref);
  }
  const rows = [...groups.entries()].map(([id, g]) => row(id, g.items, withSegments ? g.segments : undefined, withSegments ? g.files.size : undefined));
  if (dimension === 'file') {
    // Unusually dense: at least twice the median of the files large enough to compare, and 5 more per 1,000 segments.
    const sized = rows.filter((r) => (r.segments ?? 0) >= MIN_FILE_SEGMENTS);
    const m = sized.length >= 3 ? median(sized.map((r) => r.density ?? 0)) : undefined;
    if (m !== undefined) for (const r of sized) r.unusual = r.findings >= 5 && (r.density ?? 0) >= Math.max(2 * m, m + 5);
  }
  return rows.sort((a, b) => b.findings - a.findings || b.ignored - a.ignored || a.id.localeCompare(b.id));
}

// ------------------------------------------------------------------ resolution over time

/** Each finding (file, check, source) found up to the given runs, with its latest occurrence. */
function groupsOf(history: ProjectHistory, upTo: QaRun[], filter: AnalyticsFilter): FindingRef[] {
  const groups = new Map<string, FindingRef>();
  for (const s of scansOf(history, upTo, filter))
    for (const issue of s.scan.issues) {
      if (!issueMatches(filter, issue)) continue;
      const group = history.groupOf(s.run.id, issue);
      if (group) groups.set(group, { issue, run: s.run, key: s.key });
    }
  return [...groups.values()];
}

function resolutionOf(history: ProjectHistory, runs: QaRun[], filter: AnalyticsFilter, events: Events): Resolution {
  const result: Resolution = {
    episodes: [],
    rate: { resolved: events.resolved, base: events.resolved + events.persisting + events.changed },
    recurrence: { reappeared: 0, base: 0 },
    goneWhileIgnored: 0,
    unresolved: [],
    rules: [],
    fixedInFidelis: runs.reduce((sum, r) => sum + (r.findingsResolved ?? 0), 0),
  };
  const last = runs[runs.length - 1];
  if (!last) return result;
  const inRange = new Set(runs.map((r) => r.id));
  // What was known at the end of the range: the runs up to its last one (the deliveries chosen, when some are).
  const upTo = history.runs.slice(0, history.runs.indexOf(last) + 1).filter((r) => !filter.runIds.length || inRange.has(r.id));
  const known = new Set(upTo.map((r) => r.id));
  const rules = new Map<string, { recurrences: number; groups: number; open: number }>();
  const rule = (checkId: string) => rules.get(checkId) ?? (rules.set(checkId, { recurrences: 0, groups: 0, open: 0 }), rules.get(checkId)!);

  for (const ref of groupsOf(history, upTo, filter)) {
    const entries = (findingTimeline(history, ref.run.id, ref.issue)?.entries ?? []).filter((e) => known.has(e.run.id));
    let start: QaRun | undefined;
    let lastFound: QaIssue | undefined;
    let lastFoundRun: QaRun | undefined;
    let streak = 0;
    let recurred = false;
    // A resolution in the range waiting for a later check: back (reappeared) or checked and still gone.
    let pending: QaRun | undefined;
    for (const e of entries) {
      if (e.state === 'notChecked') continue; // file not read, check not run, out of scope: neither found nor resolved
      if (e.state === 'found') {
        if (!start) {
          start = e.run;
          streak = 0;
          if (pending) {
            result.recurrence.reappeared++;
            result.recurrence.base++;
            pending = undefined;
          }
          if (lastFoundRun && inRange.has(e.run.id)) {
            // Found again after a scan that no longer found it.
            rule(ref.issue.checkId).recurrences++;
            recurred = true;
          }
        }
        // A rescan of the same file version (same SHA-256) is not another delivery: it does not lengthen the streak.
        const sha = history.scan(e.run.id, ref.key)?.file.sha256;
        const before = lastFoundRun && streak > 0 ? history.scan(lastFoundRun.id, ref.key)?.file.sha256 : undefined;
        if (!(sha && before && sha === before)) streak++;
        lastFound = e.issue;
        lastFoundRun = e.run;
      } else if (start) {
        // Checked and not found: resolved, unless it was ignored when last found.
        if (inRange.has(e.run.id)) {
          if (lastFound && !isActive(lastFound)) result.goneWhileIgnored++;
          else {
            result.episodes.push({ checkId: ref.issue.checkId, days: daysBetween(start, e.run), ref: { issue: lastFound!, run: lastFoundRun!, key: ref.key }, resolvedIn: e.run });
            pending = e.run;
          }
        }
        start = undefined;
        streak = 0;
      } else if (pending && e.run.id !== pending.id) {
        // Checked again later and still not found.
        result.recurrence.base++;
        pending = undefined;
      }
    }
    if (recurred) rule(ref.issue.checkId).groups++;
    if (start && lastFound && lastFoundRun && isActive(lastFound)) {
      rule(ref.issue.checkId).open++;
      if (streak >= 2) result.unresolved.push({ ref: { issue: lastFound, run: lastFoundRun, key: ref.key }, firstFound: start, scans: streak, ageDays: daysBetween(start, last) });
    }
  }
  const values = result.episodes.map((e) => e.days);
  result.averageDays = values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
  result.medianDays = median(values);
  result.unresolved.sort((a, b) => b.scans - a.scans || b.ageDays - a.ageDays);
  result.rules = [...rules.entries()]
    .map(([checkId, r]) => ({ checkId, ...r }))
    .filter((r) => r.recurrences > 0 || r.open > 0)
    .sort((a, b) => b.recurrences - a.recurrences || b.open - a.open);
  return result;
}

// ------------------------------------------------------------------ hotspots

/** Files, categories, rules or language pairs that keep producing findings, from the runs of the range; none called so on thin evidence. */
export function hotspots(history: ProjectHistory, analytics: Analytics, area: HotspotArea): Hotspot[] {
  const { runs, filter } = analytics;
  const byId = new Map<string, Hotspot>();
  const spot = (id: string) => byId.get(id) ?? (byId.set(id, { area, id, scans: 0, scansWithFindings: 0, findings: 0, errors: 0, repeated: 0, unresolved: 0, labels: [], insufficient: false, items: [] }), byId.get(id)!);
  const pairs = new Map<string, string>();
  const areaOf = (key: string, issue: QaIssue) => (area === 'file' ? key : area === 'pair' ? (pairs.get(key) ?? '') : area === 'rule' ? issue.checkId : issue.categoryId);
  const repeated = new Map<string, { id: string; runs: Set<string> }>();

  for (const run of runs) {
    const scans = scansOf(history, [run], filter);
    const covered = new Set<string>();
    const withFindings = new Set<string>();
    for (const s of scans) {
      pairs.set(s.key, pairOf(run.sourceLanguage, s.scan.file.targetLanguage));
      if (area === 'file') covered.add(s.key);
      if (area === 'pair') covered.add(pairs.get(s.key)!);
      for (const issue of s.scan.issues) {
        if (!isActive(issue) || !issueMatches(filter, issue)) continue;
        const id = areaOf(s.key, issue);
        withFindings.add(id);
        const group = history.groupOf(run.id, issue);
        if (!group) continue;
        const g = repeated.get(group) ?? { id, runs: new Set<string>() };
        g.runs.add(run.id);
        repeated.set(group, g);
      }
    }
    if ((area === 'category' || area === 'rule') && scans.length) {
      const checks = new Set(checksOf(filter, run));
      for (const c of run.checks) if (checks.has(c.checkId)) covered.add(area === 'rule' ? c.checkId : c.categoryId);
    }
    for (const id of covered) {
      const h = spot(id);
      h.scans++;
      if (withFindings.has(id)) h.scansWithFindings++;
    }
  }
  for (const ref of analytics.overview.items) {
    if (!isActive(ref.issue)) continue;
    const h = spot(areaOf(ref.key, ref.issue));
    h.findings++;
    if (ref.issue.severity === 'error') h.errors++;
    h.items.push(ref);
  }
  for (const g of repeated.values()) if (g.runs.size >= 2) spot(g.id).repeated++;
  for (const u of analytics.resolution.unresolved) {
    const h = byId.get(areaOf(u.ref.key, u.ref.issue));
    if (h) h.unresolved++;
  }

  const first = analytics.trend[0];
  const lastBucket = analytics.trend[analytics.trend.length - 1];
  for (const h of byId.values()) {
    h.insufficient = h.scans < MIN_SCANS_FOR_HOTSPOT;
    if (first && lastBucket && first !== lastBucket) {
      const pick = (s: Snapshot) => s.items.filter((r) => isActive(r.issue) && areaOf(r.key, r.issue) === h.id).length;
      const comparable = compareSnapshots(first.snapshot, lastBucket.snapshot).comparable;
      const before = per1000(pick(first.snapshot), first.snapshot.segments) ?? 0;
      const after = per1000(pick(lastBucket.snapshot), lastBucket.snapshot.segments) ?? 0;
      h.change = { before, after, comparable };
      if (comparable && !h.insufficient && pick(lastBucket.snapshot) - pick(first.snapshot) >= 3 && after >= before * 1.25) h.labels.push('deteriorating');
    }
    if (h.insufficient) continue;
    if (h.scansWithFindings / h.scans >= 0.75 && h.findings >= 3) h.labels.push('frequent');
    if (h.repeated >= 3) h.labels.push('repeated');
    if (h.errors >= 3 && h.errors / Math.max(1, h.findings) >= 0.3) h.labels.push('errors');
    if (h.unresolved >= 3) h.labels.push('unresolved');
  }
  return [...byId.values()].filter((h) => h.findings > 0 || h.labels.length > 0).sort((a, b) => b.labels.length - a.labels.length || b.findings - a.findings || a.id.localeCompare(b.id));
}

// ------------------------------------------------------------------ everything

/** The runs of the range and the overview only (the project breakdown: one per project). */
export function summarize(history: ProjectHistory, filter: AnalyticsFilter): { runs: QaRun[]; overview: Snapshot } {
  const runs = runsInRange(history, filter);
  return { runs, overview: snapshotOf(history, runs, filter) };
}

/**
 * The analytics of a project's QA history for a filter. `projectFiles`: the project's files now, for the coverage
 * (files no run of the range scanned); unknown for a project that is not open.
 */
export function analyze(history: ProjectHistory, filter: AnalyticsFilter, period: Period, projectFiles?: { id: string; name: string; targetLanguage: string }[]): Analytics {
  const runs = runsInRange(history, filter);
  const overview = snapshotOf(history, runs, filter);
  const events = eventsOf(history, runs, filter);

  const buckets = new Map<string, { label: string; runs: QaRun[] }>();
  for (const run of runs) {
    const p = periodOf(run, period);
    const b = buckets.get(p.key) ?? { label: p.label, runs: [] };
    b.runs.push(run);
    buckets.set(p.key, b);
  }
  const trend: TrendBucket[] = [];
  for (const [key, b] of [...buckets.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    const snapshot = snapshotOf(history, b.runs, filter);
    const before = trend[trend.length - 1];
    const categoryShift = before
      ? [...new Set([...Object.keys(before.snapshot.counts.category), ...Object.keys(snapshot.counts.category)] as QaCategoryId[])]
          .map((category) => ({ category, before: before.snapshot.counts.category[category] ?? 0, after: snapshot.counts.category[category] ?? 0 }))
          .filter((x) => x.before !== x.after)
          .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before))
      : [];
    trend.push({ key, label: b.label, snapshot, events: eventsOf(history, b.runs, filter), vsPrevious: before ? directionOf(before.snapshot, snapshot) : undefined, categoryShift });
  }

  // Persisting at the end: the latest scan of each file, against the previous scan of that file.
  const latestRun = new Map<string, string>();
  for (const s of scansOf(history, runs, filter)) latestRun.set(s.key, s.run.id);
  const persisting = events.items.filter((x) => (x.class === 'persisting' || x.class === 'changed') && latestRun.get(x.ref.key) === x.ref.run.id).map((x) => x.ref);

  // Coverage: the latest attempt at each file in the range.
  const lastAttempt = new Map<string, { run: QaRun; failed: boolean; fileName: string }>();
  for (const run of runs) {
    for (const f of run.files) {
      const key = history.keyOf(run.id, f.fileId);
      if (key && fileMatches(filter, key, run, f.targetLanguage)) lastAttempt.set(key, { run, failed: false, fileName: f.fileName });
    }
    for (const f of run.failedFiles ?? []) {
      const key = failedMatches(history, filter, run, f.fileId);
      if (key) lastAttempt.set(key, { run, failed: true, fileName: f.fileName });
    }
  }
  const failed = [...lastAttempt.entries()].filter(([, a]) => a.failed).map(([key, a]) => ({ key, fileName: a.fileName, run: a.run }));
  const tried = new Set(runs.flatMap((r) => [...r.files, ...(r.failedFiles ?? [])].map((f) => f.fileId)));
  const source = history.runs[history.runs.length - 1]?.sourceLanguage ?? '';
  const notScanned = (projectFiles ?? [])
    .filter(
      (f) =>
        !tried.has(f.id) &&
        (!filter.targetLanguages.length || filter.targetLanguages.some((l) => same(l, f.targetLanguage))) &&
        (!filter.languagePairs.length || filter.languagePairs.some((p) => same(p, pairOf(source, f.targetLanguage)))) &&
        (!filter.fileKeys.length || filter.fileKeys.includes(f.id)),
    )
    .map((f) => ({ id: f.id, name: f.name }));

  return {
    filter,
    period,
    runs,
    overview,
    events,
    persisting,
    coverage: { projectFiles: projectFiles?.length, scanned: overview.files, failed, notScanned, partialRuns: runs.filter((r) => r.fileScope).length },
    trend,
    overall: trend.length >= 2 ? directionOf(trend[0].snapshot, trend[trend.length - 1].snapshot) : undefined,
    resolution: resolutionOf(history, runs, filter, events),
  };
}
