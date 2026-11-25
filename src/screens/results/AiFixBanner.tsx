import { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Sparkles, X } from 'lucide-react';
import { diffMiddle } from '../../lib/segmentText';
import { useAppStore, type AiFixChange } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { SegmentText } from '../../components/SegmentText';

/** What the last Fix with AI changed: before and after of each segment, with Undo. */
export function AiFixBanner() {
  const fixes = useAppStore((s) => s.lastAiFixes);
  const progress = useAppStore((s) => s.aiFixProgress);
  const undo = useAppStore((s) => s.undoAiFix);
  const dismiss = useAppStore((s) => s.dismissAiFixes);
  const stop = useAppStore((s) => s.stopAiFix);
  const stopping = useAppStore((s) => s.aiFixStopRequested);
  const [open, setOpen] = useState(true);
  const [undoing, setUndoing] = useState<AiFixChange | null>(null);

  if (progress) {
    return (
      <div className="ai-fix-banner" role="status">
        <Sparkles size={15} aria-hidden />
        <span>
          Fixing with AI · <strong className="num">{progress.done}</strong> of <span className="num">{progress.total}</span> segments
        </span>
        {progress.total > 1 && (
          <Button size="sm" variant="ghost" icon={X} disabled={stopping} onClick={stop} className="ai-fix-stop" title="Stop after the segment in progress; corrections already received are still written">
            {stopping ? 'Stopping…' : 'Stop'}
          </Button>
        )}
      </div>
    );
  }
  if (fixes.length === 0) return null;

  const runUndo = async (change: AiFixChange) => {
    setUndoing(change);
    await undo(change);
    setUndoing(null);
  };

  return (
    <div className="ai-fix-banner is-done">
      <div className="ai-fix-head">
        <button type="button" className="context-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Sparkles size={15} aria-hidden /> Fixed with AI: {fixes.length === 1 ? '1 segment' : `${fixes.length} segments`}
        </button>
        <IconButton icon={X} label="Hide" size="sm" onClick={dismiss} />
      </div>
      {open && (
        <ul className="ai-fix-list">
          {fixes.map((change) => {
            const diff = diffMiddle(change.before, change.after);
            return (
              <li key={`${change.fileId}|${change.paragraphUnitId}|${change.segmentId}`}>
                <div className="ai-fix-row-head">
                  <span className="muted small">Segment {change.segmentId}</span>
                  <Button size="sm" variant="ghost" icon={RotateCcw} loading={undoing === change} disabled={Boolean(undoing)} onClick={() => void runUndo(change)}>
                    Undo
                  </Button>
                </div>
                <div className="ai-fix-diff">
                  <div className="segment-box">
                    <SegmentText text={change.before} highlights={diff && diff.before.end > diff.before.start ? [diff.before] : []} />
                  </div>
                  <div className="segment-box is-suggestion">
                    <SegmentText text={change.after} highlights={diff && diff.after.end > diff.after.start ? [diff.after] : []} tone="suggestion" />
                  </div>
                </div>
                {change.explanation && <p className="small muted">{change.explanation}</p>}
                {change.inEditor && <p className="small muted">Changed in the open Trados document: save it in Trados to keep it.</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
