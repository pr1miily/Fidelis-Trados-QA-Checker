import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChartLine, CircleCheck, Download, FileText, Files, FolderOpen, Info, ListChecks, Play, RotateCcw, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { QaCategoryId, QaRun, Severity } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatDateTime, formatNumber } from '../../lib/format';
import { categoryLabel } from '../../qa/checkCatalog';
import { checkLabel } from '../../qa/configuration';
import { CLASS_LABEL } from '../../qa/history';
import {
  EMPTY_ANALYTICS_FILTER,
  MIN_FILE_SEGMENTS,
  MIN_SCANS_FOR_HOTSPOT,
  MIN_SEGMENTS,
  SEVERITY_ORDER,
  STATE_LABEL,
  TREND_CHANGE,
  analyze,
  breakdown,
  findingState,
  hotspots,
  localDay,
  pairOf,
  summarize,
  type Dimension,
  type EventClass,
  type FindingRef,
  type HotspotArea,
  type HotspotLabel,
  type Period,
  type Snapshot,
  type Trend,
  type TrendBucket,
} from '../../qa/analytics';
import { DIRECTION_LABEL, QA_LIMITS, analyticsHtml, analyticsTables, filterLabel, rangeLabel, type AnalyticsLabels } from '../../qa/analyticsReport';
import { REPORT_STYLE, tablesToXlsx } from '../../qa/reportFormatters';
import { toCsv } from '../../qa/termExchange';
import { APP_NAME } from '../../config/app';
import { useAppStore } from '../../state/appStore';
import { loadHistory, useHistoryOf, useProjectHistory } from '../../state/historyStore';
import { analyticsFilter, useAnalyticsStore, type AnalyticsRange, type AnalyticsTab, type BreakdownBy, type Drill } from '../../state/analyticsStore';
import { SEVERITY_META, SeverityBadge } from '../../components/Badges';
import { Button } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { BarList, KpiTile, SeverityBar } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { FilterDropdown } from '../../components/FilterDropdown';
import { SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState, PageHeader } from '../../components/Layout';
import { NoProjectState } from '../../components/NoProjectState';
import { MenuList, Popover } from '../../components/Popover';
import { RiskPanel } from './RiskPanel';
import { ReadinessPanel } from './ReadinessPanel';

const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: 'all', label: 'All runs kept' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'custom', label: 'Custom range' },
];
const DIMENSIONS: { value: BreakdownBy; label: string }[] = [
  { value: 'project', label: 'Project' },
  { value: 'run', label: 'Delivery' },
  { value: 'pair', label: 'Language pair' },
  { value: 'file', label: 'File' },
  { value: 'sheet', label: 'Worksheet' },
  { value: 'category', label: 'Category' },
  { value: 'check', label: 'Rule' },
  { value: 'severity', label: 'Severity' },
  { value: 'state', label: 'Status' },
];
const AREAS: { value: HotspotArea; label: string; column: string }[] = [
  { value: 'file', label: 'Files', column: 'File' },
  { value: 'pair', label: 'Language pairs', column: 'Language pair' },
  { value: 'category', label: 'Categories', column: 'Category' },
  { value: 'rule', label: 'Rules', column: 'Rule' },
];
const HOTSPOT_LABEL: Record<HotspotLabel, { label: string; title: string }> = {
  frequent: {
    label: 'Frequent',
    title: 'Findings in at least 3 of every 4 runs that checked it (3 findings or more)',
  },
  repeated: {
    label: 'Repeated',
    title: '3 findings or more found by two runs of the range or more',
  },
  errors: {
    label: 'Errors',
    title: '3 errors or more, at least 30% of its findings',
  },
  deteriorating: {
    label: 'Deteriorating',
    title: 'At least 25% more findings per 1,000 segments in the last period than in the first (3 more or more), the two periods comparable',
  },
  unresolved: {
    label: 'Unresolved',
    title: '3 findings or more still found at the end of the range by two scans in a row or more',
  },
};
const EVENT_LABEL: Record<EventClass, string> = {
  ...CLASS_LABEL,
  goneWhileIgnored: 'Gone while ignored',
};
const DIRECTION_TONE = {
  improving: 'is-resolved',
  declining: 'is-new',
  stable: 'is-persisting',
  notComparable: 'is-muted',
} as const;
const refKey = (r: FindingRef) => `${r.run.id}:${r.issue.id}`;
const per = (value?: number) => (value === undefined ? '—' : value.toFixed(value < 10 ? 2 : 1));
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(part === whole || part === 0 ? 0 : 1)}%` : '—');
const clean = (s: Snapshot) => s.segments - s.affectedSegments;
const runCount = (rows: { ref: FindingRef }[]) => new Set(rows.map((x) => x.ref.run.id)).size;

interface ProjectRow {
  id: string;
  name: string;
  path: string;
  runs: number;
  overview: Snapshot;
}

/**
 * Translation quality analytics, from the QA history kept: overview, trends over periods, breakdowns (by project too),
 * resolution performance, hotspots, and the findings behind every figure. It measures QA results, not linguistic
 * quality, and says so. Read only.
 */
export function AnalyticsScreen() {
  const project = useAppStore((s) => s.project);
  const runsAll = useAppStore((s) => s.runs);
  const customRules = useAppStore((s) => s.config.customRules);
  const startRun = useAppStore((s) => s.startRun);
  const openRun = useAppStore((s) => s.openRun);
  const openProject = useAppStore((s) => s.openProject);
  const showInTranslation = useAppStore((s) => s.openInTranslation);
  const showIssues = useAppStore((s) => s.showIssues);
  const appCurrentRunId = useAppStore((s) => s.currentRunId);
  const toast = useAppStore((s) => s.toast);
  const view = useAnalyticsStore();
  const isOpenProject = !view.projectId || view.projectId === project?.id;
  const { history, progress, error } = useHistoryOf(isOpenProject ? null : view.projectId);
  const openHistory = useProjectHistory().history;

  // Every project with completed runs kept: the Project choice and the project breakdown.
  const projects = useMemo(() => {
    const map = new Map<string, { id: string; name: string; path: string; runs: QaRun[] }>();
    for (const r of runsAll) {
      if (r.status !== 'completed') continue;
      const p = map.get(r.projectId) ?? {
        id: r.projectId,
        name: r.projectName,
        path: r.projectFilePath,
        runs: [],
      };
      p.runs.push(r);
      map.set(r.projectId, p);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [runsAll]);
  const analysed = isOpenProject
    ? project
      ? {
          id: project.id,
          name: project.name,
          path: projects.find((p) => p.id === project.id)?.path ?? '',
        }
      : null
    : (projects.find((p) => p.id === view.projectId) ?? null);

  const filter = useMemo(() => analyticsFilter(view), [view]);
  const projectFiles = useMemo(
    () =>
      isOpenProject
        ? (project?.files ?? []).map((f) => ({
            id: f.id,
            name: f.name,
            targetLanguage: f.targetLanguage,
          }))
        : undefined,
    [project, isOpenProject],
  );
  const analytics = useMemo(() => (history ? analyze(history, filter, view.period, projectFiles) : null), [history, filter, view.period, projectFiles]);

  // Names and filter choices from every run kept, so a filter does not vanish with the range.
  const names = useMemo(() => {
    const files = new Map<string, { name: string; language: string }>();
    const pairs = new Set<string>();
    const categories = new Set<QaCategoryId>();
    for (const run of history?.runs ?? []) {
      for (const f of run.files) {
        const key = history!.keyOf(run.id, f.fileId);
        if (key) files.set(key, { name: f.fileName, language: f.targetLanguage });
        pairs.add(pairOf(run.sourceLanguage, f.targetLanguage));
      }
      for (const c of run.checks) categories.add(c.categoryId);
    }
    return { files, pairs: [...pairs].sort(), categories: [...categories] };
  }, [history]);
  const labels: AnalyticsLabels = useMemo(
    () => ({
      file: (key) => names.files.get(key)?.name ?? key,
      category: (id) => categoryLabel(id),
      check: (id) => checkLabel(id, customRules),
      language: (code) => code,
    }),
    [names, customRules],
  );
  const runById = useMemo(() => new Map((history?.runs ?? []).map((r) => [r.id, r])), [history]);
  const rowLabel = (dimension: Dimension, id: string): string => {
    if (dimension === 'run') {
      const run = runById.get(id);
      return run ? `Run #${run.number} · ${formatDateTime(run.completedAt)}` : id;
    }
    if (dimension === 'file') return labels.file(id);
    if (dimension === 'sheet') {
      const [file, sheet] = id.split('\u0001');
      return `${sheet || 'No worksheet'} · ${file}`;
    }
    if (dimension === 'category') return labels.category(id as QaCategoryId);
    if (dimension === 'check') return labels.check(id);
    if (dimension === 'severity') return SEVERITY_META[id as Severity].label;
    if (dimension === 'state') return STATE_LABEL[id as keyof typeof STATE_LABEL];
    return id;
  };
  const areaDimension = (area: HotspotArea): Dimension => (area === 'rule' ? 'check' : area);

  const dimension = view.dimension === 'project' ? null : view.dimension;
  const rows = useMemo(() => (history && analytics && dimension ? breakdown(history, analytics, dimension) : []), [history, analytics, dimension]);
  const spots = useMemo(() => (history && analytics ? hotspots(history, analytics, view.area) : []), [history, analytics, view.area]);

  // The project breakdown: each project's own history (read when asked for), with the project-independent filters.
  const wantProjects = view.tab === 'breakdown' && view.dimension === 'project';
  const projectFilter = useMemo(() => ({ ...filter, fileKeys: [], runIds: [] }), [filter]);
  const [projectRows, setProjectRows] = useState<{
    rows: ProjectRow[];
    done: number;
    total: number;
  } | null>(null);
  useEffect(() => {
    if (!wantProjects) return;
    let alive = true;
    void (async () => {
      const rows: ProjectRow[] = [];
      let done = 0;
      setProjectRows({ rows, done, total: projects.length });
      for (const p of projects) {
        const h = p.id === project?.id && openHistory ? openHistory : await loadHistory(p.runs).catch(() => null);
        if (!alive) return;
        done++;
        if (h) {
          const s = summarize(h, projectFilter);
          if (s.runs.length)
            rows.push({
              id: p.id,
              name: p.name,
              path: p.path,
              runs: s.runs.length,
              overview: s.overview,
            });
        }
        setProjectRows({ rows: [...rows], done, total: projects.length });
      }
    })();
    return () => {
      alive = false;
    };
  }, [wantProjects, projects, projectFilter, project?.id, openHistory]);

  // What a figure stands for, resolved from the current figures: it always matches the range and filters.
  const drilled = useMemo(() => {
    const d = view.drill;
    if (!d || !analytics || !history) return null;
    const plain = (items: FindingRef[]) => items.map((ref) => ({ ref, cls: undefined as EventClass | undefined }));
    switch (d.kind) {
      case 'all':
        return {
          title: 'All findings of the latest scans',
          items: plain(analytics.overview.items),
        };
      case 'affected':
        return {
          title: 'Findings of the segments with findings (QA indicator)',
          items: plain(analytics.overview.items.filter((r) => r.issue.status !== 'ignored')),
        };
      case 'events': {
        const bucket = d.period ? analytics.trend.find((t) => t.key === d.period) : undefined;
        const source = d.period ? bucket?.events : analytics.events;
        return {
          title: `${EVENT_LABEL[d.cls]}${bucket ? ` · ${bucket.label}` : ' (per rescan)'}`,
          items: (source?.items ?? [])
            .filter((x) => x.class === d.cls)
            .map((x) => ({
              ref: x.ref,
              cls: x.class as EventClass | undefined,
            })),
        };
      }
      case 'period': {
        const b = analytics.trend.find((t) => t.key === d.key);
        return {
          title: b ? `Period ${b.label}` : 'Period',
          items: plain(b?.snapshot.items ?? []),
        };
      }
      case 'breakdown': {
        const r = breakdown(history, analytics, d.dimension).find((x) => x.id === d.id);
        return {
          title: `${DIMENSIONS.find((x) => x.value === d.dimension)!.label}: ${rowLabel(d.dimension, d.id)}`,
          items: plain(r?.items ?? []),
        };
      }
      case 'hotspot': {
        const h = hotspots(history, analytics, d.area).find((x) => x.id === d.id);
        return {
          title: `Hotspot: ${rowLabel(areaDimension(d.area), d.id)}`,
          items: plain(h?.items ?? []),
        };
      }
      case 'unresolved':
        return {
          title: 'Unresolved across deliveries',
          items: plain(analytics.resolution.unresolved.map((u) => u.ref)),
        };
      case 'persisting':
        return {
          title: 'Persisting at the end of the range',
          items: plain(analytics.persisting),
        };
      case 'resolved':
        return {
          title: 'Resolved in the range (as last found)',
          items: plain(analytics.resolution.episodes.map((e) => e.ref)),
        };
      case 'refs':
        return { title: d.title, items: plain(d.refs) };
    }
    return null;
    // rowLabel reads labels and runById, both memoized on the history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.drill, analytics, history, labels]);

  if (!project) {
    return (
      <div className="page page-analytics">
        <PageHeader title="Analytics" />
        <Card>
          <NoProjectState description="Select a Trados project to see its QA results over its runs." />
        </Card>
      </div>
    );
  }

  const chooseProject = (id: string) =>
    view.update({
      projectId: id === project.id ? null : id,
      filter: { ...view.filter, fileKeys: [], runIds: [] },
      drill: null,
    });
  const projectChoice =
    projects.length > 1 || !isOpenProject ? (
      <Select<string>
        aria-label="Project"
        value={analysed?.id ?? project.id}
        onChange={chooseProject}
        options={[
          ...(projects.some((p) => p.id === project.id)
            ? []
            : [
                {
                  value: project.id,
                  label: project.name,
                  meta: 'Open, no run yet',
                },
              ]),
          ...projects.map((p) => ({
            value: p.id,
            label: p.name,
            meta: p.id === project.id ? 'Open' : `${p.runs.length} run${p.runs.length === 1 ? '' : 's'}`,
          })),
        ]}
      />
    ) : null;

  if (!history || !analytics) {
    return (
      <div className="page page-analytics">
        <PageHeader title="Analytics" subtitle={analysed?.name} />
        {projectChoice && <div className="results-toolbar is-bar analytics-toolbar">{projectChoice}</div>}
        <Card>
          {error ? (
            <EmptyState icon={TriangleAlert} title="The QA history could not be read" description={error} />
          ) : (
            <CatLoader label={progress ? `Reading the runs: ${progress.done} of ${progress.total}` : 'Reading the runs'} />
          )}
        </Card>
      </div>
    );
  }
  if (history.runs.length === 0) {
    return (
      <div className="page page-analytics">
        <PageHeader title="Analytics" subtitle={analysed?.name} />
        {projectChoice && <div className="results-toolbar is-bar analytics-toolbar">{projectChoice}</div>}
        <Card>
          <EmptyState
            icon={ChartLine}
            title="No QA run yet"
            description="Analytics are computed from the QA runs kept for this project. Run QA to start its history; trends need two runs or more."
            actions={
              isOpenProject ? (
                <Button variant="primary" icon={Play} onClick={() => void startRun()}>
                  Run QA Check
                </Button>
              ) : undefined
            }
          />
        </Card>
      </div>
    );
  }

  const a = analytics;
  const o = a.overview;
  const r = a.resolution;
  const projectName = analysed?.name ?? project.name;
  const drill = (d: Drill) => view.update({ drill: d, tab: 'findings' });
  const isDrill = (d: Drill) => JSON.stringify(view.drill) === JSON.stringify(d);
  const openInTranslation = (ref: FindingRef) => {
    if (!isOpenProject) return;
    const go = () => {
      showInTranslation(ref.issue.id);
    };
    if (ref.run.id === appCurrentRunId) go();
    else void openRun(ref.run.id, { navigate: false }).then(go);
  };
  const f = view.filter;
  const filtersOn = f.runIds.length + f.languagePairs.length + f.fileKeys.length + f.categories.length + f.checkIds.length + f.severities.length > 0;
  const setFilter = (patch: Partial<typeof f>) => view.update({ filter: { ...f, ...patch }, drill: null });

  const save = async (format: 'xlsx' | 'csv' | 'html' | 'pdf') => {
    const tables = analyticsTables(history, a, labels, projectName);
    const name = `Quality analytics ${projectName} ${localDay(new Date().toISOString())}.${format}`;
    try {
      const html = () => analyticsHtml(tables, a, projectName, REPORT_STYLE, APP_NAME);
      const data =
        format === 'xlsx'
          ? tablesToXlsx(tables)
          : format === 'csv'
            ? new TextEncoder().encode(tables.map((t) => `${t.name}\n${toCsv(t.header, t.rows)}`).join('\n\n'))
            : format === 'html'
              ? new TextEncoder().encode(html())
              : await services.platform.printToPdf!(html());
      if (services.platform.saveReportFile) {
        const path = await services.platform.saveReportFile('%DOWNLOADS%', name, data);
        toast({
          tone: 'success',
          title: 'Analytics exported',
          description: path,
        });
        void services.platform.revealInFolder(path).catch(() => undefined);
      } else {
        const mime = {
          xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          csv: 'text/csv',
          html: 'text/html',
          pdf: 'application/pdf',
        }[format];
        services.platform.downloadFile(name, data, mime);
      }
    } catch (e) {
      toast({
        tone: 'error',
        title: 'The analytics were not exported',
        description: e instanceof Error ? e.message : String(e),
        error: e,
      });
    }
  };

  // Readiness uses every run kept for the project: the range, period, filters, figures and export of the other tabs do not apply.
  const ranged = view.tab !== 'readiness';
  const toolbar = !ranged ? (
    <div className="results-toolbar is-bar analytics-toolbar">
      {projectChoice}
      <span className="small muted">Readiness uses every QA run kept for the project; the range and filters apply to the other tabs.</span>
    </div>
  ) : (
    <div className="results-toolbar is-bar analytics-toolbar">
      {projectChoice}
      <Select<AnalyticsRange> aria-label="Date range" value={view.range} onChange={(range) => view.update({ range, drill: null })} options={RANGES} />
      {view.range === 'custom' && (
        <>
          <TextInput type="date" aria-label="From" value={view.from} max={view.to || undefined} onChange={(e) => view.update({ from: e.target.value, drill: null })} className="analytics-date" />
          <span className="muted small">to</span>
          <TextInput type="date" aria-label="To" value={view.to} min={view.from || undefined} onChange={(e) => view.update({ to: e.target.value, drill: null })} className="analytics-date" />
        </>
      )}
      <SegmentedControl<Period>
        size="sm"
        ariaLabel="Period"
        value={view.period}
        onChange={(period) => view.update({ period })}
        options={[
          { value: 'run', label: 'Run' },
          { value: 'day', label: 'Day' },
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' },
        ]}
      />
      <FilterDropdown
        label="Run"
        options={[...history.runs].reverse().map((run) => ({
          value: run.id,
          label: `Run #${run.number} · ${formatDateTime(run.completedAt)}`,
        }))}
        selected={f.runIds}
        onChange={(runIds) => setFilter({ runIds })}
        width={280}
      />
      <FilterDropdown label="Language pair" options={names.pairs.map((p) => ({ value: p, label: p }))} selected={f.languagePairs} onChange={(languagePairs) => setFilter({ languagePairs })} width={240} />
      <FilterDropdown
        label="File"
        searchable
        options={[...names.files.entries()].map(([key, x]) => ({
          value: key,
          label: x.name,
        }))}
        selected={f.fileKeys}
        onChange={(fileKeys) => setFilter({ fileKeys })}
        width={360}
      />
      <FilterDropdown
        label="Category"
        options={names.categories.map((c) => ({
          value: c,
          label: categoryLabel(c),
        }))}
        selected={f.categories}
        onChange={(categories) => setFilter({ categories })}
        width={240}
      />
      <FilterDropdown
        label="Severity"
        options={SEVERITY_ORDER.map((s) => ({
          value: s,
          label: SEVERITY_META[s].label,
        }))}
        selected={f.severities}
        onChange={(severities) => setFilter({ severities })}
        width={200}
      />
      {filtersOn && (
        <Button variant="ghost" size="sm" icon={X} onClick={() => view.update({ filter: { ...EMPTY_ANALYTICS_FILTER }, drill: null })}>
          Clear filters
        </Button>
      )}
    </div>
  );

  const header = (
    <PageHeader
      title="Analytics"
      subtitle={
        ranged
          ? `${projectName} · ${rangeLabel(a)} · ${a.runs.length} of ${history.runs.length} run${history.runs.length === 1 ? '' : 's'} kept · QA results from the QA history, read only`
          : `${projectName} · delivery readiness from the ${history.runs.length} QA run${history.runs.length === 1 ? '' : 's'} kept`
      }
      actions={
        ranged && (
          <Popover
            trigger={({ open, toggle }) => (
              <Button
                variant="secondary"
                icon={Download}
                onClick={toggle}
                aria-haspopup="menu"
                aria-expanded={open}
                disabled={a.runs.length === 0}
                title="The figures shown, for this project, range and filters, with every finding referenced"
              >
                Export
              </Button>
            )}
          >
            {(close) => (
              <MenuList
                onClose={close}
                items={[
                  {
                    label: 'Excel workbook (.xlsx)',
                    icon: FileText,
                    onSelect: () => void save('xlsx'),
                  },
                  {
                    label: 'CSV (.csv)',
                    icon: FileText,
                    onSelect: () => void save('csv'),
                  },
                  {
                    label: 'HTML report (.html)',
                    icon: FileText,
                    onSelect: () => void save('html'),
                  },
                  ...(services.platform.printToPdf
                    ? [
                        {
                          label: 'PDF report (.pdf)',
                          icon: FileText,
                          onSelect: () => void save('pdf'),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </Popover>
        )
      }
    />
  );

  if (a.runs.length === 0 && ranged) {
    return (
      <div className="page page-analytics">
        {header}
        {toolbar}
        <Card>
          <EmptyState
            icon={ChartLine}
            title="No QA run for these choices"
            description={`The ${history.runs.length} run${history.runs.length === 1 ? '' : 's'} kept for ${projectName} ${history.runs.length === 1 ? 'is' : 'are'} outside the range or the runs chosen.`}
            actions={
              <Button variant="secondary" onClick={() => view.update({ range: 'all', filter: { ...f, runIds: [] } })}>
                Show all runs kept
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const trendChip = (t: Trend | undefined) =>
    !t ? (
      <span className="muted small">—</span>
    ) : (
      <span className={cx('history-chip', DIRECTION_TONE[t.direction])} title={t.reasons.length ? `Not comparable: ${t.reasons.join('; ')}` : 'Findings per 1,000 segments in scope, against the period before'}>
        {DIRECTION_LABEL[t.direction]}
        {t.direction !== 'notComparable' && t.change !== undefined && Number.isFinite(t.change) && t.change !== 0 ? ` ${t.change > 0 ? '+' : '−'}${Math.abs(t.change * 100).toFixed(0)}%` : ''}
      </span>
    );

  const trendColumns: Column<TrendBucket>[] = [
    {
      id: 'period',
      header: 'Period',
      width: 'minmax(120px, 0.9fr)',
      cell: (b) => <strong className="small">{b.label}</strong>,
    },
    {
      id: 'runs',
      header: 'Runs',
      width: '80px',
      hideBelow: 900,
      cell: (b) => <span className="small muted">{b.snapshot.runs.map((x) => `#${x.number}`).join(' ')}</span>,
    },
    {
      id: 'scope',
      header: 'Files · segments',
      width: '120px',
      hideBelow: 760,
      cell: (b) => (
        <span className="small num">
          {formatNumber(b.snapshot.files)} · {formatNumber(b.snapshot.segments)}
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      width: 'minmax(120px, 0.8fr)',
      cell: (b) => (
        <span className="history-run-findings">
          <span className="num small">{formatNumber(b.snapshot.counts.findings)}</span>
          <SeverityBar errors={b.snapshot.counts.severity.error} warnings={b.snapshot.counts.severity.warning} infos={b.snapshot.counts.severity.info} />
        </span>
      ),
    },
    {
      id: 'density',
      header: 'Per 1,000',
      width: '80px',
      align: 'end',
      headerTitle: 'Findings per 1,000 segments in QA scope',
      cell: (b) => <span className="num small">{per(b.snapshot.density)}</span>,
    },
    {
      id: 'clean',
      header: 'No findings',
      width: '90px',
      align: 'end',
      hideBelow: 1000,
      headerTitle: 'Segments in QA scope without findings (QA indicator)',
      cell: (b) => <span className="num small">{pct(clean(b.snapshot), b.snapshot.segments)}</span>,
    },
    {
      id: 'trend',
      header: 'Against the period before',
      width: '160px',
      cell: (b) => trendChip(b.vsPrevious),
    },
    {
      id: 'events',
      header: 'New · recurring · resolved',
      width: 'minmax(150px, 0.9fr)',
      hideBelow: 1100,
      cell: (b) => (
        <span className="history-counts small">
          {b.events.new > 0 && <span className="history-chip is-new">{b.events.new} new</span>}
          {b.events.recurring > 0 && <span className="history-chip is-recurring">{b.events.recurring} recurring</span>}
          {b.events.resolved > 0 && <span className="history-chip is-resolved">{b.events.resolved} resolved</span>}
        </span>
      ),
    },
    {
      id: 'shift',
      header: 'Largest category change',
      width: 'minmax(150px, 1fr)',
      hideBelow: 1280,
      cell: (b) =>
        b.categoryShift.length ? (
          <span className="small">
            {b.categoryShift
              .slice(0, 2)
              .map((s) => `${categoryLabel(s.category)} ${s.before} → ${s.after}`)
              .join(' · ')}
          </span>
        ) : (
          <span className="muted small">—</span>
        ),
    },
  ];

  const breakdownColumns: Column<(typeof rows)[number]>[] = [
    {
      id: 'label',
      header: DIMENSIONS.find((d) => d.value === view.dimension)!.label,
      width: 'minmax(180px, 1.4fr)',
      cell: (row) => (
        <span className="analytics-label">
          {dimension === 'file' ? <FileName name={rowLabel('file', row.id)} /> : <span className="truncate">{dimension ? rowLabel(dimension, row.id) : row.id}</span>}
          {row.unusual && (
            <span className="history-chip is-new" title={`At least twice the median findings per 1,000 segments of the files with ${MIN_FILE_SEGMENTS} segments or more, and 5 more`}>
              Unusually high
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      width: 'minmax(130px, 0.8fr)',
      cell: (row) => (
        <span className="history-run-findings">
          <span className="num small">{formatNumber(row.findings)}</span>
          <SeverityBar errors={row.severity.error} warnings={row.severity.warning} infos={row.severity.info} />
        </span>
      ),
    },
    {
      id: 'share',
      header: 'Share',
      width: '70px',
      align: 'end',
      headerTitle: 'Share of the findings of the latest scans in the range (not ignored)',
      cell: (row) => <span className="num small">{dimension === 'run' ? '—' : `${(row.share * 100).toFixed(1)}%`}</span>,
    },
    {
      id: 'segments',
      header: 'Segments',
      width: '90px',
      align: 'end',
      hideBelow: 760,
      headerTitle: 'Segments in QA scope',
      cell: (row) => <span className="num small">{row.segments === undefined ? '—' : formatNumber(row.segments)}</span>,
    },
    {
      id: 'density',
      header: 'Per 1,000',
      width: '84px',
      align: 'end',
      headerTitle: 'Findings per 1,000 segments in QA scope (by delivery, language pair and file)',
      cell: (row) => <span className="num small">{per(row.density)}</span>,
    },
    {
      id: 'ignored',
      header: 'Ignored · false pos.',
      width: '130px',
      align: 'end',
      hideBelow: 900,
      headerTitle: 'Not counted as findings',
      cell: (row) => (
        <span className="num small muted">
          {formatNumber(row.ignored - row.falsePositives)} · {formatNumber(row.falsePositives)}
        </span>
      ),
    },
  ];

  const projectColumns: Column<ProjectRow>[] = [
    {
      id: 'name',
      header: 'Project',
      width: 'minmax(180px, 1.4fr)',
      cell: (p) => (
        <span className="analytics-label">
          <span className="truncate">{p.name}</span>
          {p.id === project.id && <span className="history-chip is-persisting">Open</span>}
        </span>
      ),
    },
    {
      id: 'runs',
      header: 'Runs',
      width: '64px',
      align: 'end',
      cell: (p) => <span className="num small">{p.runs}</span>,
    },
    {
      id: 'files',
      header: 'Files · segments',
      width: '130px',
      align: 'end',
      hideBelow: 760,
      cell: (p) => (
        <span className="num small">
          {formatNumber(p.overview.files)} · {formatNumber(p.overview.segments)}
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      width: 'minmax(130px, 0.8fr)',
      cell: (p) => (
        <span className="history-run-findings">
          <span className="num small">{formatNumber(p.overview.counts.findings)}</span>
          <SeverityBar errors={p.overview.counts.severity.error} warnings={p.overview.counts.severity.warning} infos={p.overview.counts.severity.info} />
        </span>
      ),
    },
    {
      id: 'density',
      header: 'Per 1,000',
      width: '84px',
      align: 'end',
      cell: (p) => <span className="num small">{per(p.overview.density)}</span>,
    },
    {
      id: 'clean',
      header: 'No findings',
      width: '90px',
      align: 'end',
      hideBelow: 900,
      cell: (p) => <span className="num small">{pct(clean(p.overview), p.overview.segments)}</span>,
    },
  ];

  const hotspotColumns: Column<(typeof spots)[number]>[] = [
    {
      id: 'label',
      header: AREAS.find((x) => x.value === view.area)!.column,
      width: 'minmax(180px, 1.3fr)',
      cell: (h) => (view.area === 'file' ? <FileName name={labels.file(h.id)} /> : <span className="truncate">{rowLabel(areaDimension(view.area), h.id)}</span>),
    },
    {
      id: 'labels',
      header: 'Evidence',
      width: 'minmax(170px, 1fr)',
      cell: (h) =>
        h.insufficient ? (
          <span className="muted small" title={`Fewer than ${MIN_SCANS_FOR_HOTSPOT} runs of the range checked it`}>
            Not enough history ({h.scans} run{h.scans === 1 ? '' : 's'})
          </span>
        ) : h.labels.length ? (
          <span className="history-counts">
            {h.labels.map((l) => (
              <span key={l} className={cx('history-chip', l === 'deteriorating' || l === 'errors' || l === 'unresolved' ? 'is-new' : 'is-recurring')} title={HOTSPOT_LABEL[l].title}>
                {HOTSPOT_LABEL[l].label}
              </span>
            ))}
          </span>
        ) : (
          <span className="muted small">No pattern</span>
        ),
    },
    {
      id: 'scans',
      header: 'Runs with findings',
      width: '120px',
      align: 'end',
      cell: (h) => (
        <span className="num small">
          {h.scansWithFindings} of {h.scans}
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      width: '76px',
      align: 'end',
      cell: (h) => <span className="num small">{formatNumber(h.findings)}</span>,
    },
    {
      id: 'errors',
      header: 'Errors',
      width: '64px',
      align: 'end',
      cell: (h) => <span className={cx('num small', h.errors > 0 && 'tone-error-text')}>{formatNumber(h.errors)}</span>,
    },
    {
      id: 'repeated',
      header: 'Repeated',
      width: '76px',
      align: 'end',
      hideBelow: 900,
      headerTitle: 'Findings found by two runs of the range or more',
      cell: (h) => <span className="num small">{formatNumber(h.repeated)}</span>,
    },
    {
      id: 'unresolved',
      header: 'Unresolved',
      width: '84px',
      align: 'end',
      hideBelow: 1000,
      headerTitle: 'Still found at the end of the range by two scans in a row or more',
      cell: (h) => <span className="num small">{formatNumber(h.unresolved)}</span>,
    },
    {
      id: 'change',
      header: 'First → last period',
      width: '140px',
      hideBelow: 1180,
      headerTitle: 'Findings per 1,000 segments in scope of the whole period; * the two periods are not comparable',
      cell: (h) =>
        h.change ? (
          <span className={cx('num small', !h.change.comparable && 'muted')}>
            {per(h.change.before)} → {per(h.change.after)}
            {h.change.comparable ? '' : ' *'}
          </span>
        ) : (
          <span className="muted small">—</span>
        ),
    },
  ];

  type DrillRow = { ref: FindingRef; cls?: EventClass };
  const drillRows: DrillRow[] = drilled?.items ?? o.items.map((ref) => ({ ref }));
  const findingColumns: Column<DrillRow>[] = [
    ...(drillRows.some((x) => x.cls)
      ? [
          {
            id: 'cls',
            header: 'Change',
            width: '130px',
            cell: (x: DrillRow) => (x.cls ? <span className={cx('history-chip', x.cls === 'goneWhileIgnored' ? 'is-muted' : `is-${x.cls}`)}>{EVENT_LABEL[x.cls]}</span> : null),
          },
        ]
      : []),
    {
      id: 'run',
      header: 'Run',
      width: '64px',
      cell: (x) => <span className="num small">#{x.ref.run.number}</span>,
    },
    {
      id: 'file',
      header: 'File',
      width: 'minmax(120px, 0.8fr)',
      hideBelow: 900,
      cell: (x) => <FileName name={labels.file(x.ref.key)} />,
    },
    {
      id: 'seg',
      header: 'Seg.',
      width: '56px',
      align: 'end',
      cell: (x) => <span className="num">{x.ref.issue.segmentNumber}</span>,
    },
    {
      id: 'sev',
      header: 'Sev.',
      width: '56px',
      cell: (x) => <SeverityBadge severity={x.ref.issue.severity} compact />,
    },
    {
      id: 'issue',
      header: 'Finding',
      width: 'minmax(200px, 1.6fr)',
      cell: (x) => (
        <span className="analytics-finding">
          <span className="truncate">{x.ref.issue.message}</span>
          <span className="muted small truncate">{labels.check(x.ref.issue.checkId)}</span>
        </span>
      ),
    },
    {
      id: 'state',
      header: 'Status',
      width: '120px',
      cell: (x) => (
        <span className="small">
          {STATE_LABEL[findingState(x.ref.issue)]}
          {x.ref.issue.origin === 'ai' ? ' · AI' : ''}
        </span>
      ),
    },
  ];
  // QA Results shows one run at a time: the latest run of the findings listed, filtered to their files, checks and severities.
  const latestDrillRun = drillRows.reduce<QaRun | null>((best, x) => (!best || x.ref.run.completedAt > best.completedAt ? x.ref.run : best), null);
  const latestDrillItems = latestDrillRun ? drillRows.filter((x) => x.ref.run.id === latestDrillRun.id) : [];
  const showInResults = () => {
    if (!latestDrillRun) return;
    const items = latestDrillItems.map((x) => x.ref.issue);
    const filters = {
      fileIds: [...new Set(items.map((i) => i.fileId))],
      checkIds: [...new Set(items.map((i) => i.checkId))],
      severities: [...new Set(items.map((i) => i.severity))],
    };
    const go = () => showIssues(filters);
    if (latestDrillRun.id === appCurrentRunId) go();
    else void openRun(latestDrillRun.id, { navigate: false }).then(go);
  };

  const unresolvedColumns: Column<(typeof r.unresolved)[number]>[] = [
    {
      id: 'file',
      header: 'File',
      width: 'minmax(120px, 0.8fr)',
      cell: (u) => <FileName name={labels.file(u.ref.key)} />,
    },
    {
      id: 'seg',
      header: 'Seg.',
      width: '56px',
      align: 'end',
      cell: (u) => <span className="num">{u.ref.issue.segmentNumber}</span>,
    },
    {
      id: 'issue',
      header: 'Finding',
      width: 'minmax(180px, 1.4fr)',
      cell: (u) => (
        <span className="analytics-finding">
          <span className="truncate">{u.ref.issue.message}</span>
          <span className="muted small truncate">{labels.check(u.ref.issue.checkId)}</span>
        </span>
      ),
    },
    {
      id: 'scans',
      header: 'Scans in a row',
      width: '110px',
      align: 'end',
      cell: (u) => <span className="num small">{u.scans}</span>,
    },
    {
      id: 'age',
      header: 'Since',
      width: '150px',
      hideBelow: 900,
      cell: (u) => (
        <span className="small">
          Run #{u.firstFound.number} · {Math.round(u.ageDays)} d
        </span>
      ),
    },
  ];

  const kpi = (d: Drill) => ({
    onClick: () => drill(d),
    active: view.tab === 'findings' && isDrill(d),
  });
  const severityItems = SEVERITY_ORDER.map((s) => ({
    id: s,
    label: SEVERITY_META[s].label,
    value: o.counts.severity[s],
    hint: `${SEVERITY_META[s].label}: ${o.counts.severity[s]} findings`,
  }));
  const categoryItems = (Object.entries(o.counts.category) as [QaCategoryId, number][])
    .sort((x, y) => y[1] - x[1])
    .map(([id, value]) => ({
      id,
      label: categoryLabel(id),
      value,
      hint: `${categoryLabel(id)}: ${value} findings, ${pct(value, o.counts.findings)} of all`,
    }));
  const coverageIssues = a.coverage.failed.length > 0 || a.coverage.notScanned.length > 0 || a.coverage.partialRuns > 0;

  return (
    <div className="page page-analytics">
      {header}
      {toolbar}

      {ranged && (
        <div className="kpi-row kpi-row-history">
          <KpiTile
            label="Files scanned"
            value={o.files}
            icon={Files}
            sublabel={`${formatNumber(o.segments)} segments in scope`}
            title={`Distinct files: a file scanned several times counts once, with its latest scan (${formatNumber(o.fileScans)} scans in ${a.runs.length} run${a.runs.length === 1 ? '' : 's'})`}
            onClick={() => view.update({ tab: 'breakdown', dimension: 'file' })}
          />
          <KpiTile
            label="Findings"
            value={o.counts.findings}
            icon={TriangleAlert}
            tone={o.counts.severity.error ? 'error' : undefined}
            sublabel={`${o.counts.severity.error} err · ${o.counts.severity.warning} warn · ${o.counts.severity.info} info`}
            title="Open and reviewed findings of the latest scans; ignored ones and false positives are not included"
            {...kpi({ kind: 'all' })}
          />
          <KpiTile
            label="Per 1,000 segments"
            value={per(o.density)}
            icon={ChartLine}
            sublabel="Findings ÷ segments in scope"
            title="Findings of the latest scans ÷ their segments in QA scope × 1,000"
            onClick={() => view.update({ tab: 'trends' })}
          />
          <KpiTile
            label="Without findings"
            value={pct(clean(o), o.segments)}
            icon={CircleCheck}
            sublabel={`${formatNumber(clean(o))} of ${formatNumber(o.segments)} segments`}
            title="QA indicator: segments in scope with no finding (not ignored) ÷ segments in scope. A QA result, not a measure of linguistic quality"
            {...kpi({ kind: 'affected' })}
          />
          <KpiTile
            label="New"
            value={a.events.new}
            icon={Sparkles}
            tone={a.events.new ? 'error' : undefined}
            sublabel="Per rescan"
            title="Not found by the previous scan of the file, over the runs of the range"
            {...kpi({ kind: 'events', cls: 'new' })}
          />
          <KpiTile label="Recurring" value={a.events.recurring} icon={RotateCcw} tone={a.events.recurring ? 'error' : undefined} sublabel="Back after resolved" {...kpi({ kind: 'events', cls: 'recurring' })} />
          <KpiTile
            label="Resolved"
            value={a.events.resolved}
            icon={CircleCheck}
            tone="success"
            sublabel="Not ignored before"
            title="Not found by the next scan of the file; ignored findings that are gone are not counted"
            {...kpi({ kind: 'events', cls: 'resolved' })}
          />
          <KpiTile
            label="Persisting"
            value={a.persisting.length}
            icon={TriangleAlert}
            tone={a.persisting.length ? 'warning' : undefined}
            sublabel="Found by the previous scan too"
            title="Findings of the latest scan of each file that the previous scan of the file found too"
            {...kpi({ kind: 'persisting' })}
          />
        </div>
      )}

      {ranged && (coverageIssues || filtersOn) && (
        <div className="history-notes">
          {coverageIssues && (
            <span className="inline-note is-warning small">
              <TriangleAlert size={13} aria-hidden /> Coverage:{' '}
              {[
                a.coverage.failed.length ? `${a.coverage.failed.length} file${a.coverage.failed.length === 1 ? '' : 's'} not read by ${a.coverage.failed.length === 1 ? 'its' : 'their'} latest run` : '',
                a.coverage.notScanned.length ? `${a.coverage.notScanned.length} project file${a.coverage.notScanned.length === 1 ? '' : 's'} not scanned in the range` : '',
                a.coverage.partialRuns ? `${a.coverage.partialRuns} run${a.coverage.partialRuns === 1 ? '' : 's'} on selected files` : '',
              ]
                .filter(Boolean)
                .join('; ')}
              . Nothing in a file not read is counted as resolved.
            </span>
          )}
          {filtersOn && <span className="small muted">Filters: {filterLabel(a, labels)}</span>}
        </div>
      )}

      <div className="results-tabs">
        <SegmentedControl<AnalyticsTab>
          value={view.tab}
          onChange={(tab) => view.update({ tab })}
          ariaLabel="Analytics view"
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'risk', label: 'Risk' },
            { value: 'readiness', label: 'Readiness' },
            { value: 'trends', label: 'Trends', count: a.trend.length },
            { value: 'breakdown', label: 'Breakdown' },
            { value: 'resolution', label: 'Resolution' },
            { value: 'hotspots', label: 'Hotspots' },
            { value: 'findings', label: 'Findings', count: drillRows.length },
          ]}
        />
      </div>

      {view.tab === 'overview' && (
        <>
          <p className="inline-note analytics-limits">
            <Info size={14} aria-hidden />
            <span>{QA_LIMITS}</span>
          </p>
          <div className="analytics-grid">
            <Card title="QA indicator: segments without findings" icon={CircleCheck}>
              <div className="analytics-indicator">
                <strong className="num">{pct(clean(o), o.segments)}</strong>
                <span className="small">
                  {formatNumber(clean(o))} of {formatNumber(o.segments)} segments in QA scope have no finding (not ignored)
                  {f.categories.length + f.severities.length > 0 ? ' of the categories and severities chosen' : ''}.
                </span>
              </div>
              <p className="small muted">
                How it is counted: the segments in QA scope of the latest scan of each file without a finding that is open or reviewed, divided by all those segments. No weighting: one finding or five in a segment count
                the same. Ignored findings and false positives do not lower it.
              </p>
              <p className="small muted">
                What it is not: a translation quality score. The checks find technical and consistency problems (numbers, tags, punctuation, terminology, length…); meaning, style and fluency are for a linguist to judge.
                Compare it only between comparable periods (Trends).
              </p>
              <Button size="sm" variant="secondary" icon={ArrowRight} onClick={() => drill({ kind: 'affected' })} disabled={o.affectedSegments === 0}>
                The findings that lower it ({formatNumber(o.counts.findings)} in {formatNumber(o.affectedSegments)} segments)
              </Button>
            </Card>
            <Card title="Coverage" icon={Files}>
              <dl className="analytics-facts">
                <dt>Files scanned</dt>
                <dd>
                  {formatNumber(o.files)}
                  {a.coverage.projectFiles !== undefined ? ` of ${formatNumber(a.coverage.projectFiles)} in the project` : ''} · {formatNumber(o.fileScans)} scans in {a.runs.length} run
                  {a.runs.length === 1 ? '' : 's'}
                </dd>
                <dt>Segments</dt>
                <dd>
                  {formatNumber(o.segments)} in QA scope · {formatNumber(o.outOfScope)} left out by the profile
                </dd>
                <dt>Failed</dt>
                <dd>
                  {a.coverage.failed.length
                    ? a.coverage.failed.map((x) => `${x.fileName} (Run #${x.run.number})`).join(', ')
                    : `None at the latest attempt${o.failedScans ? ` (${o.failedScans} failed scan${o.failedScans === 1 ? '' : 's'} before)` : ''}`}
                </dd>
                <dt>Not scanned</dt>
                <dd>
                  {a.coverage.projectFiles === undefined
                    ? 'Known for the project open only'
                    : a.coverage.notScanned.length
                      ? `${a.coverage.notScanned
                          .slice(0, 5)
                          .map((x) => x.name)
                          .join(', ')}${a.coverage.notScanned.length > 5 ? ` and ${a.coverage.notScanned.length - 5} more` : ''}`
                      : 'None'}
                </dd>
                <dt>Partial runs</dt>
                <dd>{a.coverage.partialRuns ? `${a.coverage.partialRuns} on selected files` : 'None'}</dd>
              </dl>
            </Card>
            <Card title="Findings by category" icon={ListChecks}>
              <BarList items={categoryItems} onSelect={(id) => drill({ kind: 'breakdown', dimension: 'category', id })} emptyText="No findings" />
            </Card>
            <Card title="Findings by severity" icon={TriangleAlert}>
              <BarList items={severityItems} onSelect={(id) => drill({ kind: 'breakdown', dimension: 'severity', id })} />
              <dl className="analytics-facts">
                <dt>Not counted</dt>
                <dd>
                  {formatNumber(o.counts.state.ignored)} ignored · {formatNumber(o.counts.state.ignoredByRule)} ignored by rule · {formatNumber(o.counts.state.falsePositive)} false positive
                  {o.counts.state.falsePositive === 1 ? '' : 's'}
                </dd>
                <dt>To verify</dt>
                <dd>
                  {formatNumber(o.counts.ai)} AI finding
                  {o.counts.ai === 1 ? '' : 's'} · {formatNumber(o.counts.withSuggestion)} with a suggested correction (never applied automatically)
                </dd>
              </dl>
            </Card>
          </div>
        </>
      )}

      {view.tab === 'risk' && analysed && (
        <RiskPanel history={history} projectId={analysed.id} isOpenProject={isOpenProject} labels={labels} onDrill={(title, refs) => drill({ kind: 'refs', title: `Risk: ${title}`, refs })} />
      )}
      {view.tab === 'readiness' && analysed && <ReadinessPanel history={history} projectId={analysed.id} projectName={projectName} labels={labels} onDrill={(title, refs) => drill({ kind: 'refs', title, refs })} />}

      {view.tab === 'trends' && (
        <div className="card analytics-trends">
          {a.trend.length < 2 ? (
            <EmptyState compact icon={ChartLine} title="One period only" description="A trend needs two periods or more: run QA again later, widen the range or choose a shorter period." />
          ) : (
            <>
              <p className="small analytics-trend-head">
                First → last period: {trendChip(a.overall)}{' '}
                <span className="muted">
                  Rates, not totals: findings per 1,000 segments in scope, so a smaller scan is not an improvement. A change under {TREND_CHANGE * 100}% (or half a finding per 1,000) is stable; periods compare only with{' '}
                  {MIN_SEGMENTS}+ segments, the same language pairs and checks and mostly the same files.
                </span>
              </p>
              <div className="analytics-charts">
                <TrendChart buckets={a.trend} selected={view.drill?.kind === 'period' ? view.drill.key : null} onSelect={(key) => drill({ kind: 'period', key })} />
                <EventsChart buckets={a.trend} onSelect={(key, cls) => drill({ kind: 'events', cls, period: key })} />
              </div>
            </>
          )}
          <DataTable rows={[...a.trend].reverse()} columns={trendColumns} rowKey={(b) => b.key} rowHeight={48} ariaLabel="QA results by period" onActivate={(b) => drill({ kind: 'period', key: b.key })} />
        </div>
      )}

      {view.tab === 'breakdown' && (
        <>
          <div className="results-toolbar is-bar">
            <SegmentedControl<BreakdownBy> size="sm" ariaLabel="Break down by" value={view.dimension} onChange={(d) => view.update({ dimension: d })} options={DIMENSIONS} />
            <span className="muted small">
              {view.dimension === 'project'
                ? 'Each project with its own runs kept, the latest scan of each file (the range, language pair, category and severity filters apply). Enter or double-click a project to analyse it.'
                : view.dimension === 'run'
                  ? 'Each delivery with its own scans. Enter or double-click a row to see its findings.'
                  : 'The latest scan of each file in the range. Enter or double-click a row to see its findings.'}
            </span>
          </div>
          <div className="history-table card">
            {view.dimension === 'project' ? (
              <DataTable
                rows={projectRows?.rows ?? []}
                columns={projectColumns}
                rowKey={(p) => p.id}
                rowHeight={48}
                ariaLabel="QA results by project"
                onActivate={(p) => {
                  chooseProject(p.id);
                  view.update({ tab: 'overview' });
                }}
                empty={
                  !projectRows || projectRows.done < projectRows.total ? (
                    <CatLoader label={`Reading the projects: ${projectRows?.done ?? 0} of ${projectRows?.total ?? projects.length}`} />
                  ) : (
                    <EmptyState compact icon={ListChecks} title="No project with runs in the range" />
                  )
                }
              />
            ) : (
              <DataTable
                rows={rows}
                columns={breakdownColumns}
                rowKey={(row) => row.id}
                rowHeight={48}
                ariaLabel="QA results breakdown"
                onActivate={(row) => dimension && drill({ kind: 'breakdown', dimension, id: row.id })}
                empty={<EmptyState compact icon={ListChecks} title="No findings" description="Nothing to break down for these filters." />}
              />
            )}
          </div>
        </>
      )}

      {view.tab === 'resolution' && (
        <>
          <div className="kpi-row analytics-kpis">
            <KpiTile
              label="Time to resolve"
              value={r.averageDays === undefined ? '—' : `${r.averageDays.toFixed(1)} d`}
              icon={CircleCheck}
              sublabel={r.medianDays === undefined ? 'No finding resolved' : `Median ${r.medianDays.toFixed(1)} d · ${r.episodes.length} resolved`}
              title="From the scan that first found a finding to the scan that no longer found it; findings resolved in the range"
              {...kpi({ kind: 'resolved' })}
            />
            <KpiTile
              label="Resolution rate"
              value={r.rate.base ? `${((r.rate.resolved / r.rate.base) * 100).toFixed(0)}%` : '—'}
              icon={CircleCheck}
              sublabel={`${r.rate.resolved} of ${r.rate.base} per rescan`}
              title="Findings (not ignored) of a previous scan that the next scan of the file no longer found, of all those compared with a next scan"
            />
            <KpiTile
              label="Recurrence"
              value={r.recurrence.base ? `${((r.recurrence.reappeared / r.recurrence.base) * 100).toFixed(0)}%` : '—'}
              icon={RotateCcw}
              sublabel={`${r.recurrence.reappeared} of ${r.recurrence.base} came back`}
              title="Of the findings resolved in the range and checked again later, those found again"
            />
            <KpiTile label="Persisting" value={a.persisting.length} icon={TriangleAlert} sublabel="At the latest scans" {...kpi({ kind: 'persisting' })} />
            <KpiTile label="Unresolved" value={r.unresolved.length} icon={TriangleAlert} sublabel="2+ scans in a row" {...kpi({ kind: 'unresolved' })} />
            <KpiTile
              label="False positives"
              value={o.counts.state.falsePositive}
              icon={X}
              sublabel="Tracked apart"
              title="Findings of the latest scans marked as not an error: never counted as resolved"
              {...kpi({
                kind: 'breakdown',
                dimension: 'state',
                id: 'falsePositive',
              })}
            />
            <KpiTile label="Fixed in Fidelis" value={r.fixedInFidelis} icon={Sparkles} sublabel="Edits and Fix with AI" title="Findings an edit or Fix with AI resolved after the run (re-checked)" />
          </div>
          {r.goneWhileIgnored > 0 && (
            <p className="small muted">
              {r.goneWhileIgnored} finding
              {r.goneWhileIgnored === 1 ? ' was' : 's were'} no longer found but ignored when last found: not counted as resolved.
            </p>
          )}
          {a.runs.length < 2 && <p className="inline-note small">Resolution needs two scans of a file or more in the range.</p>}
          <div className="analytics-columns">
            <Card title="Most recurring rules" icon={RotateCcw}>
              {r.rules.length ? (
                <ul className="analytics-rules">
                  {r.rules.slice(0, 10).map((x) => (
                    <li key={x.checkId}>
                      <button
                        type="button"
                        className="bar-list-row is-clickable"
                        onClick={() =>
                          drill({
                            kind: 'breakdown',
                            dimension: 'check',
                            id: x.checkId,
                          })
                        }
                      >
                        <span className="truncate">{labels.check(x.checkId)}</span>
                        <span className="small muted num">
                          {x.recurrences} recurrence
                          {x.recurrences === 1 ? '' : 's'} · {x.open} open
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact icon={CircleCheck} title="No rule recurring" description="No finding came back after being resolved in this range." />
              )}
            </Card>
            <Card title="Unresolved across deliveries" icon={TriangleAlert}>
              <DataTable
                rows={r.unresolved}
                columns={unresolvedColumns}
                rowKey={(u) => refKey(u.ref)}
                rowHeight={48}
                ariaLabel="Unresolved findings"
                onActivate={(u) => openInTranslation(u.ref)}
                empty={<EmptyState compact icon={CircleCheck} title="None" description="No finding was found by two scans in a row up to the end of the range." />}
              />
            </Card>
          </div>
        </>
      )}

      {view.tab === 'hotspots' && (
        <>
          <div className="results-toolbar is-bar">
            <SegmentedControl<HotspotArea> size="sm" ariaLabel="Hotspots by" value={view.area} onChange={(area) => view.update({ area })} options={AREAS.map(({ value, label }) => ({ value, label }))} />
            <span className="muted small">From the runs of the range only; an area checked by fewer than {MIN_SCANS_FOR_HOTSPOT} runs is not labelled.</span>
          </div>
          <div className="history-table card">
            <DataTable
              rows={spots}
              columns={hotspotColumns}
              rowKey={(h) => h.id}
              rowHeight={48}
              ariaLabel="Quality hotspots"
              onActivate={(h) => drill({ kind: 'hotspot', area: view.area, id: h.id })}
              empty={<EmptyState compact icon={CircleCheck} title="No hotspots" description="No area produced findings in this range." />}
            />
          </div>
        </>
      )}

      {view.tab === 'findings' && (
        <>
          <div className="results-toolbar is-bar">
            <strong className="small">{drilled?.title ?? 'All findings of the latest scans'}</strong>
            <span className="muted small">
              {formatNumber(drillRows.length)} finding
              {drillRows.length === 1 ? '' : 's'}
              {isOpenProject ? ' · Enter or double-click opens one in Translation' : ''}
            </span>
            {drilled && (
              <Button size="sm" variant="ghost" icon={X} onClick={() => view.update({ drill: null })}>
                Show all
              </Button>
            )}
            {isOpenProject && latestDrillRun && (
              <Button size="sm" variant="secondary" icon={ArrowRight} title="Opens the run in QA Results, filtered to the files, checks and severities of these findings" onClick={showInResults}>
                {runCount(drillRows) > 1 ? `Show Run #${latestDrillRun.number} in QA Results (${latestDrillItems.length})` : 'Show in QA Results'}
              </Button>
            )}
          </div>
          {!isOpenProject && analysed && (
            <p className="inline-note small">
              <Info size={14} aria-hidden />
              <span>This project is not open: its findings open in Translation and QA Results once it is.</span>
              <Button size="sm" variant="secondary" icon={FolderOpen} onClick={() => void openProject(analysed.path).then((opened) => opened && view.update({ projectId: null }))}>
                Open {analysed.name}
              </Button>
            </p>
          )}
          <div className="history-table card">
            <DataTable
              rows={drillRows}
              columns={findingColumns}
              rowKey={(x) => `${x.cls ?? ''}:${refKey(x.ref)}`}
              rowHeight={52}
              ariaLabel="Findings behind the figure"
              onActivate={(x) => openInTranslation(x.ref)}
              empty={<EmptyState compact icon={CircleCheck} title="No findings" description="Nothing behind this figure for these filters." />}
            />
          </div>
        </>
      )}
    </div>
  );
}

function ChartLegend({ items }: { items: { label: string; className: string }[] }) {
  return (
    <ul className="chart-legend" aria-hidden>
      {items.map((i) => (
        <li key={i.label}>
          <span className={cx('chart-swatch', i.className)} /> {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Findings per 1,000 segments by period, by severity; a dashed edge where a period does not compare with the one before. */
function TrendChart({ buckets, selected, onSelect }: { buckets: TrendBucket[]; selected: string | null; onSelect: (key: string) => void }) {
  const max = Math.max(...buckets.map((b) => b.snapshot.density ?? 0), 1);
  return (
    <figure className="trend-chart">
      <figcaption className="chart-head">
        <strong className="small">Findings per 1,000 segments in scope</strong>
        <ChartLegend
          items={SEVERITY_ORDER.map((s) => ({
            label: SEVERITY_META[s].label,
            className: `seg-${s}`,
          }))}
        />
      </figcaption>
      <div className="trend-plot">
        <span className="trend-max muted small num" aria-hidden>
          {per(max)}
        </span>
        <ul className="trend-cols" aria-label="Findings per 1,000 segments by period">
          {buckets.map((b) => {
            const d = b.snapshot.density ?? 0;
            const c = b.snapshot.counts;
            const total = Math.max(1, c.findings);
            const broken = Boolean(b.vsPrevious && !b.vsPrevious.comparable);
            return (
              <li key={b.key}>
                <button
                  type="button"
                  className={cx('trend-col', selected === b.key && 'is-selected', broken && 'is-break')}
                  onClick={() => onSelect(b.key)}
                  title={`${b.label}: ${per(b.snapshot.density)} per 1,000 segments (${c.findings} findings: ${c.severity.error} errors, ${c.severity.warning} warnings, ${c.severity.info} info; ${b.snapshot.segments} segments in scope)${broken ? `. Not comparable with the period before: ${b.vsPrevious!.reasons.join('; ')}` : ''}`}
                  aria-label={`${b.label}: ${per(b.snapshot.density)} findings per 1,000 segments`}
                >
                  <span className="trend-bar" style={{ height: `${(d / max) * 100}%` }}>
                    {SEVERITY_ORDER.map((s) =>
                      c.severity[s] ? (
                        <span
                          key={s}
                          className={`trend-seg seg-${s}`}
                          style={{
                            height: `${(c.severity[s] / total) * 100}%`,
                          }}
                        />
                      ) : null,
                    )}
                  </span>
                  <span className="trend-label small">{b.label.replace(/^Week of /, '')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

/** New and resolved findings per period, side by side (per rescan; findings ignored before are not resolved). */
function EventsChart({ buckets, onSelect }: { buckets: TrendBucket[]; onSelect: (key: string, cls: 'new' | 'resolved') => void }) {
  const max = Math.max(...buckets.flatMap((b) => [b.events.new, b.events.resolved]), 1);
  return (
    <figure className="trend-chart">
      <figcaption className="chart-head">
        <strong className="small">New and resolved findings</strong>
        <ChartLegend
          items={[
            { label: 'New', className: 'seg-new' },
            { label: 'Resolved', className: 'seg-resolved' },
          ]}
        />
      </figcaption>
      <div className="trend-plot">
        <span className="trend-max muted small num" aria-hidden>
          {formatNumber(max)}
        </span>
        <ul className="trend-cols" aria-label="New and resolved findings by period">
          {buckets.map((b) => (
            <li key={b.key} className="trend-pair">
              {(['new', 'resolved'] as const).map((cls) => (
                <button key={cls} type="button" className="trend-col" onClick={() => onSelect(b.key, cls)} title={`${b.label}: ${b.events[cls]} ${cls}`} aria-label={`${b.label}: ${b.events[cls]} ${cls}`}>
                  <span className="trend-bar" style={{ height: `${(b.events[cls] / max) * 100}%` }}>
                    <span className={`trend-seg seg-${cls}`} style={{ height: '100%' }} />
                  </span>
                </button>
              ))}
              <span className="trend-label small">{b.label.replace(/^Week of /, '')}</span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
