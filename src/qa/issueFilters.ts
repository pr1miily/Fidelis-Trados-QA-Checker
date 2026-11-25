import type { IssueOrigin, IssueStatus, QaCategoryId, QaIssue, Severity } from '../models';
import { stripTags } from '../lib/segmentText';
import { categoryLabel } from './checkCatalog';

export interface IssueFilters {
  search: string;
  severities: Severity[];
  categories: QaCategoryId[];
  checkIds: string[];
  fileIds: string[];
  statuses: IssueStatus[];
  origins: IssueOrigin[];
  /** "42", "100-180", "100-" or "-50". */
  segment: string;
}

export const EMPTY_FILTERS: IssueFilters = {
  search: '',
  severities: [],
  categories: [],
  checkIds: [],
  fileIds: [],
  statuses: [],
  origins: [],
  segment: '',
};

export type SegmentRange = { from: number; to: number };

/**
 * Parses the segment filter: numbers and ranges separated by commas, e.g. `1, 4, 7, 10-80`.
 * Returns null for an empty query, 'invalid' when a part is garbage. Empty parts (`1, 4,` while typing) are skipped.
 */
export function parseSegmentQuery(query: string): SegmentRange[] | null | 'invalid' {
  const parts = query.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const ranges: SegmentRange[] = [];
  for (const q of parts) {
    const single = /^#?(\d+)$/.exec(q);
    const range = /^(\d*)\s*[-–]\s*(\d*)$/.exec(q);
    if (single) {
      ranges.push({ from: Number(single[1]), to: Number(single[1]) });
    } else if (range && (range[1] || range[2])) {
      const from = range[1] ? Number(range[1]) : 1;
      const to = range[2] ? Number(range[2]) : Number.MAX_SAFE_INTEGER;
      ranges.push(from <= to ? { from, to } : { from: to, to: from });
    } else {
      return 'invalid';
    }
  }
  return ranges;
}

/** Whether a segment number is in a parsed segment filter (null: no filter). */
export const inSegmentQuery = (ranges: SegmentRange[] | null | 'invalid', n: number) => ranges === null || (ranges !== 'invalid' && ranges.some((r) => n >= r.from && n <= r.to));

export function countActiveFilters(filters: IssueFilters): number {
  return (
    (filters.search.trim() ? 1 : 0) +
    (filters.severities.length ? 1 : 0) +
    (filters.categories.length ? 1 : 0) +
    (filters.checkIds.length ? 1 : 0) +
    (filters.fileIds.length ? 1 : 0) +
    (filters.statuses.length ? 1 : 0) +
    (filters.origins.length ? 1 : 0) +
    (filters.segment.trim() ? 1 : 0)
  );
}

interface FacetMatch {
  search: boolean;
  severity: boolean;
  category: boolean;
  check: boolean;
  file: boolean;
  status: boolean;
  origin: boolean;
  segment: boolean;
}

function buildMatcher(filters: IssueFilters) {
  const needle = filters.search.trim().toLowerCase();
  const segmentRange = parseSegmentQuery(filters.segment);
  const severities = new Set(filters.severities);
  const categories = new Set(filters.categories);
  const checkIds = new Set(filters.checkIds);
  const fileIds = new Set(filters.fileIds);
  const statuses = new Set(filters.statuses);
  const origins = new Set(filters.origins);

  return (issue: QaIssue): FacetMatch => ({
    search:
      !needle ||
      issue.fileName.toLowerCase().includes(needle) ||
      issue.message.toLowerCase().includes(needle) ||
      issue.detail.toLowerCase().includes(needle) ||
      stripTags(issue.source).toLowerCase().includes(needle) ||
      stripTags(issue.target).toLowerCase().includes(needle) ||
      categoryLabel(issue.categoryId).toLowerCase().includes(needle) ||
      String(issue.segmentNumber) === needle,
    severity: severities.size === 0 || severities.has(issue.severity),
    category: categories.size === 0 || categories.has(issue.categoryId),
    check: checkIds.size === 0 || checkIds.has(issue.checkId),
    file: fileIds.size === 0 || fileIds.has(issue.fileId),
    status: statuses.size === 0 || statuses.has(issue.status),
    origin: origins.size === 0 || origins.has(issue.origin),
    segment: inSegmentQuery(segmentRange, issue.segmentNumber),
  });
}

function allMatch(m: FacetMatch, except?: keyof FacetMatch): boolean {
  for (const key of Object.keys(m) as (keyof FacetMatch)[]) {
    if (key !== except && !m[key]) return false;
  }
  return true;
}

export function filterIssues(issues: QaIssue[], filters: IssueFilters): QaIssue[] {
  const match = buildMatcher(filters);
  return issues.filter((issue) => allMatch(match(issue)));
}

export interface FacetCounts {
  severity: Record<Severity, number>;
  status: Record<IssueStatus, number>;
  origin: Record<IssueOrigin, number>;
  category: Map<QaCategoryId, number>;
  file: Map<string, number>;
  check: Map<string, number>;
}

/**
 * Counts per filter option. Each facet is counted with every other filter applied
 * but not its own, so the numbers show what selecting an option would yield.
 */
export function facetCounts(issues: QaIssue[], filters: IssueFilters): FacetCounts {
  const match = buildMatcher(filters);
  const counts: FacetCounts = {
    severity: { error: 0, warning: 0, info: 0 },
    status: { open: 0, reviewed: 0, ignored: 0 },
    origin: { rule: 0, ai: 0 },
    category: new Map(),
    file: new Map(),
    check: new Map(),
  };
  for (const issue of issues) {
    const m = match(issue);
    if (allMatch(m, 'severity')) counts.severity[issue.severity]++;
    if (allMatch(m, 'status')) counts.status[issue.status]++;
    if (allMatch(m, 'origin')) counts.origin[issue.origin]++;
    if (allMatch(m, 'category')) counts.category.set(issue.categoryId, (counts.category.get(issue.categoryId) ?? 0) + 1);
    if (allMatch(m, 'file')) counts.file.set(issue.fileId, (counts.file.get(issue.fileId) ?? 0) + 1);
    if (allMatch(m, 'check')) counts.check.set(issue.checkId, (counts.check.get(issue.checkId) ?? 0) + 1);
  }
  return counts;
}

export interface FileFindingCounts {
  error: number;
  warning: number;
  info: number;
  /** Segments with more than one active finding (not ignored, not fixed): each segment once. */
  multiple: number;
}

/** Per file, the findings that match the other filters (not the file filter) by severity, and the segments with several. */
export function fileFindingCounts(issues: QaIssue[], filters: IssueFilters): Map<string, FileFindingCounts> {
  const match = buildMatcher(filters);
  const counts = new Map<string, FileFindingCounts>();
  const active = new Map<string, number>();
  for (const issue of issues) {
    if (!allMatch(match(issue), 'file')) continue;
    let c = counts.get(issue.fileId);
    if (!c) counts.set(issue.fileId, (c = { error: 0, warning: 0, info: 0, multiple: 0 }));
    c[issue.severity]++;
    if (issue.status === 'ignored' || issue.fixedAt) continue;
    const key = `${issue.fileId}\u0001${issue.paragraphUnitId}\u0001${issue.segmentId}`;
    const n = (active.get(key) ?? 0) + 1;
    active.set(key, n);
    if (n === 2) c.multiple++;
  }
  return counts;
}

export type IssueSortKey ='severity' | 'file' | 'segment' | 'category' | 'issue' | 'status';
export interface IssueSort {
  key: IssueSortKey;
  direction: 'asc' | 'desc';
}

export const DEFAULT_SORT: IssueSort = { key: 'file', direction: 'asc' };

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const STATUS_RANK: Record<IssueStatus, number> = { open: 0, reviewed: 1, ignored: 2 };

export function sortIssues(issues: QaIssue[], sort: IssueSort, fileOrder: Map<string, number>): QaIssue[] {
  const dir = sort.direction === 'asc' ? 1 : -1;
  const byLocation = (a: QaIssue, b: QaIssue) =>
    (fileOrder.get(a.fileId) ?? 0) - (fileOrder.get(b.fileId) ?? 0) ||
    a.segmentNumber - b.segmentNumber ||
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];

  const primary = (a: QaIssue, b: QaIssue): number => {
    switch (sort.key) {
      case 'severity':
        return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      case 'file':
        return (fileOrder.get(a.fileId) ?? 0) - (fileOrder.get(b.fileId) ?? 0);
      case 'segment':
        return a.segmentNumber - b.segmentNumber;
      case 'category':
        return categoryLabel(a.categoryId).localeCompare(categoryLabel(b.categoryId));
      case 'issue':
        return a.message.localeCompare(b.message);
      case 'status':
        return STATUS_RANK[a.status] - STATUS_RANK[b.status];
      default:
        return 0;
    }
  };

  return [...issues].sort((a, b) => primary(a, b) * dir || byLocation(a, b));
}

// ------------------------------------------------------------- segment QA status (Translation)

/** A segment as Translation lists it from its file: its row key (segmentEditKey), file and place in the file. */
export interface SegmentEntry {
  key: string;
  file: { id: string; name: string };
  segment: { paragraphUnitId: string; id: string; source: string; target: string };
}

/** findings: an active QA finding; clean: checked, no active finding; unscanned: the run did not check it. */
export type SegmentQaState = 'findings' | 'clean' | 'unscanned';
/** The segments listed: every segment of the selected files, those with QA findings, or the checked ones without. */
export type SegmentQaFilter = 'all' | 'findings' | 'clean';

/** A segment inside its file, as a run records the segments it left out of the QA scope. */
export const scopeKey = (paragraphUnitId: string, segmentId: string) => `${paragraphUnitId}${segmentId}`;

/** Open or reviewed: an ignored finding, or one an edit fixed, is not a finding of the segment any more. */
export const isActiveFinding = (issue: Pick<QaIssue, 'status' | 'fixedAt'>) => issue.status !== 'ignored' && !issue.fixedAt;

/**
 * Each segment's QA status from the current run (re-checks after edits included). Unscanned: its file was not in the
 * run (a run on selected files, a file it could not read, one added since) or the segment was outside the QA scope
 * (status, locked, matches, repetitions). A run made before scopes were recorded counts all segments of its files.
 */
export function segmentQaStates(
  runFiles: { fileId: string; outOfScope?: string[] }[],
  issues: Pick<QaIssue, 'fileId' | 'paragraphUnitId' | 'segmentId' | 'status' | 'fixedAt'>[],
): (entry: SegmentEntry) => SegmentQaState {
  const files = new Map(runFiles.map((f) => [f.fileId, new Set(f.outOfScope ?? [])]));
  const active = new Set(issues.filter(isActiveFinding).map((i) => `${i.fileId}${scopeKey(i.paragraphUnitId, i.segmentId)}`));
  return ({ file, segment }) => {
    if (active.has(`${file.id}${scopeKey(segment.paragraphUnitId, segment.id)}`)) return 'findings';
    const skipped = files.get(file.id);
    return skipped && !skipped.has(scopeKey(segment.paragraphUnitId, segment.id)) ? 'clean' : 'unscanned';
  };
}

/**
 * The segments listed for the segment QA filter, in their order. findings: those with an active finding and a finding
 * the finding filters show (with a review status chosen, `statusChosen`: those with a finding of that status, ignored
 * too). clean: the checked ones without an active finding. all: every one, whatever its findings or their review
 * status (the finding filters only choose the findings shown on it). A search narrows clean and all to the segments
 * whose file name, source or translation has it, or with a shown finding that has it.
 */
export function listSegments<T extends SegmentEntry>(entries: T[], mode: SegmentQaFilter, shownFindingKeys: Set<string>, stateOf: (entry: T) => SegmentQaState, search: string, statusChosen = false): T[] {
  if (mode === 'findings') return entries.filter((e) => shownFindingKeys.has(e.key) && (statusChosen || stateOf(e) === 'findings'));
  const needle = search.trim().toLowerCase();
  const found = (e: T) => !needle || shownFindingKeys.has(e.key) || [e.file.name, stripTags(e.segment.source), stripTags(e.segment.target)].some((t) => t.toLowerCase().includes(needle));
  return entries.filter((e) => (mode === 'all' || stateOf(e) === 'clean') && found(e));
}

/** How many of the segments have each QA status. */
export function countSegmentStates<T extends SegmentEntry>(entries: T[], stateOf: (entry: T) => SegmentQaState): Record<SegmentQaState, number> {
  const counts: Record<SegmentQaState, number> = { findings: 0, clean: 0, unscanned: 0 };
  for (const e of entries) counts[stateOf(e)]++;
  return counts;
}
