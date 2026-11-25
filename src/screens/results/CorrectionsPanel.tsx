import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, PackageCheck, PencilLine, RefreshCw } from 'lucide-react';
import type { QaRun } from '../../models';
import { services } from '../../services';
import { formatNumber, formatRelativeDay } from '../../lib/format';
import { summarizeCorrections, type TargetState } from '../../qa/corrections';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { FileName } from '../../components/FileName';

const TARGET_BADGE: Record<TargetState, { tone: 'success' | 'warning' | 'error' | 'neutral'; label: string; title: string }> = {
  generated: { tone: 'success', label: 'Target generated', title: 'Generate Target Translations wrote this file after its last correction.' },
  outdated: { tone: 'warning', label: 'Target outdated', title: 'The file was corrected after the last Generate Target Translations.' },
  missing: { tone: 'error', label: 'Target not written', title: 'Trados reported the task as completed, but no target file newer than the last correction was found next to the bilingual file. Check again: on a synced or network drive a new file can show a moment later.' },
  none: { tone: 'neutral', label: 'No new target yet', title: 'Generate Target Translations has not run since the correction.' },
};

/** Segments corrected through Fidelis after the run (edits, Fix with AI), per file, with the state of each target. */
export function CorrectionsPanel({ run }: { run: QaRun }) {
  const project = useAppStore((s) => s.project);
  const batchRunning = useAppStore((s) => Boolean(s.batchRun?.running));
  const runFinishTasks = useAppStore((s) => s.runFinishTasks);
  const recheckTargets = useAppStore((s) => s.recheckTargets);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const summary = summarizeCorrections(run, project?.files ?? []);
  const notWritten = summary.files.filter((f) => f.target === 'missing').length;
  const canCheck = Boolean(services.batchTasks?.checkTargets) && project?.id === run.projectId;
  const checkAgain = () => {
    setChecking(true);
    void recheckTargets().finally(() => setChecking(false));
  };
  // Once per run: targets reported as not written are looked at again (a synced drive can show them late).
  const checkedRun = useRef<string | null>(null);
  useEffect(() => {
    if (!canCheck || notWritten === 0 || batchRunning || checkedRun.current === run.id) return;
    checkedRun.current = run.id;
    checkAgain();
    // checkAgain only reads the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCheck, notWritten, batchRunning, run.id]);
  if (summary.files.length === 0 && summary.findingsResolved === 0) return null;
  const pending = summary.files.length - summary.regenerated;

  return (
    <section className="corrections card" aria-label="Corrections">
      <div className="corrections-head">
        <button type="button" className="context-toggle" onClick={() => setOpen(!open)} aria-expanded={open} disabled={summary.files.length === 0}>
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <PencilLine size={15} aria-hidden />
          <strong>Corrected in QA</strong>
        </button>
        <span className="corrections-summary">
          {formatNumber(summary.segments)} segment{summary.segments === 1 ? '' : 's'} in {formatNumber(summary.files.length)} file{summary.files.length === 1 ? '' : 's'} · {formatNumber(summary.findingsResolved)} finding
          {summary.findingsResolved === 1 ? '' : 's'} resolved
        </span>
        {summary.files.length > 0 &&
          (pending === 0 ? (
            <Badge tone="success" icon={PackageCheck}>
              Targets regenerated {summary.batchAt ? formatRelativeDay(summary.batchAt) : ''}
            </Badge>
          ) : (
            <Badge tone="warning">
              {pending} of {summary.files.length} corrected file{summary.files.length === 1 ? '' : 's'} without a new target
            </Badge>
          ))}
        <span className="toolbar-spacer" />
        {notWritten > 0 && canCheck && (
          <Button size="sm" variant="ghost" icon={RefreshCw} loading={checking} onClick={checkAgain} title="Look again for the target files next to the bilingual files (read-only)">
            Check again
          </Button>
        )}
        {pending > 0 && services.batchTasks && project?.id === run.projectId && (
          <Button size="sm" variant="secondary" icon={PackageCheck} loading={batchRunning} onClick={() => void runFinishTasks()} title="Update Main Translation Memories, then Generate Target Translations">
            Update TM & generate targets
          </Button>
        )}
      </div>
      {open && summary.files.length > 0 && (
        <table className="corrections-table">
          <thead>
            <tr>
              <th>File</th>
              <th className="num">Segments corrected</th>
              <th>Last correction</th>
              <th>Target file</th>
            </tr>
          </thead>
          <tbody>
            {summary.files.map((f) => (
              <tr key={f.fileId}>
                <td>
                  <FileName name={f.fileName} />
                </td>
                <td className="num">
                  {formatNumber(f.segments)}
                  {f.byAi > 0 && <span className="muted small"> · {formatNumber(f.byAi)} with AI</span>}
                </td>
                <td className="muted">{formatRelativeDay(f.lastAt)}</td>
                <td>
                  <Badge tone={TARGET_BADGE[f.target].tone} title={TARGET_BADGE[f.target].title}>
                    {TARGET_BADGE[f.target].label}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
