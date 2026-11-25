import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileChartColumn,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderSearch,
  ListChecks,
  Play,
  Sheet,
  Trash,
  type LucideIcon,
} from 'lucide-react';
import type { QaCategoryId, ReportFormat, ReportOptions, ReportRecord } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatBytes, formatDuration, formatNumber, formatRelativeDay } from '../../lib/format';
import { categoryLabel } from '../../qa/checkCatalog';
import { DEFAULT_REPORT_OPTIONS } from '../../qa/reportFormatters';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { Badge, FileStatusBadge } from '../../components/Badges';
import { BarList, SeverityBar, SeverityLegend } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { Checkbox, Field, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, EmptyState, PageHeader } from '../../components/Layout';

const FORMATS: { id: ReportFormat; label: string; ext: string; icon: LucideIcon; description: string }[] = [
  { id: 'xlsx', label: 'Excel', ext: '.xlsx', icon: FileSpreadsheet, description: 'Summary and issue sheets with filters, for project managers and reviewers.' },
  { id: 'csv', label: 'CSV', ext: '.csv', icon: Sheet, description: 'Flat issue list (UTF-8) for spreadsheets, scripts or other QA tools.' },
  { id: 'html', label: 'HTML', ext: '.html', icon: FileCode, description: 'Self-contained report to share by email or open in any browser.' },
  { id: 'pdf', label: 'PDF', ext: '.pdf', icon: FileText, description: 'Print-ready summary for clients and delivery records.' },
];

const FORMAT_ICON: Record<ReportFormat, LucideIcon> = { xlsx: FileSpreadsheet, csv: Sheet, html: FileCode, pdf: FileText };

function slug(text: string): string {
  return text.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

export function ReportsScreen() {
  const runs = useAppStore((s) => s.runs);
  const currentRunId = useAppStore((s) => s.currentRunId);
  const reports = useAppStore((s) => s.reports);
  const settings = useAppStore((s) => s.settings);
  const generateReport = useAppStore((s) => s.generateReport);
  const downloadReport = useAppStore((s) => s.downloadReport);
  const deleteReport = useAppStore((s) => s.deleteReport);
  const openRun = useAppStore((s) => s.openRun);
  const openProject = useAppStore((s) => s.openProject);
  const recent = useAppStore((s) => s.recentProjects);
  const project = useAppStore((s) => s.project);
  const startRun = useAppStore((s) => s.startRun);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);

  const [runId, setRunId] = useState<string>(currentRunId ?? runs[0]?.id ?? '');
  const [format, setFormat] = useState<ReportFormat>(settings.defaultReportFormat);
  const [options, setOptions] = useState<ReportOptions>(DEFAULT_REPORT_OPTIONS);
  const [folder, setFolder] = useState(settings.defaultReportFolder);
  const [fileName, setFileName] = useState('');
  const [generating, setGenerating] = useState(false);
  const run = runs.find((r) => r.id === runId);

  useEffect(() => {
    if (!runs.some((r) => r.id === runId) && runs[0]) setRunId(currentRunId ?? runs[0].id);
  }, [runs, runId, currentRunId]);

  useEffect(() => {
    if (run) setFileName(slug(`${run.projectName}_QA_Run${run.number}${options.statuses === 'open' ? '_open-issues' : ''}`));
  }, [run, options.statuses]);

  const setOption = <K extends keyof ReportOptions>(key: K, value: ReportOptions[K]) => setOptions((o) => ({ ...o, [key]: value }));
  const formatInfo = FORMATS.find((f) => f.id === format)!;

  const generate = async () => {
    if (!run || !fileName.trim()) return;
    setGenerating(true);
    await generateReport({ runId: run.id, format, fileName: fileName.trim(), outputFolder: folder, options });
    setGenerating(false);
  };

  const openResults = async (targetRunId: string) => {
    const target = runs.find((r) => r.id === targetRunId);
    if (!target) return;
    if (target.projectId !== project?.id) {
      const path = recent.find((p) => p.id === target.projectId)?.projectFilePath ?? target.projectFilePath;
      if (!(await openProject(path))) return;
    }
    await openRun(target.id, { navigate: true });
  };

  if (runs.length === 0) {
    return (
      <div className="page">
        <PageHeader title="Reports" subtitle="Export QA results as Excel, CSV, HTML or PDF." />
        <Card>
          <EmptyState icon={FileChartColumn} title="No QA runs to report on" description="Run a QA check first; every completed run can be exported." actions={<Button variant="primary" icon={Play} onClick={() => void startRun()} disabled={!project}>Run QA Check</Button>} />
        </Card>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Reports" subtitle="Export QA results for clients, translators and project records. Reports are written to a separate folder, never into the Trados project." />

      <Card title="Create report" icon={FileChartColumn}>
        <div className="format-tiles" role="radiogroup" aria-label="Report format">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className={cx('format-tile', format === f.id && 'is-selected')} onClick={() => setFormat(f.id)}>
              <f.icon size={22} aria-hidden />
              <span className="format-tile-text">
                <span className="format-tile-title">
                  {f.label} <span className="muted">{f.ext}</span>
                </span>
                <span className="format-tile-desc">{f.description}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="report-form">
          <Field label="QA run">
            <Select
              value={runId}
              onChange={setRunId}
              aria-label="QA run"
              options={runs.map((r) => ({
                value: r.id,
                label: `${r.projectName} · Run #${r.number} · ${formatRelativeDay(r.completedAt)} · ${formatNumber(r.summary.totalIssues)} issues`,
              }))}
            />
          </Field>
          <Field label="Issues to include">
            <SegmentedControl<ReportOptions['statuses']>
              value={options.statuses}
              onChange={(statuses) => setOption('statuses', statuses)}
              ariaLabel="Issues to include"
              options={[
                { value: 'excludeIgnored', label: 'All except ignored' },
                { value: 'open', label: 'Open only' },
                { value: 'all', label: 'Everything' },
              ]}
            />
          </Field>
          <Field label="Contents" className="span-2">
            <div className="check-grid">
              <Checkbox checked={options.includeSummary} onChange={(v) => setOption('includeSummary', v)} label="Summary and statistics" />
              <Checkbox checked={options.includeFileBreakdown} onChange={(v) => setOption('includeFileBreakdown', v)} label="Per-file breakdown" />
              <Checkbox checked={options.includeIssueList} onChange={(v) => setOption('includeIssueList', v)} label="Issue list" />
              <Checkbox checked={options.includeSourceTarget} onChange={(v) => setOption('includeSourceTarget', v)} label="Source and translation text" disabled={!options.includeIssueList} />
              <Checkbox checked={options.includeSuggestions} onChange={(v) => setOption('includeSuggestions', v)} label="Suggested corrections" disabled={!options.includeIssueList} />
              <Checkbox checked={options.includeNotes} onChange={(v) => setOption('includeNotes', v)} label="Reviewer notes" disabled={!options.includeIssueList} />
            </div>
          </Field>
          <Field label="Output folder">
            <div className="inline-fields">
              <TextInput value={folder} onChange={(e) => setFolder(e.target.value)} className="grow mono-input" />
              <IconButton
                icon={FolderSearch}
                label="Choose folder"
                variant="secondary"
                onClick={async () => {
                  if (!services.platform.pickFolder) return toast({ tone: 'info', title: 'Folder picker', description: 'Available in Trados Studio.' });
                  const chosen = await services.platform.pickFolder(folder);
                  if (chosen) setFolder(chosen);
                }}
              />
            </div>
          </Field>
          <Field label="File name">
            <TextInput value={fileName} onChange={(e) => setFileName(e.target.value)} suffix={formatInfo.ext} className="mono-input" />
          </Field>
        </div>
        <div className="report-footer">
          <span className="muted small">
            {services.mode === 'mock'
              ? 'Demo data: no file is written.'
              : services.platform.saveReportFile
                ? 'The report is saved in the output folder. Show in folder opens it; Download saves another copy.'
                : format === 'pdf' && !services.platform.printToPdf
                  ? 'PDF reports need Trados Studio. Create an HTML report and print it from the browser.'
                  : 'Download the report from the list of generated reports.'}
          </span>
          <Button variant="primary" icon={FileChartColumn} loading={generating} disabled={!run || !fileName.trim()} onClick={() => void generate()}>
            Generate {formatInfo.label} report
          </Button>
        </div>
      </Card>

      <div className="grid-reports">
        {run && <ReportPreview runId={run.id} options={options} />}
        <Card title="Generated reports" subtitle={`${reports.length} report${reports.length === 1 ? '' : 's'}`} padded={false}>
          {reports.length === 0 ? (
            <div className="empty-inline pad">No reports generated yet.</div>
          ) : (
            <ul className="report-list">
              {reports.map((report) => (
                <ReportRow
                  key={report.id}
                  report={report}
                  onDownload={() => void downloadReport(report)}
                  onReveal={() =>
                    report.saved
                      ? void services.platform.revealInFolder(report.outputPath)
                      : toast({ tone: 'info', title: services.mode === 'mock' ? 'Mock report' : 'Not saved to a folder', description: services.mode === 'mock' ? `Would be saved as ${report.outputPath}` : 'This report is downloaded on request: use Download.' })
                  }
                  onDelete={async () => {
                    if (await confirm({ title: 'Remove report from list?', message: `“${report.fileName}” is removed from this list.`, confirmLabel: 'Remove', tone: 'danger' })) await deleteReport(report.id);
                  }}
                />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Previous QA runs" subtitle="All projects" padded={false}>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Run</th>
                <th>Completed</th>
                <th>Profile</th>
                <th className="num">Files</th>
                <th className="num">Issues</th>
                <th style={{ width: 140 }}>Severity</th>
                <th className="num">Duration</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className={cx(r.id === runId && 'is-selected')}>
                  <td className="truncate-cell">{r.projectName}</td>
                  <td className="num">#{r.number}</td>
                  <td>{formatRelativeDay(r.completedAt)}</td>
                  <td className="truncate-cell">
                    {r.profileName}
                    {r.aiAssisted && <Badge tone="accent">AI</Badge>}
                  </td>
                  <td className="num">{r.summary.filesChecked}</td>
                  <td className="num">{formatNumber(r.summary.totalIssues)}</td>
                  <td>
                    <SeverityBar errors={r.summary.errors} warnings={r.summary.warnings} infos={r.summary.infos} height={6} />
                  </td>
                  <td className="num muted">{formatDuration(r.summary.durationMs)}</td>
                  <td className="align-end nowrap">
                    <Button variant="ghost" size="sm" icon={ListChecks} onClick={() => void openResults(r.id)}>
                      Results
                    </Button>
                    <Button variant="ghost" size="sm" icon={FileChartColumn} onClick={() => setRunId(r.id)}>
                      Report
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function ReportRow({ report, onDownload, onReveal, onDelete }: { report: ReportRecord; onDownload: () => void; onReveal: () => void; onDelete: () => void }) {
  const Icon = FORMAT_ICON[report.format];
  const downloadable = services.reports.canDownload(report);
  return (
    <li className="report-item">
      <Icon size={20} className="report-icon" aria-hidden />
      <div className="report-text">
        <div className="report-name truncate" title={report.outputPath}>
          {report.fileName}
        </div>
        <div className="report-meta muted">
          {report.projectName} · Run #{report.runNumber} · {formatRelativeDay(report.createdAt)} · {formatBytes(report.sizeBytes)} · {formatNumber(report.issueCount)} issues
        </div>
      </div>
      <div className="report-actions">
        {downloadable && <IconButton icon={Download} label="Download" onClick={onDownload} />}
        <IconButton icon={FolderOpen} label="Show in folder" onClick={onReveal} />
        <IconButton icon={Trash} label="Remove from list" onClick={onDelete} />
      </div>
    </li>
  );
}

function ReportPreview({ runId, options }: { runId: string; options: ReportOptions }) {
  const run = useAppStore((s) => s.runs.find((r) => r.id === runId));
  const categories = useMemo(
    () =>
      run
        ? (Object.entries(run.summary.byCategory) as [QaCategoryId, number][])
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([id, value]) => ({ id, label: categoryLabel(id), value }))
        : [],
    [run],
  );
  if (!run) return null;
  const worstFiles = [...run.files].sort((a, b) => b.errors - a.errors || b.warnings - a.warnings).slice(0, 5);
  return (
    <Card title="Report preview" subtitle={`${run.projectName} · Run #${run.number}`} className="report-preview">
      <div className="preview-doc">
        <div className="preview-head">
          <div>
            <div className="preview-title">QA report · {run.projectName}</div>
            <div className="muted small">
              {run.sourceLanguage} → {run.targetLanguages.join(', ')} · {formatRelativeDay(run.completedAt)} · profile “{run.profileName}”
            </div>
          </div>
          <Badge tone={run.summary.errors > 0 ? 'error' : 'success'}>{run.summary.errors > 0 ? `${formatNumber(run.summary.errors)} critical` : 'No critical issues'}</Badge>
        </div>
        {options.includeSummary && (
          <>
            <div className="preview-stats">
              <div>
                <span className="muted">Files</span>
                <strong className="num">{run.summary.filesChecked}</strong>
              </div>
              <div>
                <span className="muted">Segments</span>
                <strong className="num">{formatNumber(run.summary.segmentsChecked)}</strong>
              </div>
              <div>
                <span className="muted">Issues</span>
                <strong className="num">{formatNumber(run.summary.totalIssues)}</strong>
              </div>
              <div>
                <span className="muted">Checks passed</span>
                <strong className="num">
                  {run.summary.checksPassed}/{run.summary.checksRun}
                </strong>
              </div>
            </div>
            <div className="preview-sev">
              <SeverityBar errors={run.summary.errors} warnings={run.summary.warnings} infos={run.summary.infos} height={10} />
              <SeverityLegend />
            </div>
            <div className="preview-section">
              <h4>Top categories</h4>
              <BarList items={categories} />
            </div>
          </>
        )}
        {options.includeFileBreakdown && (
          <div className="preview-section">
            <h4>Files with most issues</h4>
            <table className="table compact">
              <tbody>
                {worstFiles.map((f) => (
                  <tr key={f.fileId}>
                    <td className="file-cell">
                      <FileName name={f.fileName} />
                    </td>
                    <td className="num">{f.errors} E</td>
                    <td className="num">{f.warnings} W</td>
                    <td>
                      <FileStatusBadge status={f.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {options.includeIssueList && (
          <div className="preview-section muted small">
            + Issue list ({options.statuses === 'open' ? 'open issues' : options.statuses === 'all' ? 'all issues' : 'all except ignored'})
            {options.includeSourceTarget ? ', with source and translation' : ''}
            {options.includeSuggestions ? ', suggestions' : ''}
            {options.includeNotes ? ', reviewer notes' : ''}.
          </div>
        )}
      </div>
    </Card>
  );
}
