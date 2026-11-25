import type { FileQaResult, QaIssue, QaRun, Severity } from '../models';
import { stripTags } from '../lib/segmentText';
import { scopeKey } from './issueFilters';

/*
 * QA history: each finding of a run compared with the findings of the previous successful scan of the same file.
 *
 * A finding is identified by its file (the Trados file id; a file re-added under a new id is the same file when its
 * name and target language are), its QA check and the source text of its segment (tags, character references and
 * spacing left out): not by segment ids or numbers, which change when a delivery is segmented differently. Within one
 * such group, findings are paired by message and translation, then by message, then in order.
 *
 * Only what was checked in both scans is compared: a file must have been read in both runs, the check must have run in
 * both, and the segment must have been in the QA scope of both. Anything else is "not compared", never resolved.
 */

export type HistoryClass = 'new' | 'persisting' | 'changed' | 'recurring' | 'resolved';
export type ChangeReason = 'translation' | 'message' | 'severity' | 'category' | 'location';
export type FileChange = 'added' | 'replaced' | 'changed' | 'unchanged' | 'unknown' | 'removed' | 'failed' | 'notScanned';

export const HISTORY_CLASSES: HistoryClass[] = ['new', 'recurring', 'changed', 'persisting', 'resolved'];
export const CLASS_LABEL: Record<HistoryClass, string> = { new: 'New', recurring: 'Recurring', changed: 'Changed', persisting: 'Persisting', resolved: 'Resolved' };

/** A run with its findings, as stored. */
export interface RunFindings {
  run: QaRun;
  issues: QaIssue[];
}

// The same texts come back in every run of a history: normalized once (it depends on the text alone).
const normalized = new Map<string, string>();
const NORMALIZED_KEPT = 20_000;
const norm = (text: string) => {
  let out = normalized.get(text);
  if (out === undefined) {
    out = stripTags(text)
      .replace(/&#x[0-9a-f]+;|&#\d+;/gi, ' ')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (normalized.size >= NORMALIZED_KEPT) normalized.clear();
    normalized.set(text, out);
  }
  return out;
};
export const sourceKey = (issue: Pick<QaIssue, 'source' | 'lookupSource'>) => norm(issue.lookupSource ?? issue.source);
// The translation exactly, tags aside: a spacing or case error is in the very characters a normalization would drop.
const targetKey = (issue: Pick<QaIssue, 'target' | 'lookupTarget'>) => (issue.lookupTarget ?? stripTags(issue.target)).normalize('NFC');
const messageKey = (issue: QaIssue) => norm(issue.message);
/** A finding an edit in Fidelis fixed after the run is no longer a finding of that run. */
const counted = (issue: QaIssue) => !issue.fixedAt;
const baseName = (name: string) => name.split(/[\\/]/).pop()!.toLowerCase();

type FileIdentity = Pick<FileQaResult, 'fileId' | 'fileName' | 'targetLanguage'>;

/**
 * The files of a later run that are files of an earlier one: the same Trados file id; otherwise the same file name
 * (without folder) and target language, when exactly one file of each run has it (a file removed and added again).
 */
export function matchFiles(previous: FileIdentity[], current: FileIdentity[]): Map<string, string> {
  const matched = new Map<string, string>();
  const previousIds = new Set(previous.map((f) => f.fileId));
  for (const f of current) if (previousIds.has(f.fileId)) matched.set(f.fileId, f.fileId);
  const used = new Set(matched.values());
  const sameName = (list: FileIdentity[], f: FileIdentity) => list.filter((x) => baseName(x.fileName) === baseName(f.fileName) && x.targetLanguage.toLowerCase() === f.targetLanguage.toLowerCase());
  for (const f of current) {
    if (matched.has(f.fileId)) continue;
    const candidates = sameName(previous, f).filter((p) => !used.has(p.fileId) && !current.some((c) => c.fileId === p.fileId));
    if (candidates.length === 1 && sameName(current, f).length === 1) {
      matched.set(f.fileId, candidates[0].fileId);
      used.add(candidates[0].fileId);
    }
  }
  return matched;
}

// ------------------------------------------------------------------ the project's history

export interface ScanOfFile {
  file: FileQaResult;
  issues: QaIssue[];
  checks: Set<string>;
  outOfScope: Set<string>;
}

/** Every completed run of a project, oldest first, with each file under one key across the runs. */
export interface ProjectHistory {
  runs: QaRun[];
  /** The file key of a file of a run (its id in the run that first had it). */
  keyOf(runId: string, fileId: string): string | undefined;
  /** The scan of a file (by key) in a run; undefined when the run did not read it. */
  scan(runId: string, key: string): ScanOfFile | undefined;
  /** The run could not read the file (by key). */
  failed(runId: string, key: string): boolean;
  /** Group of a finding: file key, check and source text. */
  groupOf(runId: string, issue: QaIssue): string | undefined;
  /** The runs (oldest first) that found a group, with their findings. */
  occurrences(group: string): { run: QaRun; issues: QaIssue[] }[];
}

const groupKey = (key: string, issue: QaIssue) => `${key}\u0001${issue.checkId}\u0001${sourceKey(issue)}`;

export function buildHistory(entries: RunFindings[]): ProjectHistory {
  const sorted = entries.filter((e) => e.run.status === 'completed').sort((a, b) => a.run.completedAt.localeCompare(b.run.completedAt));
  const keys = new Map<string, Map<string, string>>();
  const scans = new Map<string, Map<string, ScanOfFile>>();
  const failures = new Map<string, Set<string>>();
  const groups = new Map<string, { run: QaRun; issues: QaIssue[] }[]>();
  // The latest identity under each key, to recognize a file added again under another id.
  const latest = new Map<string, FileIdentity>();

  for (const { run, issues } of sorted) {
    const files: FileIdentity[] = [...run.files, ...(run.failedFiles ?? []).map((f) => ({ fileId: f.fileId, fileName: f.fileName, targetLanguage: '' }))];
    const known = [...latest.entries()];
    const matched = matchFiles(
      known.map(([, v]) => v),
      files.filter((f) => f.targetLanguage),
    );
    const keyOfId = new Map<string, string>();
    for (const f of files) {
      const previousId = matched.get(f.fileId);
      // A file the run could not read has no language here: it keeps the key its id has.
      const key = previousId !== undefined ? known.find(([, v]) => v.fileId === previousId)![0] : (known.find(([, v]) => v.fileId === f.fileId)?.[0] ?? f.fileId);
      keyOfId.set(f.fileId, key);
      if (f.targetLanguage) latest.set(key, { fileId: f.fileId, fileName: f.fileName, targetLanguage: f.targetLanguage });
    }
    keys.set(run.id, keyOfId);
    failures.set(run.id, new Set((run.failedFiles ?? []).map((f) => keyOfId.get(f.fileId)!)));
    const checks = new Set(run.checks.map((c) => c.checkId));
    const perFile = new Map<string, ScanOfFile>();
    for (const file of run.files) perFile.set(keyOfId.get(file.fileId)!, { file, issues: [], checks, outOfScope: new Set(file.outOfScope ?? []) });
    for (const issue of issues) {
      if (!counted(issue)) continue;
      const key = keyOfId.get(issue.fileId);
      const scan = key ? perFile.get(key) : undefined;
      if (!key || !scan) continue;
      scan.issues.push(issue);
      const group = groupKey(key, issue);
      const list = groups.get(group) ?? [];
      const last = list[list.length - 1];
      if (last?.run.id === run.id) last.issues.push(issue);
      else list.push({ run, issues: [issue] });
      groups.set(group, list);
    }
    scans.set(run.id, perFile);
  }

  return {
    runs: sorted.map((e) => e.run),
    keyOf: (runId, fileId) => keys.get(runId)?.get(fileId),
    scan: (runId, key) => scans.get(runId)?.get(key),
    failed: (runId, key) => failures.get(runId)?.has(key) ?? false,
    groupOf: (runId, issue) => {
      const key = keys.get(runId)?.get(issue.fileId);
      return key === undefined ? undefined : groupKey(key, issue);
    },
    occurrences: (group) => groups.get(group) ?? [],
  };
}

// ------------------------------------------------------------------ comparing two scans of a file

export interface ComparedFinding {
  class: HistoryClass;
  current?: QaIssue;
  previous?: QaIssue;
  /** Changed: what differs. */
  reasons: ChangeReason[];
  currentRun?: QaRun;
  previousRun?: QaRun;
}

const isOut = (scan: ScanOfFile, issue: QaIssue) => scan.outOfScope.has(scopeKey(issue.paragraphUnitId, issue.segmentId));

function reasonsOf(previous: QaIssue, current: QaIssue): ChangeReason[] {
  const reasons: ChangeReason[] = [];
  if (targetKey(previous) !== targetKey(current)) reasons.push('translation');
  if (messageKey(previous) !== messageKey(current)) reasons.push('message');
  if (previous.severity !== current.severity) reasons.push('severity');
  if (previous.categoryId !== current.categoryId) reasons.push('category');
  if (previous.paragraphUnitId !== current.paragraphUnitId || previous.segmentId !== current.segmentId) reasons.push('location');
  return reasons;
}

/**
 * The findings of two scans of one file, each classified. `seenBefore`: whether a group (check and source) was found
 * in a scan earlier than the previous one, for "recurring".
 */
export function compareScans(previous: ScanOfFile, current: ScanOfFile, groupOf: (issue: QaIssue) => string, seenBefore: (group: string) => boolean): { findings: ComparedFinding[]; notCompared: QaIssue[] } {
  const comparable = (issue: QaIssue, other: ScanOfFile) => previous.checks.has(issue.checkId) && current.checks.has(issue.checkId) && !isOut(other, issue);
  const notCompared = [...previous.issues.filter((i) => !comparable(i, current)), ...current.issues.filter((i) => !comparable(i, previous))];
  const byGroup = (issues: QaIssue[], other: ScanOfFile) => {
    const map = new Map<string, QaIssue[]>();
    for (const issue of issues) {
      if (!comparable(issue, other)) continue;
      const group = groupOf(issue);
      map.set(group, [...(map.get(group) ?? []), issue]);
    }
    return map;
  };
  const before = byGroup(previous.issues, current);
  const now = byGroup(current.issues, previous);
  const findings: ComparedFinding[] = [];
  const order = (a: QaIssue, b: QaIssue) => a.segmentNumber - b.segmentNumber;

  for (const group of new Set([...before.keys(), ...now.keys()])) {
    const left = [...(before.get(group) ?? [])].sort(order);
    const right = [...(now.get(group) ?? [])].sort(order);
    const pair = (match: (p: QaIssue, c: QaIssue) => boolean) => {
      for (const c of [...right]) {
        const p = left.find((x) => match(x, c));
        if (!p) continue;
        left.splice(left.indexOf(p), 1);
        right.splice(right.indexOf(c), 1);
        const reasons = reasonsOf(p, c);
        findings.push({ class: reasons.length ? 'changed' : 'persisting', previous: p, current: c, reasons });
      }
    };
    pair((p, c) => messageKey(p) === messageKey(c) && targetKey(p) === targetKey(c));
    pair((p, c) => messageKey(p) === messageKey(c));
    pair(() => true);
    const hadNone = (before.get(group) ?? []).length === 0;
    for (const c of right) findings.push({ class: hadNone && seenBefore(group) ? 'recurring' : 'new', current: c, reasons: [] });
    for (const p of left) findings.push({ class: 'resolved', previous: p, reasons: [] });
  }
  return { findings, notCompared };
}

// ------------------------------------------------------------------ comparing two runs

export interface FileComparison {
  key: string;
  fileName: string;
  targetLanguage: string;
  change: FileChange;
  previousRun?: QaRun;
  currentRun?: QaRun;
  previousSha?: string;
  currentSha?: string;
  counts: Record<HistoryClass, number>;
  notCompared: number;
  previousFindings: number;
  currentFindings: number;
}

export interface RunComparison {
  current: QaRun;
  /** The run compared with; undefined: for each file, the previous successful scan of that file. */
  previous?: QaRun;
  findings: ComparedFinding[];
  notCompared: number;
  files: FileComparison[];
  counts: Record<HistoryClass, number>;
  previousFindings: number;
  currentFindings: number;
  severity: { previous: Record<Severity, number>; current: Record<Severity, number> };
  /** Checks that ran in only one of the scans compared: their findings are not compared. */
  checksOnlyBefore: string[];
  checksOnlyNow: string[];
}

const zeroClasses = (): Record<HistoryClass, number> => ({ new: 0, persisting: 0, changed: 0, recurring: 0, resolved: 0 });
const zeroSeverity = (): Record<Severity, number> => ({ error: 0, warning: 0, info: 0 });

/**
 * A run compared with an earlier one: each file it read with its previous successful scan, in `previousRunId` (a run
 * picked by the user) or, without it, in the latest earlier run that read the file. Files of the earlier scans the
 * current run did not read are listed (failed, not scanned, removed from the project) and none of their findings is
 * resolved. `projectFileIds`: the project's files now, to tell a removed file from one left out of the run.
 */
export function compareRuns(history: ProjectHistory, currentRunId: string, previousRunId?: string, projectFileIds?: string[]): RunComparison | null {
  const current = history.runs.find((r) => r.id === currentRunId);
  if (!current) return null;
  const previous = previousRunId ? history.runs.find((r) => r.id === previousRunId) : undefined;
  const currentIndex = history.runs.indexOf(current);
  const earlier = history.runs.slice(0, currentIndex);
  const result: RunComparison = {
    current,
    previous,
    findings: [],
    notCompared: 0,
    files: [],
    counts: zeroClasses(),
    previousFindings: 0,
    currentFindings: 0,
    severity: { previous: zeroSeverity(), current: zeroSeverity() },
    checksOnlyBefore: [],
    checksOnlyNow: [],
  };
  const nowChecks = new Set(current.checks.map((c) => c.checkId));
  const beforeChecks = new Set<string>();
  const seen = new Set<string>();

  for (const file of current.files) {
    const key = history.keyOf(current.id, file.fileId)!;
    seen.add(key);
    const scan = history.scan(current.id, key)!;
    const candidates = previous ? [previous] : [...earlier].reverse();
    const found = candidates.map((run) => ({ run, scan: history.scan(run.id, key) })).find((x) => x.scan);
    const row: FileComparison = { key, fileName: file.fileName, targetLanguage: file.targetLanguage, change: 'added', currentRun: current, currentSha: file.sha256, counts: zeroClasses(), notCompared: 0, previousFindings: 0, currentFindings: scan.issues.length };
    for (const i of scan.issues) result.severity.current[i.severity]++;
    result.currentFindings += scan.issues.length;
    if (!found?.scan) {
      // No earlier scan of the file to compare with: everything it found is new.
      row.change = key !== file.fileId ? 'replaced' : 'added';
      for (const i of scan.issues) result.findings.push({ class: 'new', current: i, currentRun: current, reasons: [] });
      row.counts.new = scan.issues.length;
      result.counts.new += scan.issues.length;
      result.files.push(row);
      continue;
    }
    const before = { run: found.run, scan: found.scan };
    for (const c of before.scan.checks) beforeChecks.add(c);
    const previousFile = before.scan.file;
    row.previousRun = before.run;
    row.previousSha = previousFile.sha256;
    row.previousFindings = before.scan.issues.length;
    // A scan made before runs recorded fingerprints cannot tell whether the file changed.
    row.change = previousFile.fileId !== file.fileId ? 'replaced' : !previousFile.sha256 || !file.sha256 ? 'unknown' : previousFile.sha256 === file.sha256 ? 'unchanged' : 'changed';
    for (const i of before.scan.issues) result.severity.previous[i.severity]++;
    result.previousFindings += before.scan.issues.length;
    const beforeIndex = history.runs.indexOf(before.run);
    const compared = compareScans(
      before.scan,
      scan,
      (issue) => groupKey(key, issue),
      (group) => history.occurrences(group).some((o) => history.runs.indexOf(o.run) < beforeIndex),
    );
    for (const f of compared.findings) {
      result.findings.push({ ...f, currentRun: f.current ? current : undefined, previousRun: f.previous ? before.run : undefined });
      row.counts[f.class]++;
      result.counts[f.class]++;
    }
    row.notCompared = compared.notCompared.length;
    result.notCompared += compared.notCompared.length;
    result.files.push(row);
  }

  // Files of the earlier scans this run did not read: failed, left out of the run, or no longer in the project.
  const earlierFiles = previous ? previous.files.map((file) => ({ run: previous, file })) : earlier.flatMap((run) => run.files.map((file) => ({ run, file })));
  const listed = new Set<string>();
  for (const { run, file } of [...earlierFiles].reverse()) {
    const key = history.keyOf(run.id, file.fileId)!;
    if (seen.has(key) || listed.has(key)) continue;
    listed.add(key);
    const scan = history.scan(run.id, key)!;
    const inProject = !projectFileIds || projectFileIds.includes(file.fileId);
    result.files.push({
      key,
      fileName: file.fileName,
      targetLanguage: file.targetLanguage,
      change: history.failed(current.id, key) ? 'failed' : inProject ? 'notScanned' : 'removed',
      previousRun: run,
      previousSha: file.sha256,
      counts: zeroClasses(),
      notCompared: scan.issues.length,
      previousFindings: scan.issues.length,
      currentFindings: 0,
    });
  }
  result.checksOnlyBefore = [...beforeChecks].filter((c) => !nowChecks.has(c));
  result.checksOnlyNow = beforeChecks.size > 0 ? [...nowChecks].filter((c) => !beforeChecks.has(c)) : [];
  return result;
}

// ------------------------------------------------------------------ one finding over time

export interface TimelineEntry {
  run: QaRun;
  state: 'found' | 'notFound' | 'notChecked';
  issue?: QaIssue;
}

export interface FindingTimeline {
  entries: TimelineEntry[];
  firstFound?: QaRun;
  /** Runs that no longer found it after it had been found (resolved there). */
  resolvedIn: QaRun[];
  /** Runs that found it again after it had been resolved. */
  reappearedIn: QaRun[];
}

/**
 * Every run's verdict on one finding (its file, check and source text): found (with that run's finding), checked and
 * not found, or not checked (file not read, check not run, segment outside the scope).
 */
export function findingTimeline(history: ProjectHistory, runId: string, issue: QaIssue): FindingTimeline | null {
  const group = history.groupOf(runId, issue);
  const key = history.keyOf(runId, issue.fileId);
  if (!group || !key) return null;
  const found = new Map(history.occurrences(group).map((o) => [o.run.id, o.issues]));
  const entries: TimelineEntry[] = history.runs.map((run) => {
    const scan = history.scan(run.id, key);
    const hits = found.get(run.id);
    if (hits?.length) return { run, state: 'found', issue: hits.find((h) => h.message === issue.message) ?? hits[0] };
    if (!scan || !scan.checks.has(issue.checkId) || isOut(scan, issue)) return { run, state: 'notChecked' };
    return { run, state: 'notFound' };
  });
  const result: FindingTimeline = { entries, resolvedIn: [], reappearedIn: [] };
  let state: 'none' | 'found' | 'resolved' = 'none';
  for (const e of entries) {
    if (e.state === 'found') {
      if (state === 'none') result.firstFound = e.run;
      if (state === 'resolved') result.reappearedIn.push(e.run);
      state = 'found';
    } else if (e.state === 'notFound' && state === 'found') {
      result.resolvedIn.push(e.run);
      state = 'resolved';
    }
  }
  return result;
}

// ------------------------------------------------------------------ retention

/**
 * The runs the QA history settings remove: per project, those beyond the newest `keepRuns` (0: no limit) and those
 * older than `keepDays` days (0: no limit). A project's latest run, and the runs in `keep` (the run open), always stay.
 */
export function runsToRemove(runs: Pick<QaRun, 'id' | 'projectId' | 'completedAt'>[], keepRuns: number, keepDays: number, now: Date, keep: Set<string> = new Set()): string[] {
  const byProject = new Map<string, Pick<QaRun, 'id' | 'projectId' | 'completedAt'>[]>();
  for (const run of runs) byProject.set(run.projectId, [...(byProject.get(run.projectId) ?? []), run]);
  const cutoff = keepDays > 0 ? now.getTime() - keepDays * 86_400_000 : -Infinity;
  const remove: string[] = [];
  for (const list of byProject.values()) {
    list.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    list.forEach((run, index) => {
      if (index === 0 || keep.has(run.id)) return;
      if ((keepRuns > 0 && index >= keepRuns) || Date.parse(run.completedAt) < cutoff) remove.push(run.id);
    });
  }
  return remove;
}
