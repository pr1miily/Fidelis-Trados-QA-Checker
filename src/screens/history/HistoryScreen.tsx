import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CircleCheck, CircleMinus, CircleX, FileWarning, Files, History, ListChecks, Play, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import type { QaIssue, QaRun, Severity } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatDateTime, formatNumber } from '../../lib/format';
import { checkLabel } from '../../qa/configuration';
import { fileScanStates } from '../../qa/fileScan';
import { CLASS_LABEL, HISTORY_CLASSES, compareRuns, type ComparedFinding, type FileChange, type FileComparison, type HistoryClass } from '../../qa/history';
import { useAppStore } from '../../state/appStore';
import { useHistoryStore, useProjectHistory, type HistoryTab } from '../../state/historyStore';
import { SEVERITY_META, SeverityBadge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { KpiTile, SeverityBar } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { FilterDropdown } from '../../components/FilterDropdown';
import { SearchInput, SegmentedControl, Select } from '../../components/FormControls';
import { Card, CatLoader, EmptyState, PageHeader } from '../../components/Layout';
import { NoProjectState } from '../../components/NoProjectState';
import { SegmentText } from '../../components/SegmentText';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { FindingHistory } from './FindingHistory';

const FILE_CHANGE: Record<FileChange, { label: string; tone: string; title: string }> = {
  added: { label: 'First scan', tone: 'is-new', title: 'No earlier successful scan of this file: its findings are new' },
  replaced: { label: 'Replaced', tone: 'is-changed', title: 'Added again under another Trados file id (same name and language): compared with the earlier file' },
  changed: { label: 'Content changed', tone: 'is-changed', title: 'Its SHA-256 differs from the previous scan: the file was updated (an edit, a return package, a new delivery)' },
  unchanged: { label: 'Unchanged', tone: 'is-persisting', title: 'Same SHA-256 as the previous scan' },
  unknown: { label: 'Change not known', tone: 'is-muted', title: 'The previous scan was made before Fidelis recorded file fingerprints (SHA-256): whether the file changed is not known' },
  removed: { label: 'Removed', tone: 'is-muted', title: 'No longer in the project: its findings are not compared' },
  failed: { label: 'Scan failed', tone: 'is-recurring', title: 'This run could not read the file: its findings are not compared, nothing is resolved' },
  notScanned: { label: 'Not in this run', tone: 'is-muted', title: 'This run did not check the file (a run on selected files): its findings are not compared' },
};
const REASON_LABEL = { translation: 'translation', message: 'finding text', severity: 'severity', category: 'category', location: 'segment' } as const;
const findingKey = (f: ComparedFinding) => `${f.class}:${(f.current ?? f.previous)!.id}`;
const runOption = (r: QaRun) => ({ value: r.id, label: `Run #${r.number}`, meta: formatDateTime(r.completedAt) });

/**
 * QA History: a run of the open project compared, finding by finding, with the previous successful scan of each of its
 * files (or with a run picked): new, recurring, changed, persisting and resolved findings; each file's change since its
 * previous scan and whether it needs QA again; every run kept, over time. Read only: review statuses, files and
 * projects are not changed.
 */
export function HistoryScreen() {
  const project = useAppStore((s) => s.project);
  const runsAll = useAppStore((s) => s.runs);
  const customRules = useAppStore((s) => s.config.customRules);
  const startRun = useAppStore((s) => s.startRun);
  const showInTranslation = useAppStore((s) => s.openInTranslation);
  const openRun = useAppStore((s) => s.openRun);
  const appCurrentRunId = useAppStore((s) => s.currentRunId);
  const { history, progress, error } = useProjectHistory();
  const view = useHistoryStore();
  const splitRef = useRef<HTMLDivElement>(null);
  const panel = usePanelWidth('martell.historyPanelWidth');

  // The files' SHA-256 now, to tell which changed since their last scan (inside Trados and on local data).
  const projectRuns = useMemo(() => runsAll.filter((r) => r.projectId === project?.id), [runsAll, project?.id]);
  const [hashes, setHashes] = useState<Map<string, string | undefined> | null>(null);
  useEffect(() => {
    setHashes(null);
    if (!project || !services.fingerprints || project.files.length === 0) return;
    let current = true;
    services.fingerprints(project.files.map((f) => f.path)).then(
      (list) => current && setHashes(new Map(list.map((f) => [f.path, f.sha256]))),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [project, projectRuns.length]);
  const scans = useMemo(() => fileScanStates(project?.files ?? [], projectRuns, hashes), [project, projectRuns, hashes]);
  const needsQa = useMemo(() => (project?.files ?? []).filter((f) => ['changed', 'notScanned', 'failed'].includes(scans.get(f.id)?.status ?? 'notScanned')), [project, scans]);

  const runs = history?.runs ?? [];
  const current = runs.find((r) => r.id === view.currentRunId) ?? runs[runs.length - 1];
  const previous = view.previousRunId ? runs.find((r) => r.id === view.previousRunId && current && r.completedAt < current.completedAt) : undefined;
  const comparison = useMemo(() => (history && current ? compareRuns(history, current.id, previous?.id, project?.files.map((f) => f.id)) : null), [history, current, previous, project]);

  const rows = useMemo(() => {
    if (!comparison) return [];
    const needle = view.search.trim().toLowerCase();
    const rank = Object.fromEntries(HISTORY_CLASSES.map((c, i) => [c, i]));
    return comparison.findings
      .filter((f) => (!view.classes.length || view.classes.includes(f.class)) && (!view.severities.length || view.severities.includes((f.current ?? f.previous)!.severity)))
      .filter((f) => {
        if (!needle) return true;
        const i = (f.current ?? f.previous)!;
        return [i.fileName, i.source, i.target, f.previous?.target ?? '', i.message].some((t) => t.toLowerCase().includes(needle));
      })
      .sort((a, b) => rank[a.class] - rank[b.class] || (a.current ?? a.previous)!.fileName.localeCompare((b.current ?? b.previous)!.fileName) || (a.current ?? a.previous)!.segmentNumber - (b.current ?? b.previous)!.segmentNumber);
  }, [comparison, view.search, view.classes, view.severities]);
  const selected = rows.find((f) => findingKey(f) === view.selected) ?? null;

  if (!project) {
    return (
      <div className="page">
        <PageHeader title="QA History" />
        <Card>
          <NoProjectState description="Select a Trados project to see its QA runs compared over time." />
        </Card>
      </div>
    );
  }
  if (!history) {
    return (
      <div className="page">
        <PageHeader title="QA History" subtitle={project.name} />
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
  if (!current || !comparison) {
    return (
      <div className="page">
        <PageHeader title="QA History" subtitle={project.name} />
        <Card>
          <EmptyState
            icon={History}
            title="No QA run yet"
            description={`Each QA run of ${project.name} is kept, and each new run is compared with the previous scan of each file.`}
            actions={
              <Button variant="primary" icon={Play} onClick={() => void startRun()}>
                Run QA Check
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const c = comparison;
  const sev = (s: Severity) => {
    const d = c.severity.current[s] - c.severity.previous[s];
    return `${SEVERITY_META[s].label} ${formatNumber(c.severity.previous[s])} → ${formatNumber(c.severity.current[s])}${d ? ` (${d > 0 ? '+' : ''}${d})` : ''}`;
  };
  const toggleClass = (cls: HistoryClass) => view.update({ tab: 'findings', classes: view.classes.length === 1 && view.classes[0] === cls ? [] : [cls], selected: null });
  const onlyClass = (cls: HistoryClass) => view.classes.length === 1 && view.classes[0] === cls;
  const failedFiles = c.files.filter((f) => f.change === 'failed').length;
  const openInTranslation = (issue: QaIssue, runId: string) => {
    void openRun(runId, { navigate: false }).then(() => {
      showInTranslation(issue.id);
    });
  };

  const findingColumns: Column<ComparedFinding>[] = [
    { id: 'class', header: 'Change', width: '112px', cell: (f) => <HistoryChip cls={f.class} /> },
    { id: 'severity', header: 'Sev.', width: '56px', cell: (f) => <SeverityBadge severity={(f.current ?? f.previous)!.severity} compact /> },
    { id: 'file', header: 'File', width: 'minmax(110px, 0.8fr)', hideBelow: 1000, cell: (f) => <FileName name={(f.current ?? f.previous)!.fileName} /> },
    { id: 'segment', header: 'Seg.', width: '56px', align: 'end', cell: (f) => <span className="num">{(f.current ?? f.previous)!.segmentNumber}</span> },
    { id: 'source', header: 'Source', width: 'minmax(130px, 1.1fr)', cell: (f) => <SegmentText text={(f.current ?? f.previous)!.source} /> },
    {
      id: 'previous',
      header: 'Previous translation',
      width: 'minmax(130px, 1fr)',
      hideBelow: 760,
      cell: (f) => (f.previous ? <SegmentText text={f.previous.target} /> : <span className="muted small">—</span>),
    },
    { id: 'current', header: 'Current translation', width: 'minmax(130px, 1fr)', cell: (f) => (f.current ? <SegmentText text={f.current.target} /> : <span className="muted small">— (no finding now)</span>) },
    {
      id: 'issue',
      header: 'Issue',
      width: 'minmax(140px, 1fr)',
      cell: (f) => {
        const i = (f.current ?? f.previous)!;
        return (
          <span className="issue-cell">
            <span className="issue-msg">{i.message}</span>
            <span className="issue-check">
              {checkLabel(i.checkId, customRules)}
              {f.reasons.length > 0 && ` · changed: ${f.reasons.map((r) => REASON_LABEL[r]).join(', ')}`}
            </span>
          </span>
        );
      },
    },
  ];

  const fileRows = [...c.files].sort((a, b) => attention(b) - attention(a) || a.fileName.localeCompare(b.fileName));
  function attention(f: FileComparison) {
    const now = scans.get(project!.files.find((p) => p.id === f.key || p.name === f.fileName)?.id ?? '')?.status;
    return (now === 'changed' ? 8 : 0) + (f.change === 'failed' ? 6 : 0) + (f.counts.new + f.counts.recurring > 0 ? 4 : 0) + (f.change === 'changed' || f.change === 'replaced' ? 2 : 0);
  }
  const fileColumns: Column<FileComparison>[] = [
    { id: 'file', header: 'File', width: 'minmax(160px, 1.4fr)', cell: (f) => <FileName name={f.fileName} /> },
    {
      id: 'change',
      header: 'Since previous scan',
      width: '150px',
      cell: (f) => (
        <span className={cx('history-chip', FILE_CHANGE[f.change].tone)} title={FILE_CHANGE[f.change].title}>
          {FILE_CHANGE[f.change].label}
        </span>
      ),
    },
    {
      id: 'now',
      header: 'Now',
      width: '150px',
      headerTitle: 'The file as it is now, against its last scan (SHA-256)',
      cell: (f) => {
        const file = project.files.find((p) => p.id === f.key) ?? project.files.find((p) => p.name === f.fileName);
        const s = file ? scans.get(file.id)?.status : undefined;
        if (!file) return <span className="muted small">Not in the project</span>;
        if (s === 'changed') return <span className="history-chip is-recurring">Changed since · re-QA</span>;
        if (s === 'failed') return <span className="history-chip is-recurring">Scan failed · re-QA</span>;
        if (s === 'notScanned') return <span className="history-chip is-new">Not scanned</span>;
        return <span className="muted small">{hashes ? 'Unchanged since its scan' : services.fingerprints ? 'Checking…' : '—'}</span>;
      },
    },
    { id: 'scans', header: 'Scans', width: '150px', hideBelow: 900, cell: (f) => <span className="small muted">{f.previousRun ? `#${f.previousRun.number}` : '—'} → {f.currentRun ? `#${f.currentRun.number}` : '—'}</span> },
    { id: 'findings', header: 'Findings', width: '96px', align: 'end', cell: (f) => <span className="num small">{formatNumber(f.previousFindings)} → {f.currentRun ? formatNumber(f.currentFindings) : '—'}</span> },
    {
      id: 'classes',
      header: 'New · recurring · resolved',
      width: 'minmax(160px, 0.9fr)',
      cell: (f) => (
        <span className="history-counts small">
          {f.counts.new > 0 && <span className="history-chip is-new">{f.counts.new} new</span>}
          {f.counts.recurring > 0 && <span className="history-chip is-recurring">{f.counts.recurring} recurring</span>}
          {f.counts.changed > 0 && <span className="history-chip is-changed">{f.counts.changed} changed</span>}
          {f.counts.resolved > 0 && <span className="history-chip is-resolved">{f.counts.resolved} resolved</span>}
          {f.notCompared > 0 && <span className="muted">{f.notCompared} not compared</span>}
        </span>
      ),
    },
  ];

  const runRows = [...runs].reverse();
  const totals = (r: QaRun) => r.summary.errors + r.summary.warnings + r.summary.infos;
  const runColumns: Column<QaRun>[] = [
    { id: 'run', header: 'Run', width: '70px', cell: (r) => <strong className="num">#{r.number}</strong> },
    { id: 'date', header: 'Date', width: '150px', cell: (r) => <span className="small">{formatDateTime(r.completedAt)}</span> },
    { id: 'profile', header: 'QA profile', width: 'minmax(110px, 0.8fr)', hideBelow: 900, cell: (r) => <span className="small">{r.profileName}</span> },
    {
      id: 'files',
      header: 'Files',
      width: '120px',
      cell: (r) => (
        <span className="small">
          {formatNumber(r.files.length)}
          {r.fileScope ? ` of ${r.fileScope.total}` : ''}
          {r.failedFiles?.length ? <span className="tone-error-text"> · {r.failedFiles.length} failed</span> : ''}
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      width: 'minmax(180px, 1fr)',
      cell: (r) => {
        const index = runs.indexOf(r);
        const before = index > 0 ? runs[index - 1] : undefined;
        const d = before ? totals(r) - totals(before) : 0;
        return (
          <span className="history-run-findings">
            <span className="num small">
              {formatNumber(totals(r))}
              {before && d !== 0 && <span className={d > 0 ? 'tone-error-text' : 'tone-success-text'}> ({d > 0 ? '+' : ''}{d})</span>}
            </span>
            <SeverityBar errors={r.summary.errors} warnings={r.summary.warnings} infos={r.summary.infos} />
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      width: '230px',
      cell: (r) => {
        const index = runs.indexOf(r);
        return (
          <span className="history-run-actions">
            <Button size="sm" variant={r.id === current.id ? 'primary' : 'secondary'} onClick={() => view.update({ currentRunId: r.id, previousRunId: null, tab: 'findings', selected: null })} title="Compare this run with the previous scan of each of its files">
              {r.id === current.id ? 'Looked at' : 'Look at'}
            </Button>
            {index < runs.indexOf(current) && (
              <Button size="sm" variant={previous?.id === r.id ? 'primary' : 'ghost'} onClick={() => view.update({ previousRunId: r.id, tab: 'findings', selected: null })} title={`Compare Run #${current.number} with this run`}>
                {previous?.id === r.id ? 'Compared with' : 'Compare with'}
              </Button>
            )}
          </span>
        );
      },
    },
  ];

  return (
    <div className="page page-history">
      <PageHeader
        title="QA History"
        subtitle={`${project.name} · ${runs.length} run${runs.length === 1 ? '' : 's'} kept · findings compared one by one, never by totals`}
        actions={
          needsQa.length > 0 ? (
            <Button variant="primary" icon={RotateCcw} onClick={() => void startRun({ fileIds: needsQa.map((f) => f.id) })} title="Changed since their last scan, not scanned yet, or their last scan failed: unchanged files are not checked again">
              Re-QA {needsQa.length} file{needsQa.length === 1 ? '' : 's'}
            </Button>
          ) : (
            <span className="muted small">{hashes || !services.fingerprints ? 'Every file is unchanged since its last scan' : 'Checking the files for changes…'}</span>
          )
        }
      />

      <div className="results-toolbar is-bar history-compare">
        <span className="filter-trigger-label">Compare</span>
        <Select aria-label="Run looked at" value={current.id} onChange={(id) => view.update({ currentRunId: id, previousRunId: null, selected: null })} options={[...runs].reverse().map(runOption)} />
        <ArrowRight size={14} className="muted" aria-hidden />
        <span className="filter-trigger-label">with</span>
        <Select
          aria-label="Compared with"
          value={previous?.id ?? ''}
          onChange={(id) => view.update({ previousRunId: id || null, selected: null })}
          options={[{ value: '', label: 'Previous scan of each file' }, ...runs.filter((r) => r.completedAt < current.completedAt).reverse().map(runOption)]}
        />
        {current.id !== appCurrentRunId && (
          <Button size="sm" variant="ghost" onClick={() => void openRun(current.id, { navigate: true })}>
            Open in QA Results
          </Button>
        )}
      </div>

      <div className="kpi-row kpi-row-history">
        <KpiTile label="Previous findings" value={c.previousFindings} icon={History} sublabel={previous ? `Run #${previous.number}` : 'Previous scan of each file'} />
        <KpiTile label="Current findings" value={c.currentFindings} icon={ListChecks} sublabel={`Run #${current.number}`} />
        <KpiTile label="New" value={c.counts.new} icon={Sparkles} tone={c.counts.new ? 'error' : undefined} onClick={() => toggleClass('new')} active={onlyClass('new')} sublabel="First detected" />
        <KpiTile label="Recurring" value={c.counts.recurring} icon={RotateCcw} tone={c.counts.recurring ? 'error' : undefined} onClick={() => toggleClass('recurring')} active={onlyClass('recurring')} sublabel="Resolved before, back" />
        <KpiTile label="Changed" value={c.counts.changed} icon={FileWarning} tone={c.counts.changed ? 'warning' : undefined} onClick={() => toggleClass('changed')} active={onlyClass('changed')} sublabel="Still there, different" />
        <KpiTile label="Persisting" value={c.counts.persisting} icon={CircleMinus} tone={c.counts.persisting ? 'warning' : undefined} onClick={() => toggleClass('persisting')} active={onlyClass('persisting')} sublabel="Unresolved" />
        <KpiTile label="Resolved" value={c.counts.resolved} icon={CircleCheck} tone="success" onClick={() => toggleClass('resolved')} active={onlyClass('resolved')} sublabel="Fixed since" />
        <KpiTile label="Not compared" value={c.notCompared} icon={CircleX} sublabel="Not checked in both" title="Findings of a check that ran in one scan only, of a segment outside the QA scope of one scan, or of files not read in both" />
      </div>

      <div className="history-notes">
        <span className="small">{(['error', 'warning', 'info'] as Severity[]).map(sev).join(' · ')}</span>
        {c.checksOnlyBefore.length + c.checksOnlyNow.length > 0 && (
          <span className="inline-note is-warning small">
            <TriangleAlert size={13} aria-hidden /> Different checks: {c.checksOnlyBefore.length > 0 && `${c.checksOnlyBefore.map((id) => checkLabel(id, customRules)).join(', ')} only in the previous scan`}
            {c.checksOnlyBefore.length > 0 && c.checksOnlyNow.length > 0 && '; '}
            {c.checksOnlyNow.length > 0 && `${c.checksOnlyNow.map((id) => checkLabel(id, customRules)).join(', ')} only in this run`}: their findings are not compared.
          </span>
        )}
        {failedFiles > 0 && (
          <span className="inline-note is-warning small">
            <TriangleAlert size={13} aria-hidden /> {failedFiles} file{failedFiles === 1 ? '' : 's'} could not be read by this run: nothing in {failedFiles === 1 ? 'it' : 'them'} is counted as resolved.
          </span>
        )}
      </div>

      <div className="results-tabs">
        <SegmentedControl<HistoryTab>
          value={view.tab}
          onChange={(tab) => view.update({ tab })}
          ariaLabel="QA history view"
          options={[
            { value: 'findings', label: 'Findings', count: c.findings.length },
            { value: 'files', label: 'Files', count: c.files.length },
            { value: 'runs', label: 'Runs', count: runs.length },
          ]}
        />
      </div>

      {view.tab === 'findings' && (
        <>
          <div className="results-toolbar is-bar">
            <SearchInput value={view.search} onChange={(search) => view.update({ search })} placeholder="Search source, translations, issue or file" className="results-search" />
            <FilterDropdown label="Change" options={HISTORY_CLASSES.map((cls) => ({ value: cls, label: CLASS_LABEL[cls], count: c.counts[cls] }))} selected={view.classes} onChange={(classes) => view.update({ classes })} width={220} />
            <FilterDropdown
              label="Severity"
              options={(['error', 'warning', 'info'] as Severity[]).map((s) => ({ value: s, label: SEVERITY_META[s].label, count: c.findings.filter((f) => (f.current ?? f.previous)!.severity === s).length }))}
              selected={view.severities}
              onChange={(severities) => view.update({ severities })}
              width={200}
            />
            <span className="results-count muted">
              <strong className="num">{formatNumber(rows.length)}</strong> of <span className="num">{formatNumber(c.findings.length)}</span> findings
            </span>
          </div>
          <div className={cx('results-split history-split', selected && 'has-inspector')} ref={splitRef} style={panel.style}>
            <div className="results-table card">
              <DataTable
                rows={rows}
                columns={findingColumns}
                rowKey={findingKey}
                rowHeight={56}
                ariaLabel="Findings compared"
                selectedKey={selected ? findingKey(selected) : null}
                onSelect={(f) => view.update({ selected: findingKey(f) })}
                onActivate={(f) => view.update({ selected: findingKey(f) })}
                rowClassName={(f) => `history-row is-${f.class}`}
                empty={<EmptyState compact icon={ListChecks} title={c.findings.length ? 'No findings match the filters' : 'No findings in either scan'} description={c.findings.length ? 'Adjust or clear the filters.' : 'Every check that ran in both scans passed.'} />}
              />
            </div>
            {selected && <SplitHandle containerRef={splitRef} width={panel.width} onChange={panel.setWidth} />}
            {selected && (
              <aside className="inspector" aria-label="Finding history">
                <div className="inspector-header">
                  <div className="inspector-badges">
                    <HistoryChip cls={selected.class} />
                    <SeverityBadge severity={(selected.current ?? selected.previous)!.severity} />
                  </div>
                  <div className="inspector-nav">
                    <IconButton icon={CircleX} label="Close details" size="sm" onClick={() => view.update({ selected: null })} />
                  </div>
                </div>
                <div className="inspector-body">
                  <h2 className="inspector-title">{(selected.current ?? selected.previous)!.message}</h2>
                  <p className="muted small">
                    <FileName name={(selected.current ?? selected.previous)!.fileName} /> · {checkLabel((selected.current ?? selected.previous)!.checkId, customRules)}
                  </p>
                  <section className="inspector-section">
                    <h3>Source</h3>
                    <div className="segment-box">
                      <SegmentText text={(selected.current ?? selected.previous)!.source} />
                    </div>
                  </section>
                  <section className="inspector-section history-translations">
                    <div>
                      <h3>Previous translation {selected.previousRun && <span className="muted">(Run #{selected.previousRun.number})</span>}</h3>
                      <div className="segment-box">{selected.previous ? <SegmentText text={selected.previous.target} /> : <span className="muted small">No finding in the previous scan</span>}</div>
                    </div>
                    <div>
                      <h3>Current translation {selected.currentRun && <span className="muted">(Run #{selected.currentRun.number})</span>}</h3>
                      <div className="segment-box">{selected.current ? <SegmentText text={selected.current.target} /> : <span className="muted small">No finding now: resolved</span>}</div>
                    </div>
                    {selected.reasons.length > 0 && <p className="small tone-warning-text">Changed: {selected.reasons.map((r) => REASON_LABEL[r]).join(', ')}</p>}
                  </section>
                  <section className="inspector-section">
                    <h3>Over the runs</h3>
                    <FindingHistory history={history} runId={(selected.currentRun ?? selected.previousRun)!.id} issue={(selected.current ?? selected.previous)!} />
                  </section>
                  {selected.current && (
                    <Button variant="secondary" size="sm" icon={ArrowRight} onClick={() => openInTranslation(selected.current!, current.id)}>
                      Open in Translation
                    </Button>
                  )}
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      {view.tab === 'files' && (
        <div className="history-table card">
          <DataTable rows={fileRows} columns={fileColumns} rowKey={(f) => f.key} rowHeight={48} ariaLabel="Files compared" empty={<EmptyState compact icon={Files} title="No files" />} />
        </div>
      )}

      {view.tab === 'runs' && (
        <div className="history-table card">
          <DataTable rows={runRows} columns={runColumns} rowKey={(r) => r.id} rowHeight={52} ariaLabel="QA runs" selectedKey={current.id} />
        </div>
      )}
    </div>
  );
}

function HistoryChip({ cls }: { cls: HistoryClass }) {
  return <span className={cx('history-chip', `is-${cls}`)}>{CLASS_LABEL[cls]}</span>;
}
