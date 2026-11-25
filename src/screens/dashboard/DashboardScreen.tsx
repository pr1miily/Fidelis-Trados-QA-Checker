import { useMemo } from 'react';
import {
  CalendarClock,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  FolderOpen,
  ListChecks,
  OctagonAlert,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import type { QaCategoryId } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatDate, formatDuration, formatNumber, formatProjectSize, formatRelativeDay } from '../../lib/format';
import { categoryLabel } from '../../qa/checkCatalog';
import { countEnabledChecks } from '../../qa/configuration';
import { percentChange, previousRun } from '../../qa/runStats';
import { useAppStore, withLastRun } from '../../state/appStore';
import { useActiveProfile, useAiActive, useProjectRuns } from '../../state/selectors';
import { CATEGORY_ICONS } from '../../ui/categoryIcons';
import { Button, IconButton } from '../../components/Button';
import { BarList, KpiTile, SeverityBar, SeverityLegend } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { Card, EmptyState, LanguagePair, PageHeader } from '../../components/Layout';
import { FileStatusBadge } from '../../components/Badges';
import { NoProjectState } from '../../components/NoProjectState';

export function DashboardScreen() {
  const project = useAppStore((s) => s.project);
  const recent = useAppStore((s) => s.recentProjects);
  const runs = useAppStore((s) => s.runs);
  const config = useAppStore((s) => s.config);
  const languageDisplay = useAppStore((s) => s.settings.languageDisplay);
  const openDialog = useAppStore((s) => s.openDialog);
  const startRun = useAppStore((s) => s.startRun);
  const navigate = useAppStore((s) => s.navigate);
  const showIssues = useAppStore((s) => s.showIssues);
  const openProject = useAppStore((s) => s.openProject);
  const openRun = useAppStore((s) => s.openRun);
  const currentRunId = useAppStore((s) => s.currentRunId);
  const toast = useAppStore((s) => s.toast);
  const syncWithTrados = useAppStore((s) => s.syncWithTrados);
  const projectLoading = useAppStore((s) => s.projectLoading);
  const inTrados = services.origin === 'trados';
  const profile = useActiveProfile();
  const aiActive = useAiActive();
  const projectRuns = useProjectRuns(project?.id);
  const latest = projectRuns[0];
  const previous = latest ? previousRun(runs, latest) : undefined;
  const checks = countEnabledChecks(config, aiActive);
  const recentWithRuns = useMemo(() => withLastRun(recent, runs), [recent, runs]);

  const totals = useMemo(() => {
    const files = project?.files ?? [];
    return {
      words: files.reduce((sum, f) => sum + f.wordCount, 0),
      segments: files.reduce((sum, f) => sum + f.segmentCount, 0),
    };
  }, [project]);

  const openLatestWith = async (apply: () => void) => {
    if (latest && latest.id !== currentRunId) await openRun(latest.id);
    apply();
  };

  const copyPath = async () => {
    if (!project) return;
    await services.platform.copyText(project.projectFilePath);
    toast({ tone: 'success', title: 'Project path copied' });
  };

  const reveal = async () => {
    if (!project) return;
    if (services.platform.isDesktop) await services.platform.revealInFolder(project.projectFilePath);
    else toast({ tone: 'info', title: 'Available in Trados Studio', description: 'The browser preview cannot open Windows Explorer.' });
  };

  if (!project) {
    return (
      <div className="page">
        <PageHeader
          title="Dashboard"
          subtitle="Select a Trados Studio project to check all of its files at once."
        />
        <Card className="first-run">
          <NoProjectState description="Open a Trados Studio 2024 project (.sdlproj). Every bilingual file in the project is checked in one run, without opening the files in Trados." />
        </Card>
        <RecentProjectsCard projects={recentWithRuns} currentId={undefined} onOpen={(path) => void openProject(path)} languageDisplay={languageDisplay} />
      </div>
    );
  }

  const failingFiles = latest?.files.filter((f) => f.status === 'failed').length ?? 0;
  const attention = latest
    ? [...latest.files].filter((f) => f.status !== 'passed').sort((a, b) => b.errors - a.errors || b.warnings - a.warnings).slice(0, 10)
    : [];
  const categoryItems = latest
    ? (Object.entries(latest.summary.byCategory) as [QaCategoryId, number][])
        .sort((a, b) => b[1] - a[1])
        .map(([id, value]) => {
          const Icon = CATEGORY_ICONS[id];
          return { id, label: categoryLabel(id), value, icon: <Icon size={14} className="muted" aria-hidden /> };
        })
    : [];

  return (
    <div className="page">
      <PageHeader title="Dashboard" subtitle="The selected project, its latest QA results and recent activity." />

      <section className="hero card">
        <div className="hero-main">
          <div className="hero-eyebrow">{project.source === 'trados' ? 'Trados Studio project' : 'Current project'}</div>
          <h2 className="hero-title">{project.name}</h2>
          <div className="hero-path">
            <span className="mono truncate" title={project.projectFilePath}>
              {project.projectFilePath}
            </span>
            <IconButton icon={Copy} label="Copy project path" size="sm" onClick={() => void copyPath()} />
            <IconButton icon={FolderOpen} label="Show in Explorer" size="sm" onClick={() => void reveal()} />
          </div>
          <div className="hero-meta">
            <LanguagePair source={project.sourceLanguage} targets={project.targetLanguages} display={languageDisplay} />
            {project.customer && <span className="muted">· {project.customer}</span>}
            {project.dueDate && (
              <span className="muted">
                · <CalendarClock size={13} className="inline-icon" aria-hidden /> Due {formatDate(project.dueDate)}
              </span>
            )}
          </div>
          <dl className="hero-stats">
            <div>
              <dt>Files</dt>
              <dd className="num">{formatNumber(project.files.length)}</dd>
            </div>
            <div>
              <dt>Words</dt>
              <dd className="num">{formatNumber(totals.words)}</dd>
            </div>
            <div>
              <dt>Segments</dt>
              <dd className="num">{formatNumber(totals.segments)}</dd>
            </div>
            <div>
              <dt>Last QA run</dt>
              <dd>{latest ? formatRelativeDay(latest.completedAt) : <span className="muted">Never</span>}</dd>
            </div>
          </dl>
        </div>
        <div className="hero-side">
          <Button variant="primary" size="lg" icon={Play} kbd="F5" onClick={() => void startRun()} className="hero-run">
            Run QA Check
          </Button>
          <Button variant="secondary" icon={FolderOpen} kbd="Ctrl+O" onClick={() => openDialog('selectProject')}>
            Select Project
          </Button>
          {inTrados && (
            <Button variant="secondary" icon={RefreshCw} loading={projectLoading} onClick={() => void syncWithTrados('manual')} title="Re-read the project from Trados (saved files, Editor state)">
              Reload from Trados
            </Button>
          )}
          <button type="button" className="hero-profile" onClick={() => navigate('config')}>
            <SlidersHorizontal size={14} aria-hidden />
            <span>
              Profile <strong>{profile?.name ?? 'Custom'}</strong> · {checks.runnable} checks will run
            </span>
            <ChevronRight size={14} aria-hidden />
          </button>
          <div className="hero-readonly">
            <ShieldCheck size={14} aria-hidden /> QA only reads files; it never changes them.
          </div>
        </div>
      </section>

      {latest ? (
        <>
          <div className="section-heading">
            <h2>
              Latest results <span className="muted">· Run #{latest.number} · {formatRelativeDay(latest.completedAt)} · {latest.profileName}</span>
            </h2>
            <Button variant="ghost" size="sm" iconRight={ChevronRight} onClick={() => void openLatestWith(() => navigate('results'))}>
              Open QA Results
            </Button>
          </div>
          <div className="kpi-row">
            <KpiTile label="Total issues" value={latest.summary.totalIssues} delta={percentChange(latest.summary.totalIssues, previous?.summary.totalIssues)} icon={ListChecks} sublabel={`${formatNumber(latest.summary.segmentsChecked)} segments checked`} onClick={() => void openLatestWith(() => showIssues({}))} />
            <KpiTile label="Critical issues" value={latest.summary.errors} delta={percentChange(latest.summary.errors, previous?.summary.errors)} icon={OctagonAlert} tone="error" sublabel="Error severity" onClick={() => void openLatestWith(() => showIssues({ severities: ['error'] }))} />
            <KpiTile label="Warnings" value={latest.summary.warnings} delta={percentChange(latest.summary.warnings, previous?.summary.warnings)} icon={TriangleAlert} tone="warning" onClick={() => void openLatestWith(() => showIssues({ severities: ['warning'] }))} />
            <KpiTile label="Files with errors" value={`${failingFiles} / ${latest.summary.filesChecked}`} icon={FileText} sublabel={`${latest.files.filter((f) => f.status === 'passed').length} files passed`} onClick={() => void openLatestWith(() => showIssues({ severities: ['error'] }))} />
            <KpiTile label="Passed checks" value={`${latest.summary.checksPassed} / ${latest.summary.checksRun}`} icon={ShieldCheck} tone="success" sublabel="Checks with no findings" />
            <KpiTile label="QA duration" value={formatDuration(latest.summary.durationMs)} icon={Clock} sublabel={`${formatNumber(latest.summary.wordsChecked)} words`} />
          </div>
          <div className="grid-2">
            <Card title="Issues by category" subtitle="Select a category to see its issues">
              <BarList items={categoryItems} onSelect={(id) => void openLatestWith(() => showIssues({ categories: [id as QaCategoryId] }))} emptyText="No issues in the latest run" />
            </Card>
            <Card title="Files needing attention" subtitle="Most errors first" actions={<SeverityLegend />}>
              {attention.length === 0 ? (
                <EmptyState compact icon={ShieldCheck} title="Every file passed" description="No errors or warnings in the latest run." />
              ) : (
                <ul className="attention-list">
                  {attention.map((file) => (
                    <li key={file.fileId}>
                      <button type="button" className="attention-row" onClick={() => void openLatestWith(() => showIssues({ fileIds: [file.fileId] }))}>
                        <FileName name={file.fileName} icon />
                        <SeverityBar errors={file.errors} warnings={file.warnings} infos={file.infos} total={Math.max(...attention.map((f) => f.issues))} />
                        <span className="attention-count num">{formatNumber(file.issues)}</span>
                        <FileStatusBadge status={file.status} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      ) : (
        <Card className="first-run">
          <EmptyState
            icon={ListChecks}
            title="This project has not been checked yet"
            description={`Run QA to check all ${project.files.length} files (${formatNumber(totals.words)} words) with the “${profile?.name ?? 'Custom'}” profile. Results, file status and reports appear here afterwards.`}
            actions={
              <>
                <Button variant="primary" icon={Play} kbd="F5" onClick={() => void startRun()}>
                  Run QA Check
                </Button>
                <Button variant="ghost" icon={SlidersHorizontal} onClick={() => navigate('config')}>
                  Review checks
                </Button>
              </>
            }
          />
        </Card>
      )}

      <div className="grid-2">
        <RecentProjectsCard projects={recentWithRuns} currentId={project.id} onOpen={(path) => void openProject(path)} languageDisplay={languageDisplay} />
        <Card title="QA run history" subtitle="All projects" padded={false}>
          <table className="table compact">
            <thead>
              <tr>
                <th>Run</th>
                <th>Project</th>
                <th className="num">Issues</th>
                <th className="num">Errors</th>
                <th>Completed</th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 7).map((run) => (
                <tr
                  key={run.id}
                  className="is-clickable"
                  onClick={async () => {
                    if (run.projectId !== project.id) {
                      const path = recent.find((p) => p.id === run.projectId)?.projectFilePath ?? run.projectFilePath;
                      if (!(await openProject(path))) return;
                    }
                    await openRun(run.id, { navigate: true });
                  }}
                >
                  <td className="num">#{run.number}</td>
                  <td className="truncate-cell">{run.projectName}</td>
                  <td className="num">{formatNumber(run.summary.totalIssues)}</td>
                  <td className={cx('num', run.summary.errors > 0 && 'tone-error-text')}>{formatNumber(run.summary.errors)}</td>
                  <td className="muted">{formatRelativeDay(run.completedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function RecentProjectsCard({
  projects,
  currentId,
  onOpen,
  languageDisplay,
}: {
  projects: ReturnType<typeof withLastRun>;
  currentId: string | undefined;
  onOpen: (path: string) => void;
  languageDisplay: 'code' | 'name';
}) {
  return (
    <Card title="Recent projects" padded={false}>
      <ul className="recent-list">
        {projects.slice(0, 6).map((p) => (
          <li key={p.id}>
            <button type="button" className={cx('recent-row', p.id === currentId && 'is-current')} onClick={() => onOpen(p.projectFilePath)} disabled={p.id === currentId} title={p.projectFilePath}>
              <FolderOpen size={15} className="muted" aria-hidden />
              <span className="recent-main">
                <span className="recent-name">{p.name}</span>
                <span className="recent-sub muted">
                  {formatProjectSize(p)}
                </span>
              </span>
              <LanguagePair source={p.sourceLanguage} targets={p.targetLanguages} display={languageDisplay} compact />
              <span className="recent-qa">
                {p.lastRun ? (
                  <span className={cx('qa-chip', p.lastRun.errors > 0 ? 'is-error' : p.lastRun.warnings > 0 ? 'is-warning' : 'is-ok')}>
                    {p.lastRun.errors > 0 ? `${formatNumber(p.lastRun.errors)} errors` : p.lastRun.warnings > 0 ? `${formatNumber(p.lastRun.warnings)} warnings` : 'Passed'}
                  </span>
                ) : (
                  <span className="muted small">Not checked</span>
                )}
              </span>
              {p.id === currentId && <span className="badge badge-accent">Current</span>}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
