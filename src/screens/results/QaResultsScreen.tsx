import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  CircleCheck,
  Clock,
  EyeOff,
  FileChartColumn,
  Files,
  ListChecks,
  OctagonAlert,
  Play,
  RotateCcw,
  Rows3,
  ShieldCheck,
  TriangleAlert,
  X,
  Sparkles,
  PencilLine,
  Repeat,
  TableProperties,
} from 'lucide-react';
import type { IssueStatus, ProjectFile, QaCategoryId, QaIssue, RelatedSegment, SegmentConfirmationLevel, Severity } from '../../models';
import { services } from '../../services';
import type { DocumentSegment } from '../../services/types';
import { ResourcePanels, type LookupSegment } from './ResourcePanels';
import { ExcelCellDialog } from './ExcelCellDialog';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { cx } from '../../lib/cx';
import { CONFIRMATION_LABELS, formatDuration, formatNumber, formatRelativeDay } from '../../lib/format';
import { stripTags } from '../../lib/segmentText';
import { CHECK_CATALOG, categoryLabel, shortCategoryLabel } from '../../qa/checkCatalog';
import { checkLabel } from '../../qa/configuration';
import { segmentEditKey } from '../../qa/recheck';
import { findRepeatedSources, type RepeatMatch } from '../../qa/sameSource';
import { useProjectSegments } from './useProjectSegments';
import { cellValue, describeColumns, tableColumnOptions, type TableColumnOption } from '../../qa/excelColumns';
import type { BilingualExcelSettings } from '../../data/tradosSettings';
import {
  countActiveFilters,
  countSegmentStates,
  facetCounts,
  filterIssues,
  inSegmentQuery,
  listSegments,
  parseSegmentQuery,
  segmentQaStates,
  sortIssues,
  type IssueFilters,
  type IssueSort,
  type IssueSortKey,
  type SegmentQaFilter,
  type SegmentQaState,
} from '../../qa/issueFilters';
import { statusCounts } from '../../qa/runStats';
import { useAppStore, type IssueScreen } from '../../state/appStore';
import { useCurrentRun, useProjectRuns } from '../../state/selectors';
import { useElementWidth } from '../../hooks/useElementSize';
import { useHotkeys } from '../../hooks/useHotkeys';
import { CATEGORY_ICONS } from '../../ui/categoryIcons';
import { Button } from '../../components/Button';
import { AiBadge, SEVERITY_META, STATUS_META, SeverityBadge, StatusBadge } from '../../components/Badges';
import { DataTable, type Column } from '../../components/DataTable';
import { KpiTile } from '../../components/DataViz';
import { FilterDropdown } from '../../components/FilterDropdown';
import { Checkbox, SearchInput, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { FileName, splitFileName } from '../../components/FileName';
import { Card, EmptyState, PageHeader, Spinner } from '../../components/Layout';
import { SegmentText } from '../../components/SegmentText';
import { IgnoreRuleDialog } from './IgnoreRuleDialog';
import { IssueInspector } from './IssueInspector';
import { AiFixBanner } from './AiFixBanner';
import { CorrectionsPanel } from './CorrectionsPanel';
import { summarizeCorrections } from '../../qa/corrections';
import { NoProjectState } from '../../components/NoProjectState';
import { MenuList, Popover } from '../../components/Popover';
import { FiltersMenu, type FilterControl } from './FiltersMenu';
import { useVisibleFilters, type FilterId } from './filterBar';

type Tab = 'issues' | 'checks';

/**
 * The findings of a QA run. QA Results lists them. Translation (`review`) shows the same table with row
 * selection for bulk actions, and the details and fixing actions in a resizable side panel.
 */
/** A table row: one segment with its findings shown under the current filters (none for a segment of "All segments"). */
interface SegmentRow {
  id: string;
  /** Text and location of the segment: its first finding, or a stand-in for a segment without findings. */
  segment: QaIssue;
  findings: QaIssue[];
}

/** A segment without findings under the filters ("All segments", Same Source): a stand-in with its text and place. */
function segmentStandIn(runId: string, file: ProjectFile, segment: DocumentSegment, index: number): QaIssue {
  return {
    id: `segment:${file.id}:${segment.paragraphUnitId}:${segment.id}`,
    runId,
    fileId: file.id,
    fileName: file.name,
    targetLanguage: file.targetLanguage,
    segmentNumber: Number(segment.id) || index + 1,
    segmentId: segment.id,
    paragraphUnitId: segment.paragraphUnitId,
    checkId: '',
    categoryId: 'custom',
    severity: 'info',
    origin: 'rule',
    message: '',
    detail: '',
    expected: '',
    source: segment.source,
    target: segment.target,
    sourceHighlights: [],
    targetHighlights: [],
    segmentStatus: segment.confirmation,
    locked: segment.locked,
    status: 'open',
  };
}

/** Same Source: an occurrence's translation against its group's most used one. */
const repeatLabel = (match: RepeatMatch, translations: number) =>
  match === 'untranslated' ? 'Not translated' : match === 'different' ? 'Different translation' : translations > 1 ? 'Most used translation' : 'Same translation';

/** Stored choice of an earlier version: { comments, length } (length: every length limit column). */
const LEGACY_LENGTH = 'role:lengthLimit';
function readShownColumns(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('martell.resultColumns') ?? '[]');
    if (Array.isArray(value)) return new Set(value.filter((v): v is string => typeof v === 'string'));
    const old = value as { comments?: boolean; length?: boolean } | null;
    return new Set([...(old?.comments ? ['comments'] : []), ...(old?.length ? [LEGACY_LENGTH] : [])]);
  } catch {
    return new Set();
  }
}

const QA_LABEL: Record<SegmentQaFilter, string> = { all: 'All segments', findings: 'With QA findings', clean: 'Without QA findings' };

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const topSeverity = (findings: QaIssue[]): Severity => findings.reduce<Severity>((top, f) => (SEVERITY_RANK[f.severity] < SEVERITY_RANK[top] ? f.severity : top), 'info');
/** The findings' ranges on one side of the segment, for the combined highlight (only findings that show this text). */
const highlightsOf = (row: SegmentRow, side: 'source' | 'target') =>
  row.findings.filter((f) => f[side] === row.segment[side]).map((f) => ({ id: f.id, severity: f.severity, label: f.message, ranges: side === 'source' ? f.sourceHighlights : f.targetHighlights }));

export function QaResultsScreen({ review = false }: { review?: boolean }) {
  const project = useAppStore((s) => s.project);
  const issues = useAppStore((s) => s.issues);
  const issuesLoading = useAppStore((s) => s.issuesLoading);
  // This screen's own filters and sort (QA Results and Translation do not share them); kept while the app is open.
  const screen: IssueScreen = review ? 'translation' : 'results';
  const issueView = useAppStore((s) => s.issueViews[screen]);
  const { filters, sort } = issueView;
  const selectedIssueId = useAppStore((s) => s.selectedIssueId);
  const settings = useAppStore((s) => s.settings);
  const dialog = useAppStore((s) => s.dialog);
  const customRules = useAppStore((s) => s.config.customRules);
  const setScreenFilters = useAppStore((s) => s.setFilters);
  const resetScreenFilters = useAppStore((s) => s.resetFilters);
  const setScreenSort = useAppStore((s) => s.setSort);
  const setFilters = (patch: Partial<IssueFilters>) => setScreenFilters(patch, screen);
  const resetFilters = () => resetScreenFilters(screen);
  const setSort = (next: IssueSort) => setScreenSort(next, screen);
  const openInTranslation = useAppStore((s) => s.openInTranslation);
  const selectIssue = useAppStore((s) => s.selectIssue);
  const updateIssueStatus = useAppStore((s) => s.updateIssueStatus);
  const openRun = useAppStore((s) => s.openRun);
  const startRun = useAppStore((s) => s.startRun);
  const navigate = useAppStore((s) => s.navigate);
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const setSegmentStatus = useAppStore((s) => s.setSegmentStatus);
  const fixWithAi = useAppStore((s) => s.fixWithAi);
  const aiFixing = useAppStore((s) => Boolean(s.aiFixProgress));
  const canFixWithAi = services.documents.canEdit && Boolean(services.ai.fixSegment);
  const pendingEdits = useAppStore((s) => s.pendingEdits);
  const run = useCurrentRun();
  const projectRuns = useProjectRuns(project?.id);
  const [tab, setTab] = useState<Tab>('issues');
  const splitRef = useRef<HTMLDivElement>(null);
  const panel = usePanelWidth('martell.issuePanelWidth');
  const [inspectorOpen, setInspectorOpen] = useState(() => Boolean(useAppStore.getState().selectedIssueId));
  // Apply to editor / Insert in the TM and Termbase panels: open Edit translation in the details.
  const [editRequested, setEditRequested] = useState(false);
  // The full Excel cell of the selected segment (a dialog: the TM and termbase panels stay as they are).
  const [cellOpen, setCellOpen] = useState(false);
  // Optional columns, remembered on this computer: Trados comments and the workbook columns the project's Bilingual
  // Excel settings name (or the run's rows have), never fixed ones.
  const [shownExtra, setShownExtra] = useState<Set<string>>(readShownColumns);
  const filterBar = useVisibleFilters(review ? 'translation' : 'results');
  const setExtraColumn = (option: TableColumnOption, on: boolean) =>
    setShownExtra((current) => {
      const next = new Set(current);
      if (on) next.add(option.key);
      else next.delete(option.key);
      // The choice of earlier versions ("Length limit") stands for every length limit column until it is changed.
      if (option.role === 'lengthLimit') next.delete(LEGACY_LENGTH);
      try {
        localStorage.setItem('martell.resultColumns', JSON.stringify([...next]));
      } catch {
        // Not remembered.
      }
      return next;
    });
  // The project's Bilingual Excel settings: read once per project (none in demo data, or for a project without them).
  const [excelSettings, setExcelSettings] = useState<{ projectId: string; settings: BilingualExcelSettings | null } | null>(null);
  useEffect(() => {
    if (!project || !services.external) return;
    let current = true;
    services.external.bilingualExcel(project).then(
      (settings) => current && setExcelSettings({ projectId: project.id, settings: settings ?? null }),
      () => current && setExcelSettings({ projectId: project.id, settings: null }),
    );
    return () => {
      current = false;
    };
  }, [project]);
  // undefined: still reading (or no project service: demo data).
  const projectExcel = excelSettings && excelSettings.projectId === project?.id ? excelSettings.settings : undefined;
  const columnOptions = useMemo(() => tableColumnOptions(projectExcel, issues.map((i) => i.sourceRef)), [projectExcel, issues]);
  const isShown = (option: TableColumnOption) => shownExtra.has(option.key) || (option.role === 'lengthLimit' && shownExtra.has(LEGACY_LENGTH));
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [ignoreTarget, setIgnoreTarget] = useState<QaIssue | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [tableRef, tableWidth] = useElementWidth<HTMLDivElement>();
  // Icon-only severity when the table is narrow (e.g. with the details panel open).
  const narrow = tableWidth > 0 && tableWidth < 1000;

  useEffect(() => {
    setChecked(new Set());
  }, [run?.id]);

  const fileOrder = useMemo(() => new Map((run?.files ?? []).map((f, i) => [f.fileId, i])), [run]);
  const filePaths = useMemo(() => new Map((run?.files ?? []).map((f) => [f.fileId, f.filePath])), [run]);
  // The selected segment stays in the list when its findings leave the status filter (a saved edit reviews them in
  // the Open filter), so the editing context stays, until another segment is selected or the filters change.
  const [sticky, setSticky] = useState<{ key: string; filters: typeof filters } | null>(null);
  // Translation, Same Source: every segment of the project whose source text occurs more than once (per target
  // language), group by group, with or without findings. The selection does not change the list: it only goes to a row.
  const [sameSource, setSameSource] = useState(false);
  const sameSourceOn = sameSource;
  const allFiles = useMemo(() => (sameSourceOn && project ? project.files : []), [sameSourceOn, project]);
  // Read once per file, then again only for a file that changed (an edit, a save, a change in the Trados Editor).
  const projectSegments = useProjectSegments(project, allFiles);
  const groups = useMemo(() => (sameSourceOn && projectSegments.files ? findRepeatedSources(projectSegments.files) : null), [sameSourceOn, projectSegments.files]);
  // Every occurrence; the filters narrow the rows, not the groups (their counts and translations stay the project's).
  const occurrences = useMemo(() => groups?.flatMap((g) => g.occurrences) ?? null, [groups]);
  const occurrenceOf = useMemo(() => new Map((occurrences ?? []).map((o) => [o.key, o])), [occurrences]);
  // Segment QA status, per segment (never per file): every segment of the selected files (the file filter; none
  // chosen: all files), those with QA findings, or the checked ones without. Translation lists every segment; QA
  // Results its findings.
  const defaultQa: SegmentQaFilter = review ? 'all' : 'findings';
  const [segmentQa, setSegmentQa] = useState<SegmentQaFilter>(defaultQa);
  const stateOf = useMemo(() => segmentQaStates(run?.files ?? [], issues), [run, issues]);
  const rowState = useCallback(
    (row: SegmentRow): SegmentQaState =>
      stateOf({ key: row.id, file: { id: row.segment.fileId, name: row.segment.fileName }, segment: { paragraphUnitId: row.segment.paragraphUnitId, id: row.segment.segmentId, source: '', target: '' } }),
    [stateOf],
  );
  // All and Without (Same Source aside): the selected files are read, once, then again only for a file that changed.
  // Translation reads them in any case, for the counts of each QA status.
  const listOn = (review || segmentQa !== 'findings') && !sameSourceOn;
  const listFiles = useMemo(() => (listOn && project ? project.files.filter((f) => filters.fileIds.length === 0 || filters.fileIds.includes(f.id)) : []), [listOn, project, filters.fileIds]);
  const listed = useProjectSegments(project, listFiles);
  const listEntries = useMemo(
    () => listed.files?.flatMap(({ file, segments }) => segments.map((segment, index) => ({ key: segmentEditKey(file.id, segment.paragraphUnitId, segment.id), file, segment, index }))) ?? null,
    [listed.files],
  );
  const scopeIssues = useMemo(() => {
    if (!sameSourceOn) return issues;
    const keys = new Set((occurrences ?? []).map((o) => o.key));
    return issues.filter((i) => keys.has(segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId)));
  }, [sameSourceOn, occurrences, issues]);
  const filtered = useMemo(() => {
    const shown = filterIssues(scopeIssues, filters);
    if (sticky && sticky.filters === filters && filters.statuses.length > 0) {
      const own = scopeIssues.filter((i) => segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId) === sticky.key);
      const ids = new Set(shown.map((i) => i.id));
      shown.push(...filterIssues(own, { ...filters, statuses: [] }).filter((i) => !ids.has(i.id)));
    }
    return sortIssues(shown, sort, fileOrder);
  }, [scopeIssues, filters, sort, fileOrder, sticky]);
  // One row per segment, in the order of its first finding in the sorted list; each finding stays its own record.
  const rows = useMemo((): SegmentRow[] => {
    const byKey = new Map<string, QaIssue[]>();
    for (const issue of filtered) {
      const key = segmentEditKey(issue.fileId, issue.paragraphUnitId, issue.segmentId);
      const list = byKey.get(key);
      if (list) list.push(issue);
      else byKey.set(key, [issue]);
    }
    // QA Results lists findings: every finding the filters show. Translation lists segments: under status All, With
    // and Without split them by active findings (a segment with only ignored or fixed findings is without).
    const statusChosen = filters.statuses.length > 0 || !review;
    const findingRows = () => [...byKey].map(([id, findings]) => ({ id, segment: findings[0], findings }));
    const toRow = (e: { key: string; file: ProjectFile; segment: DocumentSegment; index: number }): SegmentRow => {
      const findings = byKey.get(e.key) ?? [];
      return { id: e.key, findings, segment: findings[0] ?? segmentStandIn(run?.id ?? '', e.file, e.segment, e.index) };
    };
    const segmentQuery = parseSegmentQuery(filters.segment);
    const inQuery = (row: SegmentRow) => inSegmentQuery(segmentQuery, row.segment.segmentNumber);
    // Same Source: the repeated source texts group by group, each group in file and document order, in the files of
    // the file filter, with the segment QA status asked for; none while reading.
    if (sameSourceOn) {
      if (!occurrences || !run) return [];
      return listSegments(
        occurrences.filter((o) => filters.fileIds.length === 0 || filters.fileIds.includes(o.file.id)),
        segmentQa,
        new Set(byKey.keys()),
        stateOf,
        filters.search,
        statusChosen,
      )
        .map(toRow)
        .filter(inQuery);
    }
    // With: the segments with an active finding (open or reviewed); with a review status chosen, with a finding of it.
    if (segmentQa === 'findings') return findingRows().filter((row) => statusChosen || rowState(row) === 'findings');
    // All, Without: the segments of the selected files in file and document order. While they are read, All shows
    // the segments with findings, Without nothing.
    if (!listEntries || !run) return segmentQa === 'all' ? findingRows() : [];
    return listSegments(listEntries, segmentQa, new Set(byKey.keys()), stateOf, filters.search).map(toRow).filter(inQuery);
  }, [filtered, run, filters, sameSourceOn, occurrences, segmentQa, stateOf, listEntries, rowState, review]);
  // The findings the table shows (bulk selection and its counts work on these).
  const shownFindings = useMemo(() => rows.flatMap((r) => r.findings), [rows]);
  // Segments per QA status in the selected files (Same Source: its occurrences), once they are read.
  const segmentCounts = useMemo((): Record<SegmentQaState | 'all', number> | null => {
    const entries = sameSourceOn ? occurrences?.filter((o) => filters.fileIds.length === 0 || filters.fileIds.includes(o.file.id)) : listEntries;
    return entries ? { all: entries.length, ...countSegmentStates(entries, stateOf) } : null;
  }, [sameSourceOn, occurrences, listEntries, filters.fileIds, stateOf]);
  const sameSourceSummary = useMemo(
    () => (groups && occurrences ? { groups: groups.length, files: new Set(occurrences.map((o) => o.file.id)).size, inconsistent: groups.filter((g) => g.translations > 1).length } : null),
    [groups, occurrences],
  );
  const segmentsWithFindings = useMemo(() => rows.filter((r) => r.findings.length > 0).length, [rows]);
  // Same Source: the status, severity and category counts are those of its occurrences.
  const facets = useMemo(() => facetCounts(scopeIssues, filters), [scopeIssues, filters]);
  const statuses = useMemo(() => statusCounts(issues), [issues]);
  // The selection is a finding (its review actions and details); the table highlights its segment's row.
  const selectedIndex = selectedIssueId ? rows.findIndex((r) => r.segment.id === selectedIssueId || r.findings.some((f) => f.id === selectedIssueId)) : -1;
  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
  const selected = selectedRow?.segment;
  // A segment row has no finding: no details panel, no review actions.
  const selectedFinding = selectedRow?.findings.find((f) => f.id === selectedIssueId) ?? selectedRow?.findings[0];
  // Translation's details panel: the finding, or a segment without findings (Same Source, All segments) to edit and apply to matching segments.
  const inspected = selectedFinding ?? (review ? selected : undefined);
  useEffect(() => {
    if (selectedRow) setSticky((s) => (s?.key === selectedRow.id && s.filters === filters ? s : { key: selectedRow.id, filters }));
  }, [selectedRow, filters]);
  const firstOf = (row: SegmentRow) => row.findings[0]?.id ?? row.segment.id;
  // A re-check after an edit removes the findings it fixed: the selection moves on to the next row.
  const lastSelectedIndex = useRef(-1);
  useEffect(() => {
    if (selectedIndex >= 0) lastSelectedIndex.current = selectedIndex;
    // A segment row being opened (a related segment) waits for its file's segments.
    else if (selectedIssueId && !selectedIssueId.startsWith('segment:') && lastSelectedIndex.current >= 0 && rows.length > 0 && !issues.some((i) => i.id === selectedIssueId)) {
      const row = rows[Math.min(lastSelectedIndex.current, rows.length - 1)];
      selectIssue(row.findings[0]?.id ?? row.segment.id);
    }
  }, [selectedIndex, selectedIssueId, rows, issues, selectIssue]);
  const activeFilterCount = countActiveFilters(filters);
  const checkedVisible = shownFindings.filter((i) => checked.has(i.id));
  // Segments whose edit was saved (kept with the run): shown as reviewed.
  const reviewedSegments = useMemo(() => new Set((run?.corrections ?? []).filter((c) => c.reviewedAt).map((c) => segmentEditKey(c.fileId, c.paragraphUnitId, c.segmentId))), [run]);

  const selectAt = useCallback(
    (index: number) => {
      const row = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (row) selectIssue(row.findings[0]?.id ?? row.segment.id);
    },
    [rows, selectIssue],
  );

  const applyStatus = async (targets: QaIssue[], status: IssueStatus) => {
    if (targets.length === 0) return;
    if (status === 'ignored' && settings.confirmBeforeIgnore) {
      const ok = await confirm({ title: `Ignore ${targets.length === 1 ? 'this issue' : `${targets.length} issues`}?`, message: 'Ignored issues stay in the results and can be reopened at any time.', confirmLabel: 'Ignore' });
      if (!ok) return;
    }
    const single = targets.length === 1 && targets[0].id === selectedFinding?.id;
    // Remember the neighbour before the list changes (status filters may hide the row): the segment's next finding,
    // then the next segment.
    const inRow = selectedRow?.findings ?? [];
    const at = selectedFinding ? inRow.indexOf(selectedFinding) : -1;
    const next =
      single && settings.autoAdvanceAfterReview && status !== 'open'
        ? (inRow[at + 1] ?? inRow[at - 1] ?? rows[selectedIndex + 1]?.findings[0] ?? rows[selectedIndex - 1]?.findings[0])
        : undefined;
    await updateIssueStatus(
      targets.map((t) => t.id),
      status,
    );
    if (next) selectIssue(next.id);
    if (!single) {
      setChecked(new Set());
      toast({ tone: 'success', title: `${targets.length} issues marked as ${status}` });
    }
  };

  // Another occurrence of a consistency finding: its finding of the same check (or another one of the segment),
  // with the filters cleared only if they hide it; a segment without a finding opens in All segments of its file.
  const openRelated = (r: RelatedSegment) => {
    if (!r.fileId || !r.paragraphUnitId || !r.segmentId) return;
    const key = segmentEditKey(r.fileId, r.paragraphUnitId, r.segmentId);
    // Same Source lists it already (same source text): select it there; otherwise leave Same Source.
    const listed = sameSourceOn ? rows.find((row) => row.id === key) : undefined;
    if (listed) {
      selectIssue(listed.findings.find((f) => f.checkId === selectedFinding?.checkId)?.id ?? firstOf(listed));
      return;
    }
    setSameSource(false);
    const own = issues.filter((i) => segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId) === key);
    const finding = own.find((i) => i.checkId === selectedFinding?.checkId) ?? own[0];
    if (finding) {
      if (!shownFindings.some((i) => i.id === finding.id)) {
        resetFilters();
        toast({ tone: 'info', title: `Filters cleared to show segment ${r.segmentNumber}` });
      }
      selectIssue(finding.id);
      return;
    }
    setSegmentQa('all');
    setFilters({ fileIds: [r.fileId], segment: '' });
    selectIssue(`segment:${r.fileId}:${r.paragraphUnitId}:${r.segmentId}`);
    toast({ tone: 'info', title: `Segment ${r.segmentNumber} has no finding`, description: `Shown in All segments of ${r.fileName}.` });
  };

  const leaveSameSource = () => {
    setSameSource(false);
    // A selected segment without findings stays selected: shown in All segments of its file.
    if (selectedRow && selectedRow.findings.length === 0) {
      setSegmentQa('all');
      setFilters({ fileIds: [selectedRow.segment.fileId], segment: '' });
    }
  };
  const toggleSameSource = () => (sameSource ? leaveSameSource() : setSameSource(true));
  const clearFilters = () => {
    setSameSource(false);
    setSegmentQa(defaultQa);
    resetFilters();
  };
  // Another screen opened this one (it stays open with its own state meanwhile): on findings (a drill-down, a file's
  // findings), which are then shown as asked; or on one finding (Open in Translation), shown with its details, the
  // filters cleared only if they would hide it. Plain navigation keeps everything as it was.
  const handledRequest = useRef(0);
  useEffect(() => {
    if (issueView.request === handledRequest.current) return;
    handledRequest.current = issueView.request;
    setTab('issues');
    setChecked(new Set());
    if (!issueView.reveal) {
      setSameSource(false);
      setSegmentQa(defaultQa);
      return;
    }
    const issue = issues.find((i) => i.id === selectedIssueId);
    if (!issue) return;
    setInspectorOpen(true);
    if (sameSource && !scopeIssues.some((i) => i.id === issue.id)) setSameSource(false);
    if (segmentQa === 'clean') setSegmentQa(defaultQa);
    if (filterIssues([issue], filters).length === 0) {
      resetFilters();
      toast({ tone: 'info', title: `Filters cleared to show segment ${issue.segmentNumber}` });
    }
    // Only a new request: the values it reads are those of this render.
  }, [issueView.request]);
  // Files being read for Same Source or Files without QA findings (progress, files that could not be read).
  // Without lists nothing until they are read; All shows the segments with findings meanwhile.
  const reading = sameSourceOn ? projectSegments : listOn ? listed : null;
  const waiting = sameSourceOn ? !projectSegments.files : segmentQa === 'clean' && !listed.files;

  const copy = async (issue: QaIssue, what: 'source' | 'target' | 'location') => {
    const text = what === 'source' ? stripTags(issue.source) : what === 'target' ? stripTags(issue.target) : `${issue.fileName} · segment ${issue.segmentNumber}`;
    await services.platform.copyText(text);
    toast({ tone: 'success', title: what === 'source' ? 'Source copied' : what === 'target' ? 'Translation copied' : 'Location copied' });
  };

  const bulkTargets = () => (checkedVisible.length > 0 ? checkedVisible : selectedFinding ? [selectedFinding] : []);

  useHotkeys(
    {
      'mod+f': () => searchRef.current?.focus(),
      ...(review
        ? {
            r: () => void applyStatus(bulkTargets(), 'reviewed'),
            i: () => void applyStatus(bulkTargets(), 'ignored'),
            u: () => void applyStatus(bulkTargets(), 'open'),
          }
        : {}),
      c: () => selected && void copy(selected, 'source'),
      'shift+c': () => selected && void copy(selected, 'target'),
      escape: () => {
        if (inspectorOpen) setInspectorOpen(false);
        else if (checked.size > 0) setChecked(new Set());
        gridRef.current?.focus();
      },
    },
    { enabled: tab === 'issues' && dialog === null && !ignoreTarget && !cellOpen },
  );

  const toggleSort = (key: string) => {
    const k = key as IssueSortKey;
    setSort(sort.key === k ? { key: k, direction: sort.direction === 'asc' ? 'desc' : 'asc' } : { key: k, direction: 'asc' });
  };

  const allChecked = shownFindings.length > 0 && checkedVisible.length === shownFindings.length;
  const compact = settings.tableDensity === 'compact';
  const title = review ? 'Translation' : 'QA Results';

  // A row's checkbox selects all its findings (bulk actions work on findings).
  const setRowChecked = (row: SegmentRow, value: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const f of row.findings) {
        if (value) next.add(f.id);
        else next.delete(f.id);
      }
      return next;
    });
  const selectColumn: Column<SegmentRow> = {
    id: 'select',
    header: (
      <Checkbox
        checked={allChecked}
        indeterminate={checkedVisible.length > 0 && !allChecked}
        onChange={(value) => setChecked(value ? new Set(shownFindings.map((i) => i.id)) : new Set())}
        ariaLabel="Select all visible segments"
      />
    ),
    width: '34px',
    align: 'center',
    cell: (row) => {
      const count = row.findings.filter((f) => checked.has(f.id)).length;
      return (
        <Checkbox
          checked={count > 0 && count === row.findings.length}
          indeterminate={count > 0 && count < row.findings.length}
          onChange={(value) => setRowChecked(row, value)}
          ariaLabel={`Select the findings of ${row.segment.fileName} segment ${row.segment.segmentNumber}`}
        />
      );
    },
  };
  const columns: Column<SegmentRow>[] = [
    ...(review ? [selectColumn] : []),
    {
      id: 'severity',
      header: narrow ? <span title="Severity">Sev.</span> : 'Severity',
      width: narrow ? '54px' : '98px',
      sortKey: 'severity',
      cell: (row) => <SeverityBadge severity={topSeverity(row.findings)} compact={narrow} />,
    },
    { id: 'file', header: 'File', width: 'minmax(120px, 0.9fr)', sortKey: 'file', cell: (row) => <FileName name={row.segment.fileName} /> },
    {
      id: 'segment',
      header: 'Seg.',
      width: '58px',
      sortKey: 'segment',
      align: 'end',
      headerTitle: 'Segment number in Trados',
      // Same Source: the segment ID too when it is not the number (a split segment, "12 a").
      cell: (row) => (
        <span className="num" title={`Segment ID ${row.segment.segmentId}`}>
          {row.segment.segmentNumber}
          {sameSourceOn && row.segment.segmentId !== String(row.segment.segmentNumber) && <span className="seg-id muted small">ID {row.segment.segmentId}</span>}
        </span>
      ),
    },
    ...(sameSourceOn
      ? [
          {
            id: 'repeat',
            header: 'Repeated source',
            width: '156px',
            headerTitle: 'How often the source text occurs in the project, and this translation against the most used one',
            cell: (row: SegmentRow) => {
              const o = occurrenceOf.get(row.id);
              if (!o) return null;
              const inconsistent = o.group.translations > 1;
              return (
                <span className="repeat-cell">
                  <span className={cx('small', inconsistent ? 'tone-warning-text' : 'muted')}>
                    {o.group.count} occurrences{inconsistent ? ` · ${o.group.translations} translations` : ''}
                  </span>
                  <span className={cx('related-chip', o.match !== 'same' && 'is-different')}>{repeatLabel(o.match, o.group.translations)}</span>
                </span>
              );
            },
          } satisfies Column<SegmentRow>,
        ]
      : []),
    {
      id: 'category',
      header: 'Category',
      width: '128px',
      sortKey: 'category',
      // Every category of the segment's shown findings, once each.
      cell: (row) => (
        <span className="cat-list">
          {[...new Set(row.findings.map((f) => f.categoryId))].map((id) => {
            const Icon = CATEGORY_ICONS[id];
            return (
              <span key={id} className="cat-chip" title={categoryLabel(id)}>
                <Icon size={12} aria-hidden /> {shortCategoryLabel(id)}
              </span>
            );
          })}
        </span>
      ),
    },
    {
      id: 'source',
      header: 'Source',
      width: 'minmax(140px, 1.5fr)',
      cell: (row) => <SegmentText text={row.segment.source} findings={highlightsOf(row, 'source')} showWhitespace={settings.showWhitespace} />,
    },
    {
      id: 'target',
      header: 'Translation',
      width: 'minmax(140px, 1.5fr)',
      cell: (row) => {
        const pending = pendingEdits[segmentEditKey(row.segment.fileId, row.segment.paragraphUnitId, row.segment.segmentId)];
        return pending ? (
          <span className="pending-target">
            <SegmentText text={pending.target} showWhitespace={settings.showWhitespace} />
            <span className="pending-mark">Edited · not saved in Trados</span>
          </span>
        ) : (
          <SegmentText text={row.segment.target} findings={highlightsOf(row, 'target')} showWhitespace={settings.showWhitespace} />
        );
      },
    },
    {
      id: 'issue',
      header: 'Issue',
      width: 'minmax(140px, 1.1fr)',
      sortKey: 'issue',
      cell: (row) => {
        const several = row.findings.length > 1;
        const shown = row.findings.slice(0, 4);
        return (
          <span className={cx('issue-cell', compact && 'is-compact', several && 'is-several')}>
            {shown.map((f) => (
              <span key={f.id} className="issue-msg" title={f.detail}>
                {several && <SeverityBadge severity={f.severity} compact />}
                {f.message}
                {f.addedAt && f.status === 'open' && <span className="new-chip" title="Found by the re-check after an edit">New</span>}
                {f.origin === 'ai' && <AiBadge confidence={f.aiConfidence} />}
              </span>
            ))}
            {row.findings.length > shown.length && <span className="issue-check">+{row.findings.length - shown.length} more</span>}
            {!several && !compact && row.findings[0] && <span className="issue-check">{checkLabel(row.findings[0].checkId, customRules)}</span>}
          </span>
        );
      },
    },
    ...columnOptions.filter(isShown).map((option): Column<SegmentRow> => {
      if (option.origin === 'trados')
        return {
          id: 'comments',
          header: 'Trados comments',
          width: 'minmax(120px, 0.8fr)',
          headerTitle: 'Trados comments on the segment (for Bilingual Excel files, the comment columns Trados read)',
          cell: (row: SegmentRow) => {
            const comments = [...new Set(row.findings.flatMap((f) => f.comments ?? []).concat(row.segment.comments ?? []))];
            return comments.length ? <span className="small cell-comments">{comments.join(' · ')}</span> : <span className="muted small">—</span>;
          },
        };
      const where = option.letter ? `Column ${option.letter}${option.header ? ` “${option.header}”` : ''}` : 'The QA run';
      const from = option.setting ? `Trados setting ${option.setting}` : option.origin === 'header' ? 'found by its header' : 'recorded by a run of an earlier version';
      const header = option.letter ? `${option.label} · ${option.letter}` : option.label;
      if (option.role === 'lengthLimit')
        return {
          id: `col:${option.key}`,
          header,
          width: '112px',
          align: 'end',
          headerTitle: `${where} (${from}): the row's length limit, and the translation's length now (characters, tags left out)`,
          cell: (row: SegmentRow) => {
            const value = cellValue(option, row.segment.sourceRef);
            const limit = Number(value);
            if (!value?.trim()) return <span className="muted small">—</span>;
            if (!Number.isFinite(limit) || limit <= 0) return <span className="muted small" title="Not a number of characters">{value}</span>;
            const length = [...stripTags(row.segment.target)].length;
            return (
              <span className={cx('num small', length > limit && 'tone-error-text')} title={length > limit ? `${length - limit} characters over the limit` : undefined}>
                {length} / {limit}
              </span>
            );
          },
        };
      return {
        id: `col:${option.key}`,
        header,
        width: 'minmax(110px, 0.7fr)',
        headerTitle: `${where} (${from})`,
        cell: (row: SegmentRow) => {
          const value = cellValue(option, row.segment.sourceRef);
          return value?.trim() ? <span className="small cell-comments">{value}</span> : <span className="muted small">—</span>;
        },
      };
    }),
    {
      id: 'status',
      header: 'Status',
      width: '118px',
      sortKey: 'status',
      cell: (row) => {
        // A segment whose edit was saved is reviewed; findings still or newly found in it show as open.
        if (reviewedSegments.has(row.id)) {
          const open = row.findings.filter((f) => f.status === 'open');
          const fresh = open.filter((f) => f.addedAt).length;
          return (
            <span className="status-mixed" title="Edited and saved in Fidelis">
              <StatusBadge status="reviewed" />
              {open.length > 0 && (
                <span className="tone-warning-text">
                  {open.length} open{fresh > 0 ? ` · ${fresh} new` : ''}
                </span>
              )}
            </span>
          );
        }
        if (row.findings.length === 0) return null;
        const kinds = (['open', 'reviewed', 'ignored'] as IssueStatus[]).map((s) => [s, row.findings.filter((f) => f.status === s).length] as const).filter(([, n]) => n > 0);
        // One status for all findings: its badge; mixed: how many of each.
        return kinds.length === 1 ? (
          <StatusBadge status={kinds[0][0]} byRule={row.findings.every((f) => f.ignoredByRuleId)} />
        ) : (
          <span className="status-mixed">
            {kinds.map(([s, n]) => (
              <span key={s}>
                {n} {STATUS_META[s].label.toLowerCase()}
              </span>
            ))}
          </span>
        );
      },
    },
  ];

  if (!project) {
    return (
      <div className="page">
        {!review && <PageHeader title={title} />}
        <Card>
          <NoProjectState description="Select a Trados project and run a QA check to see results." />
        </Card>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="page">
        {!review && <PageHeader title={title} subtitle={project.name} />}
        <Card>
          {issuesLoading ? (
            <div className="center-pad">
              <Spinner label="Loading results" />
            </div>
          ) : (
            <EmptyState
              icon={ListChecks}
              title="No QA results for this project yet"
              description={`Run a QA check to analyse all ${project.files.length} files of ${project.name}. Findings appear here with filters, details and review actions.`}
              actions={
                <Button variant="primary" icon={Play} kbd="F5" onClick={() => void startRun()}>
                  Run QA Check
                </Button>
              }
            />
          )}
        </Card>
      </div>
    );
  }

  const severityOptions = (['error', 'warning', 'info'] as Severity[]).map((s) => ({ value: s, label: SEVERITY_META[s].label, count: facets.severity[s] }));
  const categoryOptions = CHECK_CATALOG.filter((c) => issues.some((i) => i.categoryId === c.id)).map((c) => ({ value: c.id, label: c.label, count: facets.category.get(c.id) ?? 0 }));
  // Every file of the project, with or without findings (a run on selected files did not read the others).
  const fileOptions = (project?.files.length ? project.files.map((f) => ({ id: f.id, name: f.name })) : run.files.map((f) => ({ id: f.fileId, name: f.fileName }))).map((f) => ({ value: f.id, label: splitFileName(f.name).head, hint: f.name, count: facets.file.get(f.id) ?? 0 }));
  // The status column shows a reviewed segment without findings too ("All segments").
  const SEGMENT_ROW_EMPTY = new Set(['select', 'severity', 'category']);
  const noFindings = (row: SegmentRow) => row.findings.length === 0;
  // A segment without a shown finding says why: none found, not checked by the run, or its findings hidden by the filters.
  const withoutFindings = (row: SegmentRow) => {
    const state = rowState(row);
    if (state === 'unscanned')
      return (
        <span className="related-chip" title="The QA run did not check this segment: its file was not in the run (or could not be read), or the segment is outside the QA scope of the profile (status, locked, matches, repetitions).">
          Not scanned
        </span>
      );
    return state === 'findings' ? <span className="muted small" title="Its findings are hidden by the status, severity, category or origin filter.">Findings hidden by the filters</span> : <span className="muted small">No findings</span>;
  };
  const shownColumns: Column<SegmentRow>[] = columns.map((c) =>
    c.id === 'issue' ? { ...c, cell: (row, index) => (noFindings(row) ? withoutFindings(row) : c.cell(row, index)) } : SEGMENT_ROW_EMPTY.has(c.id) ? { ...c, cell: (row, index) => (noFindings(row) ? null : c.cell(row, index)) } : c,
  );
  const lookupSegment: LookupSegment | null = (() => {
    const file = selected && project?.files.find((f) => f.id === selected.fileId);
    return selected && file ? { file, paragraphUnitId: selected.paragraphUnitId, segmentId: selected.segmentId, source: selected.source, target: selected.target, lookupSource: selected.lookupSource, lookupTarget: selected.lookupTarget, sourceLanguage: run.sourceLanguage, targetLanguage: selected.targetLanguage } : null;
  })();
  // The full cell needs a file translated from Excel (Trados recorded its cells; the workbook adds its columns) or a workbook checked directly.
  const cellFile = lookupSegment?.file;
  const fromExcel = cellFile && (cellFile.readMode === 'workbook' || Boolean(cellFile.sourceWorkbook) || /excel/i.test(cellFile.fileType ?? '') || /\.xls[xm]?(\.sdlxliff)?$/i.test(cellFile.name));
  const cellUnsupported = !services.documents.getExcelCell
    ? 'Demo data has no Excel workbooks.'
    : !cellFile
      ? 'Select a segment to see its Excel cell.'
      : !fromExcel
        ? 'Not available: this file was not translated from an Excel workbook.'
        : null;
  const cellAt = selected?.sourceRef;
  const cellPart = cellUnsupported ? `No Excel cell: ${cellUnsupported}` : cellAt?.sourceCell ? `Excel cell ${cellAt.sourceCell}${cellAt.targetCell ? ` → ${cellAt.targetCell}` : ''} with all its segments` : 'The segment’s whole Excel cell';
  const cellNote = lookupSegment ? `Everything about the segment in one place: ${cellPart}; the segments around it; TM matches and terms; the row’s columns, comments and length limit; the QA findings of the cell; an AI explanation on request. Read-only.` : 'Select a segment to see its translation context.';
  // The tooltip sits on a wrapper: a disabled button gets no hover.
  const cellButton = (
    <span className="cell-open" title={cellNote}>
      <Button variant="secondary" icon={TableProperties} onClick={() => setCellOpen(true)} disabled={!lookupSegment} aria-describedby="cell-open-note">
        Translation context
      </Button>
      <span id="cell-open-note" className="sr-only">
        {cellNote}
      </span>
    </span>
  );
  const hasAi = issues.some((i) => i.origin === 'ai');
  const statusValue: IssueStatus | 'all' = filters.statuses.length === 1 ? filters.statuses[0] : 'all';
  const statusTotal = facets.status.open + facets.status.reviewed + facets.status.ignored;
  const corrected = summarizeCorrections(run, project?.files ?? []);

  // Every filter of the table: in the bar when the user shows it there, in the Filters menu either way.
  const filterControls: FilterControl[] = [
    {
      id: 'qaStatus',
      active: segmentQa !== defaultQa,
      control: (
        <Select<SegmentQaFilter>
          value={segmentQa}
          onChange={setSegmentQa}
          aria-label="Segment QA status"
          options={(['all', 'findings', 'clean'] as const).map((value) => ({
            value,
            label: QA_LABEL[value],
            meta: segmentCounts ? (
              <span className="num" title={value === 'all' && segmentCounts.unscanned > 0 ? `${formatNumber(segmentCounts.unscanned)} not scanned` : undefined}>
                {formatNumber(segmentCounts[value])}
              </span>
            ) : undefined,
          }))}
        />
      ),
    },
    {
      id: 'sameSource',
      active: sameSourceOn,
      control: (
        <button
          type="button"
          className={cx('filter-trigger', sameSourceOn && 'is-active')}
          aria-pressed={sameSourceOn}
          onClick={toggleSameSource}
          title={sameSourceOn ? 'Show the segments as before' : 'Every segment whose source text occurs more than once in the project, grouped by source text'}
        >
          <Repeat size={14} aria-hidden /> Same source
        </button>
      ),
    },
    {
      id: 'status',
      active: filters.statuses.length > 0,
      control: (
        <SegmentedControl<IssueStatus | 'all'>
          value={statusValue}
          onChange={(value) => setFilters({ statuses: value === 'all' ? [] : [value] })}
          ariaLabel="Issue status"
          size="sm"
          options={[
            { value: 'all', label: 'All', count: statusTotal },
            { value: 'open', label: 'Open', count: facets.status.open },
            { value: 'reviewed', label: 'Reviewed', count: facets.status.reviewed },
            { value: 'ignored', label: 'Ignored', count: facets.status.ignored },
          ]}
        />
      ),
    },
    { id: 'severity', active: filters.severities.length > 0, control: <FilterDropdown label="Severity" options={severityOptions} selected={filters.severities} onChange={(severities) => setFilters({ severities })} width={220} /> },
    { id: 'category', active: filters.categories.length > 0, control: <FilterDropdown label="Category" options={categoryOptions} selected={filters.categories} onChange={(categories) => setFilters({ categories: categories as QaCategoryId[] })} width={260} /> },
    ...[{ id: 'file' as const, active: filters.fileIds.length > 0, control: <FilterDropdown label="File" options={fileOptions} selected={filters.fileIds} onChange={(fileIds) => setFilters({ fileIds })} searchable width={380} /> }],
    ...(hasAi || filters.origins.length > 0
      ? [
          {
            id: 'origin' as const,
            active: filters.origins.length > 0,
            control: (
              <FilterDropdown
                label="Origin"
                options={[
                  { value: 'rule', label: 'Rule-based', count: facets.origin.rule },
                  { value: 'ai', label: 'AI review', count: facets.origin.ai },
                ]}
                selected={filters.origins}
                onChange={(origins) => setFilters({ origins })}
                width={220}
              />
            ),
          },
        ]
      : []),
    {
      id: 'segment',
      active: Boolean(filters.segment.trim()),
      control: <TextInput value={filters.segment} onChange={(e) => setFilters({ segment: e.target.value })} placeholder="Segment # or 1, 4, 10-80" className="segment-filter" aria-label="Segment numbers or ranges, separated by commas" />,
    },
  ];
  const inBar = (ids: FilterId[]) => filterControls.filter((c) => ids.includes(c.id) && filterBar.visible.has(c.id)).map((c) => <span key={c.id} className="toolbar-filter">{c.control}</span>);
  const activeCount = activeFilterCount + (sameSourceOn ? 1 : 0) + (segmentQa !== defaultQa ? 1 : 0);

  return (
    <div className="page page-results">
      {/* Translation has no header: Run QA stays in the top bar and on F5. */}
      {!review && (
        <PageHeader
          title={title}
          subtitle={
            <>
              {run.projectName} · {run.sourceLanguage} → {run.targetLanguages.join(', ')} · profile “{run.profileName}”{run.aiAssisted ? ' · AI-assisted' : ''}
              {run.fileScope ? ` · ${run.files.length} of ${run.fileScope.total} files (selected)` : ''}
            </>
          }
          actions={
            <>
              <Select
                value={run.id}
                onChange={(id) => void openRun(id)}
                aria-label="QA run"
                className="run-select"
                options={projectRuns.map((r) => ({ value: r.id, label: `Run #${r.number} · ${formatRelativeDay(r.completedAt)} · ${formatNumber(r.summary.totalIssues)} issues${r.fileScope ? ` · ${r.files.length} of ${r.fileScope.total} files` : ''}` }))}
              />
              <Button variant="secondary" icon={FileChartColumn} onClick={() => navigate('reports')}>
                Export
              </Button>
              <Button
                variant="primary"
                icon={Play}
                kbd={run.fileScope ? undefined : 'F5'}
                onClick={() => void startRun(run.fileScope ? { fileIds: run.files.map((f) => f.fileId) } : undefined)}
                title={run.fileScope ? `Check the same ${run.files.length} files again (F5 checks every file)` : undefined}
              >
                {run.fileScope ? `Re-run QA (${run.files.length} files)` : 'Re-run QA'}
              </Button>
            </>
          }
        />
      )}

      {!review && (
        <div className="kpi-row kpi-row-results">
          <KpiTile label="Files checked" value={run.summary.filesChecked} icon={Files} sublabel={`${run.files.filter((f) => f.status === 'failed').length} with errors`} />
          <KpiTile label="Segments checked" value={run.summary.segmentsChecked} icon={Rows3} sublabel={`${formatNumber(run.summary.wordsChecked)} words`} />
          <KpiTile label="Total issues" value={run.summary.totalIssues} icon={ListChecks} sublabel={`${formatNumber(statuses.open)} open · ${formatNumber(statuses.reviewed)} reviewed`} onClick={() => setFilters({ severities: [] })} title="Show all severities" />
          <KpiTile label="Critical issues" value={run.summary.errors} icon={OctagonAlert} tone="error" sublabel="Error severity" onClick={() => setFilters({ severities: filters.severities.length === 1 && filters.severities[0] === 'error' ? [] : ['error'] })} active={filters.severities.length === 1 && filters.severities[0] === 'error'} />
          <KpiTile label="Warnings" value={run.summary.warnings} icon={TriangleAlert} tone="warning" sublabel={`${formatNumber(run.summary.infos)} info`} onClick={() => setFilters({ severities: filters.severities.length === 1 && filters.severities[0] === 'warning' ? [] : ['warning'] })} active={filters.severities.length === 1 && filters.severities[0] === 'warning'} />
          <KpiTile label="Passed checks" value={`${run.summary.checksPassed} / ${run.summary.checksRun}`} icon={ShieldCheck} tone="success" sublabel="View all checks" onClick={() => setTab('checks')} active={tab === 'checks'} />
          <KpiTile label="QA duration" value={formatDuration(run.summary.durationMs)} icon={Clock} sublabel={formatRelativeDay(run.completedAt)} />
          <KpiTile
            label="Corrected"
            value={corrected.segments}
            icon={PencilLine}
            tone={corrected.segments > 0 ? 'success' : undefined}
            sublabel={corrected.segments > 0 ? `${formatNumber(corrected.files.length)} file${corrected.files.length === 1 ? '' : 's'} · ${formatNumber(corrected.findingsResolved)} resolved` : 'No corrections yet'}
            title="Segments corrected in Fidelis after this run (edits and Fix with AI)"
          />
        </div>
      )}

      <CorrectionsPanel run={run} />

      {!review && (
        <div className="results-tabs">
          <SegmentedControl<Tab>
            value={tab}
            onChange={setTab}
            ariaLabel="Results view"
            options={[
              { value: 'issues', label: 'Issues', count: run.summary.totalIssues + run.summary.ignoredByRules },
              { value: 'checks', label: 'Checks summary', count: run.summary.checksRun },
            ]}
          />
          {run.summary.ignoredByRules > 0 && (
            <span className="muted small">
              <EyeOff size={12} className="inline-icon" aria-hidden /> {run.summary.ignoredByRules} finding{run.summary.ignoredByRules === 1 ? '' : 's'} suppressed by ignore rules
            </span>
          )}
        </div>
      )}

      {tab === 'checks' && !review ? (
        <ChecksSummary
          onSelect={(checkId) => {
            setFilters({ checkIds: [checkId] });
            setTab('issues');
          }}
        />
      ) : (
        <>
          {review && project && (
            <ResourcePanels
              project={project}
              segment={lookupSegment}
              onOpenEditor={
                inspected
                  ? () => {
                      setInspectorOpen(true);
                      setEditRequested(true);
                      return true;
                    }
                  : undefined
              }
            />
          )}
          <div className="results-toolbar is-bar">
            {inBar(['qaStatus', 'sameSource', 'status'])}
            <SearchInput ref={searchRef} value={filters.search} onChange={(search) => setFilters({ search })} placeholder="Search source, translation, issue or file" kbd="Ctrl+F" className="results-search" />
            {inBar(['severity', 'category', 'file', 'origin', 'segment'])}
            <FiltersMenu
              controls={filterControls}
              visible={filterBar.visible}
              onShow={filterBar.show}
              onDefaultBar={filterBar.reset}
              activeCount={activeCount}
              onReset={clearFilters}
              extra={
                <div className="column-toggles" role="group" aria-label="Optional columns">
                  <span className="filter-menu-label">Columns</span>
                  {columnOptions.map((option) => (
                    <Checkbox
                      key={option.key}
                      label={option.letter ? `${option.label} (${option.letter})` : option.label}
                      checked={isShown(option)}
                      onChange={(on) => setExtraColumn(option, on)}
                    />
                  ))}
                  <span className="column-source muted small">
                    {!services.external
                      ? 'Demo data has no Trados file type settings.'
                      : projectExcel === undefined
                        ? 'Reading the project’s Bilingual Excel settings…'
                        : projectExcel
                          ? `Bilingual Excel settings of ${project.name}: ${describeColumns(projectExcel.columns) || 'no column letters'}`
                          : `${project.name} has no Bilingual Excel file type settings: Trados comments${columnOptions.length > 1 ? ' and the columns the run found by their header' : ''}.`}
                  </span>
                </div>
              }
            />
            {cellButton}
          </div>

          {(activeCount > 0 || checkedVisible.length > 0 || segmentQa !== 'findings') && (
            <div className="results-subbar">
              {checkedVisible.length > 0 ? (
                <div className="bulk-bar">
                  <strong className="num">{checkedVisible.length}</strong> selected
                  <Button size="sm" variant="secondary" icon={CircleCheck} onClick={() => void applyStatus(checkedVisible, 'reviewed')}>
                    Mark reviewed
                  </Button>
                  <Button size="sm" variant="secondary" icon={EyeOff} onClick={() => void applyStatus(checkedVisible, 'ignored')}>
                    Ignore
                  </Button>
                  <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => void applyStatus(checkedVisible, 'open')}>
                    Reopen
                  </Button>
                  {services.documents.canEdit && (
                    <Popover
                      width={220}
                      trigger={({ open, toggle }) => (
                        <Button size="sm" variant="secondary" icon={BadgeCheck} iconRight={ChevronDown} onClick={toggle} aria-haspopup="menu" aria-expanded={open} title="Set the Trados status of the selected findings' segments">
                          Set segment status
                        </Button>
                      )}
                    >
                      {(close) => (
                        <MenuList
                          onClose={close}
                          items={(Object.keys(CONFIRMATION_LABELS) as SegmentConfirmationLevel[]).map((level) => ({
                            label: CONFIRMATION_LABELS[level],
                            onSelect: () => void setSegmentStatus(checkedVisible, level).then((done) => done && setChecked(new Set())),
                          }))}
                        />
                      )}
                    </Popover>
                  )}
                  {canFixWithAi && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Sparkles}
                      loading={aiFixing}
                      onClick={() => void fixWithAi(checkedVisible).then((changes) => changes.length > 0 && setChecked(new Set()))}
                      title="Ask the AI model for a corrected translation of each selected finding's segment and write it to Trados"
                    >
                      Fix with AI
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={X} onClick={() => setChecked(new Set())}>
                    Clear selection
                  </Button>
                </div>
              ) : (
                <div className="filter-chips">
                  {sameSourceOn && <FilterChip label="Same source: repeated source texts" onRemove={leaveSameSource} />}
                  {segmentQa !== defaultQa && <FilterChip label={`QA status: ${QA_LABEL[segmentQa]}`} onRemove={() => setSegmentQa(defaultQa)} />}
                  {filters.checkIds.map((id) => (
                    <FilterChip key={id} label={`Check: ${checkLabel(id, customRules)}`} onRemove={() => setFilters({ checkIds: filters.checkIds.filter((c) => c !== id) })} />
                  ))}
                  {filters.severities.length > 0 && <FilterChip label={`Severity: ${filters.severities.map((s) => SEVERITY_META[s].label).join(', ')}`} onRemove={() => setFilters({ severities: [] })} />}
                  {filters.categories.length > 0 && <FilterChip label={`Category: ${filters.categories.map(categoryLabel).join(', ')}`} onRemove={() => setFilters({ categories: [] })} />}
                  {filters.fileIds.length > 0 && (
                    <FilterChip
                      label={`File: ${filters.fileIds.length === 1 ? splitFileName(run.files.find((f) => f.fileId === filters.fileIds[0])?.fileName ?? '').head : `${filters.fileIds.length} files`}`}
                      onRemove={() => {
                        setFilters({ fileIds: [] });
                      }}
                    />
                  )}
                  {filters.statuses.length > 0 && <FilterChip label={`Status: ${filters.statuses.join(', ')}`} onRemove={() => setFilters({ statuses: [] })} />}
                  {filters.origins.length > 0 && <FilterChip label={`Origin: ${filters.origins.map((o) => (o === 'ai' ? 'AI' : 'Rules')).join(', ')}`} onRemove={() => setFilters({ origins: [] })} />}
                  {filters.segment.trim() && <FilterChip label={`Segment: ${filters.segment}`} onRemove={() => setFilters({ segment: '' })} />}
                  {filters.search.trim() && <FilterChip label={`Search: “${filters.search}”`} onRemove={() => setFilters({ search: '' })} />}
                  <button type="button" className="link-btn" onClick={clearFilters}>
                    Clear all filters
                  </button>
                </div>
              )}
              {sameSourceOn ? (
                <span className="results-count muted">
                  {occurrences && sameSourceSummary ? (
                    <>
                      {rows.length < occurrences.length && (
                        <>
                          Showing <strong className="num">{formatNumber(rows.length)}</strong> of{' '}
                        </>
                      )}
                      <strong className="num">{formatNumber(occurrences.length)}</strong> segment{occurrences.length === 1 ? '' : 's'} with <strong className="num">{formatNumber(sameSourceSummary.groups)}</strong> repeated source text
                      {sameSourceSummary.groups === 1 ? '' : 's'} in <span className="num">{formatNumber(sameSourceSummary.files)}</span> file{sameSourceSummary.files === 1 ? '' : 's'}
                      {sameSourceSummary.inconsistent > 0 && (
                        <span className="tone-warning-text">
                          {' '}
                          · {formatNumber(sameSourceSummary.inconsistent)} translated differently
                        </span>
                      )}
                      <ReadFailures failed={projectSegments.failed} />
                    </>
                  ) : (
                    `Reading the files: ${formatNumber(projectSegments.loaded)} of ${formatNumber(projectSegments.total)}`
                  )}
                </span>
              ) : segmentQa !== 'findings' ? (
                <span className="results-count muted">
                  {listed.files && segmentCounts ? (
                    <>
                      Showing <strong className="num">{formatNumber(rows.length)}</strong> of <span className="num">{formatNumber(segmentCounts.all)}</span> segment{segmentCounts.all === 1 ? '' : 's'} in{' '}
                      <span className="num">{formatNumber(listFiles.length)}</span> file{listFiles.length === 1 ? '' : 's'} · <span className="num">{formatNumber(segmentCounts.findings)}</span> with QA findings ·{' '}
                      <span className="num">{formatNumber(segmentCounts.clean)}</span> without
                      {segmentCounts.unscanned > 0 && (
                        <>
                          {' '}
                          · <span className="num">{formatNumber(segmentCounts.unscanned)}</span> not scanned
                        </>
                      )}
                      <ReadFailures failed={listed.failed} />
                    </>
                  ) : (
                    `Reading the files: ${formatNumber(listed.loaded)} of ${formatNumber(listed.total)}${segmentQa === 'all' ? ' · the segments with findings meanwhile' : ''}`
                  )}
                </span>
              ) : (
                <span className="results-count muted">
                  Showing <strong className="num">{formatNumber(shownFindings.length)}</strong> of <span className="num">{formatNumber(issues.length)}</span> findings, in{' '}
                  <strong className="num">{formatNumber(segmentsWithFindings)}</strong> segment{segmentsWithFindings === 1 ? '' : 's'}
                </span>
              )}
            </div>
          )}

          <AiFixBanner />

          <div className={cx('results-split', review && inspectorOpen && inspected && 'has-inspector')} ref={splitRef} style={panel.style}>
            <div className="results-table card" ref={tableRef}>
              {issuesLoading || waiting ? (
                <div className="center-pad">
                  <Spinner label={issuesLoading || !reading ? 'Loading issues' : `Reading the project files (${reading.loaded} of ${reading.total})`} />
                </div>
              ) : (
                <DataTable
                  rows={rows}
                  columns={shownColumns}
                  rowKey={(row) => row.id}
                  rowHeight={compact ? 38 : 60}
                  className={compact ? 'is-compact' : undefined}
                  ariaLabel="QA findings by segment"
                  gridRef={gridRef}
                  selectedKey={selectedRow?.id ?? null}
                  onSelect={(row) => {
                    // The row already selected keeps the finding chosen in the details.
                    if (row.id !== selectedRow?.id) selectIssue(firstOf(row));
                  }}
                  onActivate={(row) => {
                    if (review) {
                      if (row.id !== selectedRow?.id) selectIssue(firstOf(row));
                      setInspectorOpen(true);
                    } else openInTranslation(row.id === selectedRow?.id && selectedIssueId ? selectedIssueId : firstOf(row));
                  }}
                  sort={sort}
                  onSort={toggleSort}
                  rowClassName={(row) => {
                    // Same Source: every other group shaded, groups translated differently marked.
                    const group = occurrenceOf.get(row.id)?.group;
                    return cx(
                      row.findings.length > 0 && row.findings.every((f) => f.status === 'ignored') && 'is-dimmed',
                      row.findings.length > 0 && row.findings.every((f) => f.status === 'reviewed') && 'is-reviewed',
                      group && group.order % 2 === 1 && 'is-group-alt',
                      group && group.translations > 1 && 'is-inconsistent',
                    );
                  }}
                  onKeyDown={(event, row) => {
                    if (!review) return false;
                    if (event.key === ' ' && row) {
                      event.preventDefault();
                      setRowChecked(row, !row.findings.every((f) => checked.has(f.id)));
                      return true;
                    }
                    if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      setChecked(new Set(shownFindings.map((i) => i.id)));
                      return true;
                    }
                    return false;
                  }}
                  empty={
                    sameSourceOn && occurrences?.length ? (
                      <EmptyState
                        compact
                        icon={Repeat}
                        title="No repeated source matches the current filters"
                        description={`The QA status, file, segment, status, severity or category filter hides all ${occurrences.length} segments with a repeated source text.`}
                        actions={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}
                      />
                    ) : sameSourceOn ? (
                      <EmptyState
                        compact
                        icon={Repeat}
                        title="No source text occurs more than once"
                        description="Every source text of the project is unique in its target language. Numbers, symbols and tags alone are not compared."
                        actions={<Button variant="secondary" size="sm" onClick={leaveSameSource}>Leave Same source</Button>}
                      />
                    ) : segmentQa === 'clean' ? (
                      <EmptyState
                        compact
                        icon={ListChecks}
                        title={segmentCounts?.clean === 0 ? 'No checked segment is without QA findings' : 'No segments match the current filters'}
                        description={
                          segmentCounts?.clean === 0
                            ? segmentCounts.unscanned > 0
                              ? `${formatNumber(segmentCounts.unscanned)} segment${segmentCounts.unscanned === 1 ? ' was' : 's were'} not scanned (not in the run, or outside the QA scope): run QA on them to know.`
                              : 'Every checked segment of these files has QA findings.'
                            : 'The search or the segment numbers leave none of them.'
                        }
                        actions={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}
                      />
                    ) : segmentQa === 'all' ? (
                      <EmptyState
                        compact
                        icon={ListChecks}
                        title="No segments match the current filters"
                        description={filters.search.trim() || filters.segment.trim() ? 'The search or the segment numbers leave no segment of these files.' : 'These files have no segments to list.'}
                        actions={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}
                      />
                    ) : (
                      <EmptyState
                        compact
                        icon={ListChecks}
                        title={issues.length === 0 ? 'No issues found' : 'No issues match the current filters'}
                        description={issues.length === 0 ? 'Every enabled check passed for this run.' : 'Adjust or clear the filters to see more issues.'}
                        actions={issues.length > 0 ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
                      />
                    )
                  }
                />
              )}
              {review && !inspectorOpen && inspected && (
                <button type="button" className="inspector-reopen" onClick={() => setInspectorOpen(true)}>
                  Show details <kbd className="kbd">Enter</kbd>
                </button>
              )}
              {!review && selected && (
                <p className="results-hint muted small">
                  To review or fix a finding, press <kbd className="kbd">Enter</kbd> or double-click it: it opens in Translation.
                </p>
              )}
            </div>
            {review && inspectorOpen && inspected && <SplitHandle containerRef={splitRef} width={panel.width} onChange={panel.setWidth} />}
            {review && inspectorOpen && inspected && (
              <IssueInspector
                issue={inspected}
                segmentFindings={selectedRow?.findings ?? [inspected]}
                onSelectFinding={selectIssue}
                position={selectedIndex + 1}
                total={rows.length}
                filePath={filePaths.get(inspected.fileId)}
                sourceLanguage={run.sourceLanguage}
                onClose={() => {
                  setInspectorOpen(false);
                  gridRef.current?.focus();
                }}
                onPrev={() => selectAt(selectedIndex - 1)}
                onNext={() => selectAt(selectedIndex + 1)}
                onStatus={(status) => selectedFinding && void applyStatus([selectedFinding], status)}
                onAddIgnoreRule={() => selectedFinding && setIgnoreTarget(selectedFinding)}
                onCopy={(what) => void copy(inspected, what)}
                editRequested={editRequested}
                onEditStarted={() => setEditRequested(false)}
                onOpenRelated={openRelated}
              />
            )}
          </div>
        </>
      )}

      {ignoreTarget && <IgnoreRuleDialog issue={ignoreTarget} projectId={run.projectId} projectName={run.projectName} onClose={() => setIgnoreTarget(null)} />}
      {cellOpen && project && lookupSegment && (
        <ExcelCellDialog
          project={project}
          segment={lookupSegment}
          onClose={() => setCellOpen(false)}
          onPrev={selectedIndex > 0 ? () => selectAt(selectedIndex - 1) : undefined}
          onNext={selectedIndex >= 0 && selectedIndex < rows.length - 1 ? () => selectAt(selectedIndex + 1) : undefined}
          cellUnsupported={cellUnsupported}
          onSelectSegment={(paragraphUnitId, segmentId) => {
            const row = rows.find((r) => r.segment.fileId === lookupSegment.file.id && r.segment.paragraphUnitId === paragraphUnitId && r.segment.segmentId === segmentId);
            if (!row) return false;
            selectIssue(firstOf(row));
            return true;
          }}
        />
      )}
    </div>
  );
}

/** Files whose segments could not be read (Same Source, Files without QA findings): how many, each reason on hover. */
function ReadFailures({ failed }: { failed: { file: ProjectFile; error: string }[] }) {
  if (failed.length === 0) return null;
  return (
    <span className="tone-warning-text" title={failed.map((f) => `${f.file.name}: ${f.error}`).join('\n')}>
      {' '}
      · {failed.length} file{failed.length === 1 ? '' : 's'} could not be read
    </span>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="filter-chip">
      <span className="truncate">{label}</span>
      <button type="button" aria-label={`Remove filter ${label}`} onClick={onRemove}>
        <X size={12} />
      </button>
    </span>
  );
}

function ChecksSummary({ onSelect }: { onSelect: (checkId: string) => void }) {
  const run = useCurrentRun();
  const issues = useAppStore((s) => s.issues);
  const openByCheck = useMemo(() => {
    const map = new Map<string, number>();
    for (const issue of issues) if (issue.status === 'open') map.set(issue.checkId, (map.get(issue.checkId) ?? 0) + 1);
    return map;
  }, [issues]);
  if (!run) return null;
  const order = new Map(CHECK_CATALOG.map((c, i) => [c.id, i]));
  const checks = [...run.checks].sort((a, b) => (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0));
  return (
    <Card padded={false} className="checks-card">
      <div className="checks-summary-head">
        <span>
          <strong className="num">{run.summary.checksPassed}</strong> of <span className="num">{run.summary.checksRun}</span> checks passed without findings. Select a check to see its issues.
        </span>
      </div>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Check</th>
              <th>Category</th>
              <th>Severity</th>
              <th className="num">Issues</th>
              <th className="num">Open</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => {
              const Icon = CATEGORY_ICONS[check.categoryId];
              return (
                <tr key={check.checkId} className={cx(check.issues > 0 && 'is-clickable')} onClick={() => check.issues > 0 && onSelect(check.checkId)}>
                  <td>{check.label}</td>
                  <td>
                    <span className="cat-cell">
                      <Icon size={13} aria-hidden /> {categoryLabel(check.categoryId)}
                    </span>
                  </td>
                  <td>
                    <SeverityBadge severity={check.severity} />
                  </td>
                  <td className="num">{formatNumber(check.issues)}</td>
                  <td className="num">{formatNumber(openByCheck.get(check.checkId) ?? 0)}</td>
                  <td>
                    {check.passed ? (
                      <span className="file-status file-status-passed">
                        <CircleCheck size={13} aria-hidden /> Passed
                      </span>
                    ) : (
                      <span className={cx('file-status', check.severity === 'error' ? 'file-status-failed' : check.severity === 'warning' ? 'file-status-warnings' : 'file-status-info')}>
                        {(() => {
                          const SevIcon = SEVERITY_META[check.severity].icon;
                          return <SevIcon size={13} aria-hidden />;
                        })()}{' '}
                        {formatNumber(check.issues)} found
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
