import { useEffect, useRef, type ReactNode } from 'react';
import { CircleCheck, CircleDashed, CircleMinus, CircleX, ShieldCheck } from 'lucide-react';
import { LoadingCat } from '../../components/LoadingCat';
import type { QaProgress, QaStage } from '../../models';
import { cx } from '../../lib/cx';
import { formatClock, formatDuration, formatNumber, formatTime } from '../../lib/format';
import { shortCategoryLabel } from '../../qa/checkCatalog';
import { ProgressBar, SeverityBar } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { Card } from '../../components/Layout';
import { SeverityIcon } from '../../components/Badges';

/** The header's right side: the Project files / External files switch above the screen's buttons. */
export function RunActions({ tabs, children }: { tabs: ReactNode; children?: ReactNode }) {
  return (
    <div className="run-actions">
      {tabs}
      {children && <div className="run-actions-buttons">{children}</div>}
    </div>
  );
}

function StageIcon({ status }: { status: QaStage['status'] }) {
  switch (status) {
    case 'done':
      return <CircleCheck size={16} className="tone-success" aria-label="Done" />;
    case 'running':
      return <LoadingCat size={16} aria-label="Running" />;
    case 'skipped':
      return <CircleMinus size={16} className="muted" aria-label="Skipped" />;
    default:
      return <CircleDashed size={16} className="faint" aria-label="Pending" />;
  }
}

/** A QA run's progress: overall, its steps, the live figures and findings, and the activity log (project and external runs). */
export function RunProgress({ progress, footnote = 'Files are opened read-only. The QA run never writes to .sdlxliff or .sdlproj files.' }: { progress: QaProgress; footnote?: string }) {
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [progress.log.length]);

  const running = progress.phase === 'running';
  const completed = progress.phase === 'completed';
  const cancelled = progress.phase === 'cancelled';
  const currentStage = progress.stages.find((s) => s.status === 'running');
  const doneStages = progress.stages.filter((s) => s.status === 'done').length;
  const activeStages = progress.stages.filter((s) => s.status !== 'skipped').length;

  return (
    <>
      <section className={cx('run-hero card', completed && 'is-complete', cancelled && 'is-cancelled')}>
        <div className="run-hero-top">
          <div className="run-percent num">{Math.floor(progress.percent)}%</div>
          <div className="run-hero-text">
            <div className="run-stage-label">{running ? (currentStage?.label ?? 'Starting…') : completed ? 'All checks finished' : 'Stopped'}</div>
            {running && progress.currentFile && (
              <div className="run-file truncate" title={progress.currentFile}>
                Processing <span className="run-file-name">{progress.currentFile}</span>
                {progress.currentFileNumber !== undefined && (
                  <>
                    {' — '}
                    <span className="num">{formatNumber(progress.currentFileNumber)}</span> of <span className="num">{formatNumber(progress.filesTotal)}</span> file{progress.filesTotal === 1 ? '' : 's'}
                  </>
                )}
              </div>
            )}
            <div className="muted">
              Step {Math.min(doneStages + (running ? 1 : 0), activeStages)} of {activeStages} · elapsed {formatClock(progress.elapsedMs)}
              {running && progress.estimatedRemainingMs !== undefined && <> · about {formatClock(progress.estimatedRemainingMs)} remaining</>}
            </div>
          </div>
          {completed && <CircleCheck size={28} className="tone-success run-hero-icon" aria-hidden />}
          {cancelled && <CircleX size={28} className="muted run-hero-icon" aria-hidden />}
        </div>
        <ProgressBar value={progress.percent} size="lg" tone={completed ? 'success' : cancelled ? 'warning' : 'accent'} label="Overall progress" />
      </section>

      <div className="run-grid">
        <Card title="Steps" className="run-steps">
          <ol className="stage-list">
            {progress.stages.map((stage) => (
              <li key={stage.id} className={cx('stage', `is-${stage.status}`)}>
                <StageIcon status={stage.status} />
                <span className="stage-label">{stage.label}</span>
                {stage.detail && <span className={cx('stage-detail', stage.status === 'done' && stage.detail !== 'No issues' && 'has-issues')}>{stage.detail}</span>}
              </li>
            ))}
            {progress.stages.length === 0 && <li className="muted">Preparing…</li>}
          </ol>
        </Card>

        <div className="run-side">
          <div className="stat-grid">
            <div className="stat">
              <div className="stat-label">Current file</div>
              <div className="stat-value small">{progress.currentFile ? <FileName name={progress.currentFile} /> : <span className="muted">—</span>}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Current check</div>
              <div className="stat-value small truncate" title={progress.currentCheck}>
                {progress.currentCheck ?? <span className="muted">—</span>}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">Files processed</div>
              <div className="stat-value num">
                {formatNumber(progress.filesProcessed)} <span className="muted">/ {formatNumber(progress.filesTotal)}</span>
              </div>
              <ProgressBar value={(progress.filesProcessed / Math.max(1, progress.filesTotal)) * 100} size="sm" label="Files processed in this step" />
            </div>
            <div className="stat">
              <div className="stat-label">Segments processed</div>
              <div className="stat-value num">
                {formatNumber(progress.segmentsProcessed)} <span className="muted">/ {formatNumber(progress.segmentsTotal)}</span>
              </div>
              <ProgressBar value={(progress.segmentsProcessed / Math.max(1, progress.segmentsTotal)) * 100} size="sm" label="Segments processed in this step" />
            </div>
            <div className="stat">
              <div className="stat-label">Issues found so far</div>
              <div className="stat-value num">{formatNumber(progress.issuesFound)}</div>
              <SeverityBar errors={progress.issuesBySeverity.error} warnings={progress.issuesBySeverity.warning} infos={progress.issuesBySeverity.info} />
              <div className="stat-sub">
                <span>
                  <SeverityIcon severity="error" size={12} /> {formatNumber(progress.issuesBySeverity.error)}
                </span>
                <span>
                  <SeverityIcon severity="warning" size={12} /> {formatNumber(progress.issuesBySeverity.warning)}
                </span>
                <span>
                  <SeverityIcon severity="info" size={12} /> {formatNumber(progress.issuesBySeverity.info)}
                </span>
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">{running ? 'Estimated remaining' : 'Total time'}</div>
              <div className="stat-value num">{running ? formatClock(progress.estimatedRemainingMs ?? 0) : formatDuration(progress.elapsedMs)}</div>
              <div className="stat-sub muted">Elapsed {formatClock(progress.elapsedMs)}</div>
            </div>
          </div>

          <Card title="Latest findings" subtitle="Live feed" padded={false}>
            {progress.recentIssues.length === 0 ? (
              <div className="empty-inline pad">No findings yet.</div>
            ) : (
              <ul className="feed">
                {progress.recentIssues.map((issue) => (
                  <li key={issue.id} className="feed-item">
                    <SeverityIcon severity={issue.severity} />
                    <span className="feed-cat">{shortCategoryLabel(issue.categoryId)}</span>
                    <span className="feed-msg truncate">{issue.message}</span>
                    <span className="feed-loc">
                      <FileName name={issue.fileName} /> <span className="muted">#{issue.segmentNumber}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card title="Activity log" padded={false} className="run-log-card">
        <div className="run-log mono" ref={logRef} role="log" aria-live="off">
          {progress.log.map((entry, index) => (
            <div key={index} className={cx('log-line', `log-${entry.level}`)}>
              <span className="log-time">{formatTime(entry.at)}</span>
              <span className="log-msg">{entry.message}</span>
            </div>
          ))}
        </div>
      </Card>

      <p className="footnote">
        <ShieldCheck size={13} className="inline-icon" aria-hidden /> {footnote}
      </p>
    </>
  );
}
