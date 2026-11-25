import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Cpu, Database, FileChartColumn, FolderOpen, FolderSearch, ListChecks, Package, PackageCheck, PencilLine, Play, RefreshCw, Trash, type LucideIcon,
  X,
} from 'lucide-react';
import type { ConfirmationStatistics, ProjectFile, ProjectResource, QaRun, TradosProject } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatBytes, formatDate, formatNumber, formatProjectSize, formatRelativeDay } from '../../lib/format';
import { languageName } from '../../lib/languages';
import { useAppStore, withLastRun, type BatchRunState } from '../../state/appStore';
import { summarizeCorrections } from '../../qa/corrections';
import { useProjectRuns } from '../../state/selectors';
import { Button, IconButton } from '../../components/Button';
import { Checkbox, SearchInput, SegmentedControl } from '../../components/FormControls';
import { Card, DefinitionList, EmptyState, LanguagePair, PageHeader, Spinner } from '../../components/Layout';
import { BreakablePath, FileName } from '../../components/FileName';
import { Badge, type BadgeTone } from '../../components/Badges';
import { fileScanStates, type FileScan, type FileScanStatus } from '../../qa/fileScan';
import { NoProjectState } from '../../components/NoProjectState';
import { CreatedDateFilter } from '../../components/CreatedDateFilter';
import { createdLabel, createdMatches, isCreatedFilterActive, localDay, noMatch, NO_CREATED_FILTER } from '../../lib/createdFilter';

const CONFIRMATION_PARTS: { key: keyof ConfirmationStatistics; label: string; className: string }[] = [
  { key: 'signedOff', label: 'Signed off', className: 'conf-signed' },
  { key: 'translationApproved', label: 'Approved', className: 'conf-approved' },
  { key: 'translated', label: 'Translated', className: 'conf-translated' },
  { key: 'draft', label: 'Draft', className: 'conf-draft' },
  { key: 'translationRejected', label: 'Rejected', className: 'conf-rejected' },
  { key: 'notTranslated', label: 'Not translated', className: 'conf-empty' },
];

function ConfirmationBar({ stats, total }: { stats: ConfirmationStatistics; total: number }) {
  const title = CONFIRMATION_PARTS.filter((p) => stats[p.key] > 0)
    .map((p) => `${p.label}: ${formatNumber(stats[p.key])}`)
    .join(' · ');
  return (
    <div className="conf-bar" title={title} role="img" aria-label={title}>
      {CONFIRMATION_PARTS.filter((p) => stats[p.key] > 0).map((p) => (
        <span key={p.key} className={cx('conf-seg', p.className)} style={{ width: `${(stats[p.key] / Math.max(1, total)) * 100}%` }} />
      ))}
    </div>
  );
}

const SCAN_META: Record<FileScanStatus, { label: string; tone: BadgeTone }> = {
  notScanned: { label: 'Not scanned', tone: 'neutral' },
  changed: { label: 'Changed since last scan', tone: 'warning' },
  passed: { label: 'Passed', tone: 'success' },
  findings: { label: 'Findings detected', tone: 'error' },
  failed: { label: 'Scan failed', tone: 'error' },
};

/** A file's state from its last QA scan (fileScanStates). */
function ScanBadge({ scan }: { scan: FileScan | undefined }) {
  if (!scan) return <span className="muted">—</span>;
  const meta = SCAN_META[scan.status];
  const when = scan.runNumber ? `Run #${scan.runNumber}${scan.at ? `, ${formatDate(scan.at)}` : ''}` : 'No QA run has checked this file.';
  const title = scan.status === 'failed' ? `${when}: ${scan.error}` : scan.status === 'findings' ? `${when}: ${formatNumber(scan.issues ?? 0)} findings` : when;
  return (
    <Badge tone={meta.tone} title={title}>
      {meta.label}
      {scan.status === 'findings' && scan.issues ? ` · ${formatNumber(scan.issues)}` : ''}
    </Badge>
  );
}

/** "task-1234567 · 24 rows × 6 columns" for the first worksheet of the source workbook. */
function WorkbookCell({ file }: { file: ProjectFile }) {
  const workbook = file.sourceWorkbook;
  if (!workbook) return <span className="muted">—</span>;
  const sheet = workbook.sheets.find((s) => !s.hidden) ?? workbook.sheets[0];
  const headers = sheet?.headers.filter(Boolean).join(' | ');
  const title = [workbook.path, headers && `Columns: ${headers}`, workbook.sourceColumn && `Source column ${workbook.sourceColumn} · translation column ${workbook.targetColumn ?? '—'}`]
    .filter(Boolean)
    .join('\n');
  return (
    <span className="workbook-cell" title={title}>
      <span className="truncate">{sheet ? sheet.name : workbook.name}</span>
      {sheet && (
        <span className="muted num">
          {formatNumber(sheet.dataRows)} row{sheet.dataRows === 1 ? '' : 's'} × {sheet.columnCount} col{workbook.sheets.length > 1 ? ` · ${workbook.sheets.length} sheets` : ''}
        </span>
      )}
    </span>
  );
}

const live = services.mode === 'live';
const inTrados = services.origin === 'trados';

const RESOURCE_KINDS: Record<ProjectResource['kind'], { label: string; icon: LucideIcon }> = {
  translationMemory: { label: 'Translation memory', icon: Database },
  machineTranslation: { label: 'Translation provider', icon: Cpu },
  termbase: { label: 'Termbase', icon: BookOpen },
};

const RESOURCE_LOCATIONS: Record<ProjectResource['location'], string> = { local: 'Local file', server: 'Server', cloud: 'Cloud', plugin: 'Plug-in' };

function serverName(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Progress and result of Trados batch tasks started from Fidelis, like Trados' Batch Processing window. */
function BatchRunCard({ run, qaRun, files }: { run: BatchRunState; qaRun?: QaRun; files: ProjectFile[] }) {
  const corrected = summarizeCorrections(qaRun, files);
  return (
    <Card
      title="Trados batch tasks"
      icon={PackageCheck}
      subtitle={`${run.running ? 'Running in Trados Studio…' : `${run.result?.status ?? 'Stopped'} · started ${formatRelativeDay(run.startedAt)}`}${run.fileCount ? ` · ${run.fileCount} selected file${run.fileCount === 1 ? '' : 's'}` : ''}`}
    >
      {run.running && (
        <div className="batch-progress" role="progressbar" aria-valuenow={run.percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${Math.max(2, run.percent)}%` }} />
        </div>
      )}
      {run.running && <p className="small muted">{run.message ?? 'Update Main Translation Memories, then Generate Target Translations'}</p>}
      {run.error && <p className="tone-error-text small">{run.error}</p>}
      {run.result && (
        <ul className="batch-tasks">
          {run.result.tasks.map((task) => (
            <li key={task.name}>
              <span className={cx('batch-task-name', task.status === 'Completed' && task.errors === 0 ? 'tone-success-text' : 'tone-error-text')}>
                {task.status === 'Completed' && task.errors === 0 ? '✓' : '✕'} {task.name}
              </span>
              <span className="muted small">
                {task.status} · Errors: {task.errors}, Warnings: {task.warnings}
              </span>
              {task.messages.length > 0 && (
                <ul className="batch-messages small">
                  {task.messages.map((m, i) => (
                    <li key={i} className={m.level === 'Error' ? 'tone-error-text' : m.level === 'Warning' ? 'tone-warning-text' : 'muted'}>
                      {m.file ? <strong>{m.file}: </strong> : null}
                      {m.message}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {run.result.error && <li className="tone-error-text small">{run.result.error}</li>}
        </ul>
      )}
      {qaRun && corrected.files.length > 0 && !run.running && (
        <p className={cx('batch-corrected small', corrected.regenerated === corrected.files.length ? 'tone-success-text' : 'tone-warning-text')}>
          Corrected in QA run #{qaRun.number}: {corrected.segments} segment{corrected.segments === 1 ? '' : 's'} in {corrected.files.length} file{corrected.files.length === 1 ? '' : 's'} ·{' '}
          {corrected.regenerated === corrected.files.length
            ? corrected.files.length === 1 ? 'new target written' : 'new targets written for all of them'
            : `new target written for ${corrected.regenerated} of ${corrected.files.length}`}
          {corrected.files.length > 0 && (
            <span className="muted"> ({corrected.files.map((f) => f.fileName.replace(/\.sdlxliff$/i, '')).slice(0, 3).join(', ')}{corrected.files.length > 3 ? `, +${corrected.files.length - 3} more` : ''})</span>
          )}
        </p>
      )}
      {run.result?.targets && <BatchTargets targets={run.result.targets} />}
      {run.result?.reports && run.result.reports.length > 0 && (
        <div className="batch-reports">
          {run.result.reports.map((report) =>
            report.path ? (
              <Button key={report.path} variant="secondary" size="sm" icon={FileChartColumn} onClick={() => void services.platform.revealInFolder(report.path!)} title={report.path}>
                {report.name} report
              </Button>
            ) : (
              <span key={report.name} className="tone-warning-text small">
                {report.name} report could not be saved: {report.error}
              </span>
            ),
          )}
        </div>
      )}
    </Card>
  );
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Which target files Generate Target Translations actually wrote: Trados can report "Completed" without writing any. */
function BatchTargets({ targets }: { targets: NonNullable<NonNullable<BatchRunState['result']>['targets']> }) {
  const total = targets.created.length + targets.missing.length;
  const recheckTargets = useAppStore((s) => s.recheckTargets);
  const [checking, setChecking] = useState(false);
  return (
    <div className="batch-targets small">
      {targets.missing.length === 0 ? (
        <p className="tone-success-text">
          {targets.created.length} of {total} target files written in {targets.folder}.
        </p>
      ) : (
        <p className="tone-warning-text">
          Trados reported the task as completed, but {targets.missing.length} of {total} target files were not written next to the bilingual files in {targets.folder}. Open the
          Generate Target Translations step in Trados (or its report) to see where the files went or why they were skipped. On a synced or network drive (Google Drive, OneDrive, a share) a new file can show a moment after Trados wrote it: check again.
        </p>
      )}
      <ul className="batch-messages">
        {[...targets.created.map((f) => ({ f, ok: true })), ...targets.missing.map((f) => ({ f, ok: false }))].map(({ f, ok }) => (
          <li key={f} className={ok ? undefined : 'tone-warning-text'}>
            {ok ? '✓' : '✕'} {baseName(f)}
          </li>
        ))}
      </ul>
      {targets.missing.length > 0 && services.batchTasks?.checkTargets && (
        <Button
          variant="ghost"
          size="sm"
          icon={RefreshCw}
          loading={checking}
          onClick={() => {
            setChecking(true);
            void recheckTargets().finally(() => setChecking(false));
          }}
        >
          Check again
        </Button>
      )}
      {targets.folder && (
        <Button variant="ghost" size="sm" icon={FolderOpen} onClick={() => void services.platform.revealInFolder(targets.folder!)}>
          Show target folder
        </Button>
      )}
    </div>
  );
}

/** Translation memories, providers and termbases configured in the Trados project. Listed only: QA does not use them. */
function ResourcesCard({ resources }: { resources: ProjectResource[] }) {
  return (
    <Card title="Translation resources" icon={Database} subtitle="As configured in the Trados project. Fidelis does not connect to servers or plug-ins." padded={false}>
      {resources.length === 0 ? (
        <EmptyState compact title="No translation resources" description="The project has no translation memory, provider or termbase." />
      ) : (
        <div className="resources-table">
          <table className="table compact">
            <colgroup>
              <col />
              <col className="res-secondary" style={{ width: '17%' }} />
              <col className="res-secondary" style={{ width: '20%' }} />
              <col className="res-secondary" style={{ width: '11%' }} />
              <col style={{ width: '9.5rem' }} />
              <col style={{ width: '6.5rem' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Resource</th>
                <th className="res-secondary">Type</th>
                <th className="res-secondary">Location</th>
                <th className="res-secondary">Languages</th>
                <th>Availability</th>
                <th>Used by QA</th>
              </tr>
            </thead>
            <tbody>
              {resources.map((resource, index) => {
                const kind = RESOURCE_KINDS[resource.kind];
                const location = `${RESOURCE_LOCATIONS[resource.location]}${resource.server ? ` · ${serverName(resource.server)}` : ''}`;
                return (
                  <tr key={`${resource.kind}:${resource.uri ?? resource.path ?? resource.name}:${resource.scope}:${index}`} title={resource.note}>
                    <td>
                      <span className="res-name" title={resource.uri ?? resource.path ?? resource.name}>
                        <kind.icon size={14} className="muted inline-icon" aria-hidden /> {resource.name}
                      </span>
                      {/* Shown instead of the Type, Location and Languages columns when the card is narrow. */}
                      <span className="res-sub muted small">
                        {kind.label} · {location} · {resource.scope}
                      </span>
                    </td>
                    <td className="res-secondary">{kind.label}</td>
                    <td className="res-secondary">{location}</td>
                    <td className="res-secondary">{resource.scope}</td>
                    <td>
                      {resource.availability === 'found' ? (
                        <Badge tone="success">File found</Badge>
                      ) : resource.availability === 'missing' ? (
                        <Badge tone="error">File missing</Badge>
                      ) : (
                        <Badge
                          tone="neutral"
                          title={
                            resource.usedByQa && resource.kind === 'termbase'
                              ? 'Opened through Trados when the QA termbase check runs.'
                              : resource.usedByQa && resource.kind === 'translationMemory'
                                ? 'Opened through Trados, read-only, by the TM consistency check and the Translation memory panel.'
                                : 'Fidelis does not connect to cloud services or plug-ins.'
                          }
                        >
                          Not checked
                        </Badge>
                      )}
                      {!resource.enabled && <span className="muted small"> · disabled in Trados</span>}
                    </td>
                    <td>{resource.usedByQa ? 'Yes' : <span className="muted">No</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="conf-legend">
        {services.origin === 'trados'
          ? 'QA reads the bilingual files. Enabled termbases and translation memories (GroupShare included) are searched through Trados, read-only: termbases by the termbase check, translation memories by the TM consistency check (when they are on) and by the panels of the Translation screen; one Trados cannot open is reported as not checked. MT providers and plug-ins are not contacted. Here, local files are only checked for existence.'
          : 'QA reads the bilingual files only. Termbase and translation memory searches need the Fidelis plug-in in Trados Studio, so they are skipped here; MT providers are not contacted. Local files are only checked for existence.'}
      </div>
    </Card>
  );
}

/**
 * Where a project came from, by Trados' ProjectType. A received project package (ImportedFromStudio) is returned
 * with a return package that Trados creates (Home > Create Return Package); Fidelis creates none.
 */
export function projectOrigin(type: string): string {
  switch (type) {
    case 'Standard':
    case 'SingleFile':
      return 'Created in Trados';
    case 'ImportedFromStudio':
      return 'Received as a project package (.sdlppx): create the return package in Trados';
    case 'ServerProject':
      return 'GroupShare project';
    case 'InLanguageCloud':
    case 'DownloadedFromLanguageCloud':
    case 'ImportedFromLanguageCloud':
    case 'PackageSavedToCloud':
      return 'Trados Cloud project';
    default:
      return `Imported (${type.replace(/^ImportedFrom/, '').replace(/([a-z])([A-Z])/g, '$1 $2')})`;
  }
}

export function ProjectsScreen() {
  const recent = useAppStore((s) => s.recentProjects);
  const runs = useAppStore((s) => s.runs);
  const current = useAppStore((s) => s.project);
  const currentRunId = useAppStore((s) => s.currentRunId);
  const languageDisplay = useAppStore((s) => s.settings.languageDisplay);
  const openProject = useAppStore((s) => s.openProject);
  const openDialog = useAppStore((s) => s.openDialog);
  const browseForProject = useAppStore((s) => s.browseForProject);
  const removeRecentProject = useAppStore((s) => s.removeRecentProject);
  const startRun = useAppStore((s) => s.startRun);
  const showIssues = useAppStore((s) => s.showIssues);
  const batchRun = useAppStore((s) => s.batchRun);
  const runFinishTasks = useAppStore((s) => s.runFinishTasks);
  const qaRunning = useAppStore((s) => s.activeRun?.progress.phase === 'running');
  const openRun = useAppStore((s) => s.openRun);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const syncWithTrados = useAppStore((s) => s.syncWithTrados);
  const projectLoading = useAppStore((s) => s.projectLoading);
  const [query, setQuery] = useState('');
  const created = useAppStore((s) => s.projectCreatedFilter);
  const setCreated = useAppStore((s) => s.setProjectCreatedFilter);
  const [selectedId, setSelectedId] = useState<string | undefined>(current?.id ?? recent[0]?.id);
  // The project opened elsewhere (Select Project, Trados, a reload), or opened after this screen: it is the one shown.
  useEffect(() => {
    if (current?.id) setSelectedId(current.id);
  }, [current?.id]);
  const [detail, setDetail] = useState<TradosProject | null>(null);
  const [loading, setLoading] = useState(false);
  // Files selected for a QA run or the batch tasks on some files only.
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  useEffect(() => setSelectedFiles(new Set()), [detail?.id]);
  const toggleFile = (id: string) =>
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const projects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return withLastRun(recent, runs).filter((p) => createdMatches(created, p.createdAt) && (!q || `${p.name} ${p.projectFilePath} ${p.targetLanguages.join(' ')} ${p.customer ?? ''}`.toLowerCase().includes(q)));
  }, [recent, runs, query, created]);
  const withoutDate = useMemo(() => recent.filter((p) => !localDay(p.createdAt)).length, [recent]);

  useEffect(() => {
    if (!selectedId) return;
    if (current?.id === selectedId) {
      setDetail(current);
      return;
    }
    // Inside Trados a project is read only when it is opened (the reader follows the opened project).
    if (inTrados) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    services.projects
      .getProject(selectedId)
      .then((project) => !cancelled && setDetail(project))
      .catch(() => !cancelled && setDetail(null))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [selectedId, current]);

  const detailRuns = useProjectRuns(detail?.id);
  const isCurrent = detail && current?.id === detail.id;
  // The files' SHA-256 now (open project only), to tell which changed since their last scan; read again after a run.
  const [hashes, setHashes] = useState<Map<string, string | undefined> | null>(null);
  const [hashing, setHashing] = useState(false);
  useEffect(() => {
    setHashes(null);
    if (!isCurrent || !detail || !services.fingerprints || detail.files.length === 0) return;
    let cancelled = false;
    setHashing(true);
    services
      .fingerprints(detail.files.map((f) => f.path))
      .then(
        (list) => !cancelled && setHashes(new Map(list.map((f) => [f.path, f.sha256]))),
        () => undefined,
      )
      .finally(() => !cancelled && setHashing(false));
    return () => {
      cancelled = true;
    };
  }, [isCurrent, detail, detailRuns.length]);
  const scans = useMemo(() => fileScanStates(detail?.files ?? [], detailRuns, hashes), [detail, detailRuns, hashes]);
  const [recentOnly, setRecentOnly] = useState(false);
  const changedCount = [...scans.values()].filter((s) => s.status === 'changed').length;
  const shownFiles = detail ? (recentOnly ? detail.files.filter((f) => scans.get(f.id)?.status === 'changed') : detail.files) : [];
  const words = detail?.files.reduce((sum, f) => sum + f.wordCount, 0) ?? 0;
  const segments = detail?.files.reduce((sum, f) => sum + f.segmentCount, 0) ?? 0;

  const remove = async () => {
    if (!detail) return;
    const ok = await confirm({ title: 'Remove from recent projects?', message: `“${detail.name}” is removed from this list only. The project and its files on disk are not touched.`, confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    await removeRecentProject(detail.id);
    setSelectedId(recent.find((p) => p.id !== detail.id)?.id);
    toast({ tone: 'info', title: `${detail.name} removed from recent projects` });
  };

  return (
    <div className="page">
      <PageHeader
        title="Projects"
        subtitle={
          inTrados
            ? 'All projects in Trados Studio. Select one to read its files, segments and QA results; the project selected in Trados does not change.'
            : live
              ? 'Trados Studio projects found in Reference Files, read-only. Open one to make it the current project.'
              : 'Trados Studio projects you have checked recently. Open one to make it the current project.'
        }
        actions={
          inTrados ? (
            <Button variant="secondary" icon={RefreshCw} loading={projectLoading} onClick={() => void syncWithTrados('manual')} title="Re-read the active Trados project (saved files, Editor state)">
              Reload from Trados
            </Button>
          ) : (
            <>
              <Button variant="secondary" icon={FolderSearch} onClick={() => (services.platform.isDesktop ? void browseForProject() : openDialog('selectProject'))}>
                Browse for .sdlproj…
              </Button>
              <Button variant="primary" icon={FolderOpen} kbd="Ctrl+O" onClick={() => openDialog('selectProject')}>
                Select Project
              </Button>
            </>
          )
        }
      />
      <div className="split-panes">
        <Card className="pane-list" padded={false}>
          <div className="pane-toolbar project-picker-search">
            <SearchInput value={query} onChange={setQuery} placeholder="Search projects" />
            <CreatedDateFilter filter={created} onChange={setCreated} withoutDate={withoutDate} />
          </div>
          <ul className="project-list" role="listbox" aria-label="Projects">
            {projects.length === 0 && (
              <li className="empty-inline">
                {recent.length > 0 && (query || isCreatedFilterActive(created)) ? (
                  <>
                    {noMatch(query, created)}{' '}
                    {isCreatedFilterActive(created) && (
                      <button type="button" className="link-btn" onClick={() => setCreated({ ...NO_CREATED_FILTER, mode: created.mode })}>
                        Clear the date
                      </button>
                    )}
                  </>
                ) : inTrados ? (
                  'No project is open in Trados Studio.'
                ) : (
                  'No projects found.'
                )}
              </li>
            )}
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" role="option" aria-selected={p.id === selectedId} className={cx('project-card', p.id === selectedId && 'is-selected')}
                  disabled={Boolean(p.error)}
                  title={p.error}
                  onClick={() => {
                    setSelectedId(p.id);
                    if (inTrados && current?.id !== p.id) void openProject(p.projectFilePath);
                  }}
                >
                  <span className="project-card-top">
                    <span className="project-card-name">{p.name}</span>
                    {current?.id === p.id && <Badge tone="accent">Current</Badge>}
                    {p.currentInTrados && <Badge tone="info">Selected in Trados</Badge>}
                  </span>
                  <span className="project-card-path mono" title={p.projectFilePath}>
                    {p.projectFilePath}
                  </span>
                  <span className="project-card-meta">
                    <LanguagePair source={p.sourceLanguage} targets={p.targetLanguages} display={languageDisplay} compact />
                    <span className="muted num">
                      {formatProjectSize(p)}
                    </span>
                    {p.createdAt && <span className="muted">{createdLabel(p.createdAt)}</span>}
                  </span>
                  <span className="project-card-qa">
                    {p.lastRun ? (
                      <>
                        <span className={cx('qa-chip', p.lastRun.errors > 0 ? 'is-error' : p.lastRun.warnings > 0 ? 'is-warning' : 'is-ok')}>
                          {p.lastRun.errors > 0 ? `${formatNumber(p.lastRun.errors)} errors` : p.lastRun.warnings > 0 ? `${formatNumber(p.lastRun.warnings)} warnings` : 'Passed'}
                        </span>
                        <span className="muted">Run #{p.lastRun.runNumber} · {formatRelativeDay(p.lastRun.completedAt)}</span>
                      </>
                    ) : (
                      <span className="muted">
                        Not checked yet{p.lastOpenedAt && ` · ${p.neverOpened ? 'saved in Trados' : 'opened'} ${formatRelativeDay(p.lastOpenedAt)}`}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <div className="pane-detail">
          {(loading || projectLoading) && !detail ? (
            <Card>
              <div className="center-pad">
                <Spinner label="Loading project" />
              </div>
            </Card>
          ) : !detail ? (
            <Card>
              {inTrados ? <NoProjectState /> : <EmptyState icon={FolderOpen} title="Select a project" description="Choose a project on the left to see its languages, files and QA history." />}
            </Card>
          ) : (
            <>
              <Card
                title={detail.name}
                subtitle={
                  <span className="mono small">
                    <BreakablePath path={detail.projectFilePath} />
                  </span>
                }
                actions={
                  <>
                    {isCurrent ? (
                      <Button variant="primary" icon={Play} kbd="F5" onClick={() => void startRun()}>
                        Run QA Check
                      </Button>
                    ) : (
                      <Button variant="primary" icon={FolderOpen} onClick={() => void openProject(detail.projectFilePath).then((ok) => ok && toast({ tone: 'success', title: `${detail.name} is now the current project` }))}>
                        Set as current project
                      </Button>
                    )}
                    {isCurrent && services.batchTasks && (
                      <Button
                        variant="secondary"
                        icon={PackageCheck}
                        loading={batchRun?.running && batchRun.projectId === detail.id}
                        disabled={qaRunning || Boolean(batchRun?.running)}
                        onClick={() => void runFinishTasks()}
                        title="Trados batch tasks: Update Main Translation Memories, then Generate Target Translations"
                      >
                        Update TM & generate targets
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      icon={FolderSearch}
                      onClick={() => (services.platform.isDesktop ? void services.platform.revealInFolder(detail.projectFilePath) : toast({ tone: 'info', title: 'Available in Trados Studio' }))}
                    >
                      Show in Explorer
                    </Button>
                    {!live && <IconButton icon={Trash} label="Remove from recent projects" onClick={() => void remove()} />}
                  </>
                }
              >
                <DefinitionList
                  columns={3}
                  items={[
                    { label: 'Source language', value: detail.sourceLanguage ? `${detail.sourceLanguage} · ${languageName(detail.sourceLanguage)}` : '—' },
                    { label: 'Target languages', value: detail.targetLanguages.map((t) => `${t} · ${languageName(t)}`).join(', ') || '—' },
                    { label: 'Customer', value: detail.customer ?? '—' },
                    { label: 'Files', value: formatNumber(detail.files.length) },
                    { label: 'Words', value: formatNumber(words) },
                    { label: 'Segments', value: formatNumber(segments) },
                    { label: 'Created', value: `${detail.createdAt ? formatDate(detail.createdAt) : '—'}${detail.createdBy ? ` · ${detail.createdBy}` : ''}` },
                    { label: 'Due date', value: detail.dueDate ? formatDate(detail.dueDate) : '—' },
                    ...(detail.projectType ? [{ label: 'Origin', value: projectOrigin(detail.projectType) }] : []),
                    { label: 'QA runs', value: detailRuns.length > 0 ? `${detailRuns.length} · last ${formatRelativeDay(detailRuns[0].completedAt)}` : 'None yet' },
                    ...(detail.template
                      ? [
                          {
                            label: 'Project template',
                            value: detail.template.found ? (
                              <span title={detail.template.path}>
                                {detail.template.name} <span className="muted">· {detail.template.workflow}</span>
                              </span>
                            ) : (
                              <span className="muted">{detail.template.name}</span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
                {!detail.resources && (
                  <div className="resource-row">
                    <span className="resource">
                      <Database size={14} aria-hidden /> <span className="muted">Translation memory</span> {detail.translationMemories.join(', ') || '—'}
                    </span>
                    {detail.machineTranslation && detail.machineTranslation.length > 0 && (
                      <span className="resource">
                        <Cpu size={14} aria-hidden /> <span className="muted">Machine translation</span> {detail.machineTranslation.join(', ')}
                      </span>
                    )}
                    <span className="resource">
                      <BookOpen size={14} aria-hidden /> <span className="muted">Termbase</span> {detail.termbases.join(', ') || '—'}
                    </span>
                  </div>
                )}
                {detail.warnings && detail.warnings.length > 0 && (
                  <ul className="project-warnings">
                    {detail.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )}
              </Card>

              {batchRun && batchRun.projectId === detail.id && (
                <BatchRunCard run={batchRun} qaRun={runs.find((r) => r.id === currentRunId && r.projectId === detail.id)} files={current?.id === detail.id ? current.files : []} />
              )}

              {detail.resources && <ResourcesCard resources={detail.resources} />}

              <Card
                title="Files"
                subtitle={
                  detail.files.some((f) => f.readMode === 'workbook')
                    ? `${detail.files.length} workbooks · read directly from their source and translation columns`
                    : `${detail.files.length} bilingual files · confirmation status from Trados${detail.files.some((f) => f.sourceWorkbook) ? ' · source workbook per file' : ''}${isCurrent ? ' · select files to check or finish only those' : ''}`
                }
                actions={
                  isCurrent && selectedFiles.size > 0 ? (
                    <div className="file-selection-bar">
                      <span>
                        <strong className="num">{selectedFiles.size}</strong> of {detail.files.length} selected
                      </span>
                      <Button size="sm" variant="primary" icon={Play} disabled={qaRunning} onClick={() => void startRun({ fileIds: [...selectedFiles] })}>
                        Run QA on {selectedFiles.size === 1 ? 'file' : 'files'}
                      </Button>
                      {services.batchTasks && (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={PackageCheck}
                          loading={batchRun?.running && batchRun.projectId === detail.id}
                          disabled={qaRunning || Boolean(batchRun?.running)}
                          onClick={() => void runFinishTasks([...selectedFiles])}
                          title="Update Main Translation Memories, then Generate Target Translations, on the selected files"
                        >
                          Update TM & generate targets
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" icon={X} onClick={() => setSelectedFiles(new Set())}>
                        Clear
                      </Button>
                    </div>
                  ) : undefined
                }
                padded={false}
              >
                {isCurrent && (
                  <div className="file-tools">
                    <SegmentedControl<'all' | 'recent'>
                      size="sm"
                      ariaLabel="Files shown"
                      value={recentOnly ? 'recent' : 'all'}
                      onChange={(v) => setRecentOnly(v === 'recent')}
                      options={[
                        { value: 'all', label: 'All files', count: detail.files.length },
                        { value: 'recent', label: 'Recently updated', count: changedCount, title: 'Files changed since their last QA scan: their SHA-256 differs from the one the scan read' },
                      ]}
                    />
                    {hashing ? (
                      <span className="muted small">
                        <Spinner size={12} /> Checking the files for changes…
                      </span>
                    ) : !services.fingerprints ? (
                      <span className="muted small">Changes since a scan are told inside Trados or on local project files.</span>
                    ) : null}
                  </div>
                )}
                <div className="table-scroll">
                  <table className="table project-files">
                    <thead>
                      <tr>
                        {isCurrent && (
                          <th className="select-cell">
                            <Checkbox
                              checked={shownFiles.length > 0 && shownFiles.every((f) => selectedFiles.has(f.id))}
                              indeterminate={shownFiles.some((f) => selectedFiles.has(f.id)) && !shownFiles.every((f) => selectedFiles.has(f.id))}
                              onChange={(all) => setSelectedFiles(all ? new Set(shownFiles.map((f) => f.id)) : new Set())}
                              ariaLabel="Select all files shown"
                            />
                          </th>
                        )}
                        <th>File</th>
                        {isCurrent && <th>QA status</th>}
                        {live && <th>Source workbook</th>}
                        <th>Language</th>
                        <th className="num">Words</th>
                        <th className="num">Segments</th>
                        <th style={{ width: 180 }}>Confirmation</th>
                        <th className="num">Size</th>
                        <th>Modified</th>
                        <th aria-label="Segments" />
                      </tr>
                    </thead>
                    <tbody>
                      {recentOnly && shownFiles.length === 0 && (
                        <tr>
                          <td colSpan={12} className="muted small">
                            {hashes ? 'No file changed since its last QA scan.' : 'The files are being checked for changes.'}
                          </td>
                        </tr>
                      )}
                      {shownFiles.map((file) => (
                        <tr key={file.id} className={cx(selectedFiles.has(file.id) && 'is-selected')}>
                          {isCurrent && (
                            <td className="select-cell">
                              <Checkbox checked={selectedFiles.has(file.id)} onChange={() => toggleFile(file.id)} ariaLabel={`Select ${file.name}`} />
                            </td>
                          )}
                          <td className="file-cell">
                            <FileName name={file.name} icon />
                            {file.editorState === 'unsaved' ? (
                              <Badge tone="warning" icon={PencilLine} title="Open in the Trados Editor with unsaved changes. QA checks the saved file.">
                                Unsaved
                              </Badge>
                            ) : file.editorState === 'open' ? (
                              <Badge tone="neutral" title="Open in the Trados Editor">
                                In Editor
                              </Badge>
                            ) : null}
                          </td>
                          {isCurrent && (
                            <td>
                              <ScanBadge scan={scans.get(file.id)} />
                            </td>
                          )}
                          {live && (
                            <td>
                              <WorkbookCell file={file} />
                            </td>
                          )}
                          <td>{file.targetLanguage}</td>
                          <td className="num" title={file.wordCountSource === 'trados' ? 'Word count from the Trados analysis' : file.wordCountSource === 'counted' ? 'Counted by Fidelis' : undefined}>
                            {formatNumber(file.wordCount)}
                          </td>
                          <td className="num">{formatNumber(file.segmentCount)}</td>
                          <td>
                            <ConfirmationBar stats={file.confirmation} total={file.segmentCount} />
                          </td>
                          <td className="num muted nowrap">{formatBytes(file.sizeBytes)}</td>
                          <td className="muted">{formatRelativeDay(file.lastModified)}</td>
                          <td className="align-end">
                            {isCurrent && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  showIssues({ fileIds: [file.id] }, 'translation');
                                }}
                              >
                                Findings
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="conf-legend">
                  {CONFIRMATION_PARTS.map((p) => (
                    <span key={p.key}>
                      <i className={cx('conf-seg', p.className)} /> {p.label}
                    </span>
                  ))}
                </div>
              </Card>

              {((detail.assets && detail.assets.length > 0) || (detail.tasks && detail.tasks.length > 0)) && (
                <Card
                  title="Trados reports & packages"
                  icon={FileChartColumn}
                  subtitle={
                    detail.tasks && detail.tasks.length > 0
                      ? `Tasks: ${detail.tasks.map((t) => `${t.name} (${t.status.toLowerCase()}${t.assignedTo ? ` · ${t.assignedTo}` : ''})`).join(' · ')}`
                      : undefined
                  }
                  padded={false}
                >
                  <ul className="project-assets">
                    {(detail.assets ?? []).map((asset) => (
                      <li key={asset.path}>
                        {asset.kind === 'package' ? <Package size={14} className="muted" aria-hidden /> : <FileChartColumn size={14} className="muted" aria-hidden />}
                        <span className="asset-name" title={asset.path}>
                          {asset.name}
                        </span>
                        <span className="asset-detail muted small">
                          {asset.detail}
                          {asset.createdAt && ` · ${formatRelativeDay(asset.createdAt)}`} · {formatBytes(asset.sizeBytes)}
                        </span>
                      </li>
                    ))}
                    {(detail.assets ?? []).length === 0 && <li className="muted">No reports or packages in the project folder.</li>}
                  </ul>
                </Card>
              )}

              <Card title="QA history" icon={ListChecks} padded={false}>
                {detailRuns.length === 0 ? (
                  <EmptyState compact title="No QA runs yet" description={isCurrent ? 'Press F5 to run the first QA check.' : 'Set this as the current project to run QA.'} />
                ) : (
                  <table className="table compact">
                    <thead>
                      <tr>
                        <th>Run</th>
                        <th>Completed</th>
                        <th>Profile</th>
                        <th className="num">Issues</th>
                        <th className="num">Errors</th>
                        <th className="num">Warnings</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {detailRuns.map((run) => (
                        <tr key={run.id}>
                          <td className="num">#{run.number}</td>
                          <td>{formatRelativeDay(run.completedAt)}</td>
                          <td className="truncate-cell">{run.profileName}</td>
                          <td className="num">{formatNumber(run.summary.totalIssues)}</td>
                          <td className={cx('num', run.summary.errors > 0 && 'tone-error-text')}>{formatNumber(run.summary.errors)}</td>
                          <td className="num">{formatNumber(run.summary.warnings)}</td>
                          <td className="align-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                if (!isCurrent && !(await openProject(detail.projectFilePath))) return;
                                await openRun(run.id, { navigate: true });
                              }}
                            >
                              View results
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
              <p className="footnote">
                {inTrados
                  ? 'Read from the folder of the active Trados project without modifying it. Fidelis re-reads saved files when Trados saves, opens or closes a document.'
                  : live
                  ? 'Read from the project folder in Reference Files without modifying it. Settings → Local data rescans the folders.'
                  : 'Sizes and statuses are read from the project without modifying it. Removing a project here only affects this list.'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
