import type {
  FileQaStatus,
  IssueStatus,
  QaCategoryId,
  QaIssue,
  QaRun,
  RunDigest,
  Severity,
} from '../models';

export function severityCounts(issues: QaIssue[], includeIgnored = false): Record<Severity, number> {
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const issue of issues) {
    if (!includeIgnored && issue.status === 'ignored') continue;
    counts[issue.severity]++;
  }
  return counts;
}

export function statusCounts(issues: QaIssue[]): Record<IssueStatus, number> {
  const counts: Record<IssueStatus, number> = { open: 0, reviewed: 0, ignored: 0 };
  for (const issue of issues) counts[issue.status]++;
  return counts;
}

export function categoryCounts(issues: QaIssue[]): Map<QaCategoryId, Record<Severity, number>> {
  const map = new Map<QaCategoryId, Record<Severity, number>>();
  for (const issue of issues) {
    if (issue.status === 'ignored') continue;
    const entry = map.get(issue.categoryId) ?? { error: 0, warning: 0, info: 0 };
    entry[issue.severity]++;
    map.set(issue.categoryId, entry);
  }
  return map;
}

export interface LiveFileStats {
  open: number;
  reviewed: number;
  ignored: number;
}

export function fileStatusCounts(issues: QaIssue[]): Map<string, LiveFileStats> {
  const map = new Map<string, LiveFileStats>();
  for (const issue of issues) {
    const entry = map.get(issue.fileId) ?? { open: 0, reviewed: 0, ignored: 0 };
    entry[issue.status]++;
    map.set(issue.fileId, entry);
  }
  return map;
}

export function fileStatusFor(errors: number, warnings: number): FileQaStatus {
  if (errors > 0) return 'failed';
  if (warnings > 0) return 'warnings';
  return 'passed';
}

export function runDigest(run: QaRun): RunDigest {
  return {
    runId: run.id,
    runNumber: run.number,
    completedAt: run.completedAt,
    totalIssues: run.summary.totalIssues,
    errors: run.summary.errors,
    warnings: run.summary.warnings,
    status: run.status,
  };
}

/** Relative change in percent (positive = more). Undefined when there is nothing to compare. */
export function percentChange(current: number, previous: number | undefined): number | undefined {
  if (previous === undefined || previous === 0) return undefined;
  return ((current - previous) / previous) * 100;
}

/** Previous completed run of the same project, if any. */
export function previousRun(runs: QaRun[], run: QaRun): QaRun | undefined {
  return runs
    .filter((r) => r.projectId === run.projectId && r.id !== run.id && r.completedAt < run.completedAt && r.status === 'completed')
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0];
}
