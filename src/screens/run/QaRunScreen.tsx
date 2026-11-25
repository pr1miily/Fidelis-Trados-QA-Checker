import type { ReactNode } from 'react';
import { ArrowRight, FileChartColumn, LayoutDashboard, ListChecks, Play, Square } from 'lucide-react';
import { formatDuration } from '../../lib/format';
import { useAppStore } from '../../state/appStore';
import { useHotkeys } from '../../hooks/useHotkeys';
import { Button } from '../../components/Button';
import { Card, EmptyState, PageHeader } from '../../components/Layout';
import { RiskWarning } from '../analytics/RiskPanel';
import { SegmentedControl } from '../../components/FormControls';
import { useExternalStore } from '../../state/externalStore';
import { ExternalFilesPanel } from './ExternalFilesPanel';
import { RunActions, RunProgress } from './RunProgress';

/** QA Run: the project's run, or QA on external files with the project's configuration (kept apart). */
export function QaRunScreen() {
  const view = useExternalStore((s) => s.view);
  const setView = useExternalStore((s) => s.setView);
  const tabs = (
    <SegmentedControl<'project' | 'external'>
      size="sm"
      ariaLabel="QA run"
      value={view}
      onChange={setView}
      options={[
        { value: 'project', label: 'Project files' },
        { value: 'external', label: 'External files', title: 'Files outside the project, checked with its configuration' },
      ]}
    />
  );
  return view === 'project' ? <ProjectRun tabs={tabs} /> : <ExternalFilesPanel tabs={tabs} />;
}

function ProjectRun({ tabs }: { tabs: ReactNode }) {
  const activeRun = useAppStore((s) => s.activeRun);
  const cancelRun = useAppStore((s) => s.cancelRun);
  const startRun = useAppStore((s) => s.startRun);
  const navigate = useAppStore((s) => s.navigate);
  const dismissRun = useAppStore((s) => s.dismissRun);
  const confirm = useAppStore((s) => s.confirm);
  const project = useAppStore((s) => s.project);
  const progress = activeRun?.progress;

  const viewResults = () => {
    dismissRun();
    navigate('results');
  };

  useHotkeys({ enter: () => progress?.phase === 'completed' && viewResults() }, { enabled: progress?.phase === 'completed' });

  if (!activeRun || !progress) {
    return (
      <div className="page">
        <PageHeader title="QA Run" subtitle="Progress of the current QA check." actions={<RunActions tabs={tabs} />} />
        {project && <RiskWarning />}
        <Card>
          <EmptyState
            icon={ListChecks}
            title="No QA run in progress"
            description={project ? `Start a QA check to scan all ${project.files.length} files of ${project.name}.` : 'Select a project first.'}
            actions={
              <Button variant="primary" icon={Play} kbd="F5" onClick={() => void startRun()} disabled={!project}>
                Run QA Check
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const running = progress.phase === 'running';
  const completed = progress.phase === 'completed';
  const cancelled = progress.phase === 'cancelled';

  const askCancel = async () => {
    const ok = await confirm({ title: 'Cancel QA run?', message: 'Findings collected so far are discarded. Project files are not affected.', confirmLabel: 'Cancel run', tone: 'danger' });
    if (ok) cancelRun();
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${progress.runNumber > 0 ? `Run #${progress.runNumber} · ` : ''}${activeRun.projectName} · ${activeRun.profileName}`}
        title={running ? 'Running QA check…' : completed ? 'QA check complete' : cancelled ? 'QA check cancelled' : 'QA check failed'}
        subtitle={
          running
            ? 'You can keep working: the run continues in the background and the sidebar shows its progress.'
            : completed
              ? `Finished in ${formatDuration(progress.elapsedMs)}. Results are saved and ready to review.`
              : 'No results were saved.'
        }
        actions={
          <RunActions tabs={tabs}>
            {running ? (
              <>
                <Button variant="ghost" icon={LayoutDashboard} onClick={() => navigate('dashboard')}>
                  Run in background
                </Button>
                <Button variant="danger" icon={Square} onClick={() => void askCancel()}>
                  Cancel run
                </Button>
              </>
            ) : completed ? (
              <>
                <Button variant="ghost" icon={FileChartColumn} onClick={() => navigate('reports')}>
                  Create report
                </Button>
                <Button variant="primary" icon={ArrowRight} kbd="Enter" onClick={viewResults}>
                  View results
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" icon={LayoutDashboard} onClick={() => navigate('dashboard')}>
                  Back to dashboard
                </Button>
                <Button variant="primary" icon={Play} onClick={() => void startRun()}>
                  Run again
                </Button>
              </>
            )}
          </RunActions>
        }
      />
      <RunProgress progress={progress} />
    </div>
  );
}
