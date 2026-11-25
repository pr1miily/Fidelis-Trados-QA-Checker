import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { QaIssue } from '../../models';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/format';
import { categoryLabel } from '../../qa/checkCatalog';
import { CLASS_LABEL, compareRuns, findingTimeline, type ProjectHistory } from '../../qa/history';
import { useProjectHistory } from '../../state/historyStore';
import { SeverityBadge } from '../../components/Badges';
import { SegmentText } from '../../components/SegmentText';

const STATE_LABEL = { found: 'Found', notFound: 'Not found (resolved)', notChecked: 'Not checked' } as const;
const runLabel = (r: { number: number; completedAt: string }) => `Run #${r.number} · ${formatDateTime(r.completedAt)}`;

/**
 * One finding over the project's runs: when it was first found, every run that found it (with that run's translation,
 * severity and category), the runs that no longer found it (resolved) and those that found it again. A run that did
 * not read the file, did not run the check or left the segment out of its scope says "Not checked".
 */
export function FindingHistory({ history, runId, issue }: { history: ProjectHistory; runId: string; issue: QaIssue }) {
  const timeline = findingTimeline(history, runId, issue);
  if (!timeline) return <p className="muted small">This run is not in the QA history (removed by the history settings, or not completed).</p>;
  const found = timeline.entries.filter((e) => e.state === 'found').length;
  // Oldest first, with what changed since the previous run that found it; shown newest first.
  let before: QaIssue | undefined;
  const rows = timeline.entries.map((e) => {
    const changes: string[] = [];
    if (e.issue && before) {
      if (before.severity !== e.issue.severity) changes.push(`severity ${before.severity} → ${e.issue.severity}`);
      if (before.categoryId !== e.issue.categoryId) changes.push(`category ${categoryLabel(before.categoryId)} → ${categoryLabel(e.issue.categoryId)}`);
      if ((before.lookupTarget ?? before.target) !== (e.issue.lookupTarget ?? e.issue.target)) changes.push('translation changed');
    }
    if (e.issue) before = e.issue;
    return { ...e, changes };
  });
  return (
    <div className="finding-history">
      <dl className="finding-history-facts">
        <div>
          <dt>First detected</dt>
          <dd>{timeline.firstFound ? runLabel(timeline.firstFound) : '—'}</dd>
        </div>
        <div>
          <dt>Found in</dt>
          <dd>
            {found} of {timeline.entries.length} run{timeline.entries.length === 1 ? '' : 's'} kept
          </dd>
        </div>
        <div>
          <dt>Resolved</dt>
          <dd>{timeline.resolvedIn.length ? timeline.resolvedIn.map(runLabel).join('; ') : 'Not yet'}</dd>
        </div>
        <div>
          <dt>Reappeared</dt>
          <dd>{timeline.reappearedIn.length ? timeline.reappearedIn.map(runLabel).join('; ') : 'No'}</dd>
        </div>
      </dl>
      <ol className="finding-history-list">
        {[...rows].reverse().map((e) => (
          <li key={e.run.id} className={cx('finding-history-item', e.run.id === runId && 'is-current')}>
            <div className="finding-history-head">
              <span className="finding-history-run">{runLabel(e.run)}</span>
              <span className={cx('history-chip', e.state === 'found' ? 'is-new' : e.state === 'notFound' ? 'is-resolved' : 'is-muted')}>{STATE_LABEL[e.state]}</span>
              {e.issue && <SeverityBadge severity={e.issue.severity} compact />}
              {e.run.id === runId && <span className="muted small">this run</span>}
            </div>
            {e.issue && (
              <div className="finding-history-body">
                <span className="small muted">
                  {e.issue.message} · {categoryLabel(e.issue.categoryId)} · segment {e.issue.segmentNumber}
                </span>
                <span className="segment-box small" lang={e.issue.targetLanguage}>
                  <SegmentText text={e.issue.target} />
                </span>
              </div>
            )}
            {e.changes.length > 0 && <span className="small tone-warning-text">{e.changes.join(' · ')}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The details panel's QA history of a finding: closed at first; opening it reads the project's runs once. */
export function InspectorHistory({ issue }: { issue: QaIssue }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="inspector-section">
      <button type="button" className="context-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} QA history of this finding
      </button>
      {open && <LoadedHistory issue={issue} />}
    </section>
  );
}

function LoadedHistory({ issue }: { issue: QaIssue }) {
  const { history, progress, error } = useProjectHistory();
  const comparison = useMemo(() => (history ? compareRuns(history, issue.runId) : null), [history, issue.runId]);
  if (error) return <p className="tone-error-text small">{error}</p>;
  if (!history) return <p className="muted small">{progress ? `Reading the runs: ${progress.done} of ${progress.total}` : 'Reading the runs…'}</p>;
  const verdict = comparison?.findings.find((f) => f.current?.id === issue.id);
  return (
    <>
      {verdict && (
        <p className="small">
          Against the previous scan: <span className={cx('history-chip', `is-${verdict.class}`)}>{CLASS_LABEL[verdict.class]}</span>
          {verdict.previousRun && <span className="muted"> (Run #{verdict.previousRun.number})</span>}
        </p>
      )}
      <FindingHistory history={history} runId={issue.runId} issue={issue} />
    </>
  );
}
