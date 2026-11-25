import { useState } from 'react';
import { Check, SquarePen, X } from 'lucide-react';
import type { ProjectFile, TradosProject } from '../../models';
import { cx } from '../../lib/cx';
import { services, type DocumentSegment } from '../../services';
import type { TradosToken, TrackedChangeDecision } from '../../services/trados/types';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { SegmentText } from '../../components/SegmentText';

const KIND = { insert: 'Inserted', delete: 'Deleted', other: 'Review feedback' } as const;

/** The review view: the translation with its tracked changes, inserted text underlined and deleted text struck. */
function ReviewText({ tokens, segment }: { tokens: TradosToken[]; segment: DocumentSegment }) {
  const changes = segment.trados?.changes ?? [];
  // Consecutive tokens of the same change are one mark.
  const runs: { rev?: number; text: string }[] = [];
  for (const token of tokens) {
    const last = runs[runs.length - 1];
    if (last && last.rev === token.rev) last.text += token.v;
    else runs.push({ rev: token.rev, text: token.v });
  }
  return (
    <>
      {runs.map((run, i) => {
        const change = run.rev === undefined ? undefined : changes[run.rev];
        if (!change) return <SegmentText key={i} text={run.text} />;
        const title = `${KIND[change.type]}${change.author ? ` by ${change.author}` : ''}${change.date ? ` · ${change.date}` : ''}`;
        const Mark = change.type === 'delete' ? 'del' : 'ins';
        return (
          <Mark key={i} className={cx('tc-mark', `is-${change.type}`)} title={title}>
            <SegmentText text={run.text} />
          </Mark>
        );
      })}
    </>
  );
}

/**
 * Tracked changes of a segment, reviewed one by one or all at once, each only on the user's click: accepted or
 * rejected in the open Trados document (undoable there until it is saved) or in the file (previous version backed
 * up). Review feedback is listed but reviewed in the Trados Editor. When none is left, the segment can be edited.
 */
export function TrackedChangesReview({ project, file, segment, onReviewed }: { project: TradosProject; file: ProjectFile; segment: DocumentSegment; onReviewed: (segment: DocumentSegment) => void }) {
  const hostStatus = useAppStore((s) => s.hostStatus);
  const running = useAppStore((s) => s.activeRun?.progress.phase === 'running');
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const noteDocumentChange = useAppStore((s) => s.noteDocumentChange);
  const segmentsSaved = useAppStore((s) => s.segmentsSaved);
  const reportHostError = useAppStore((s) => s.reportHostError);
  const openInEditor = useAppStore((s) => s.openInEditor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const changes = segment.trados?.changes ?? [];
  const reviewable = changes.filter((c) => c.type !== 'other');
  const canReview = Boolean(services.documents.reviewChanges);

  const decide = async (decisions: TrackedChangeDecision[]) => {
    if (!services.documents.reviewChanges || decisions.length === 0) return;
    if (services.hostStatus && hostStatus?.state !== 'ready') return setError('Trados Studio is not answering. Nothing was changed.');
    if (running) return setError('A QA run is reading the files. Review the changes when it has finished.');
    setBusy(true);
    setError(undefined);
    try {
      const result = await services.documents.reviewChanges(project, file, segment, decisions);
      const accepted = decisions.filter((d) => d.accept).length;
      const rejected = decisions.length - accepted;
      const what = [accepted > 0 && `${accepted} accepted`, rejected > 0 && `${rejected} rejected`].filter(Boolean).join(', ');
      noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
      toast(
        services.mode === 'mock'
          ? { tone: 'success', title: `Tracked changes ${what} (demo)`, description: 'Demo data: nothing is written to any file.' }
          : result.backup
            ? { tone: 'success', title: `Tracked changes ${what}, saved to the file`, description: `The previous version of the file is kept in ${result.backup}` }
            : { tone: 'success', title: `Tracked changes ${what} in the Trados document`, description: 'Save the document to keep it. Until then Undo in the Trados Editor puts the changes back.' },
      );
      // The translation changed: the segment's findings follow (re-check), filters and selection stay.
      void segmentsSaved(file, [result.segment], Boolean(segment.trados?.inEditor), { quiet: true });
      onReviewed(result.segment);
    } catch (e) {
      setError(reportHostError(e) ? 'Trados Studio is not answering. Nothing was changed.' : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const all = async (accept: boolean) => {
    const n = reviewable.length;
    const ok = await confirm({
      title: `${accept ? 'Accept' : 'Reject'} all ${n} tracked changes?`,
      message: accept
        ? 'Inserted text stays and deleted text is removed, as in the Trados Editor.'
        : 'Inserted text is removed and deleted text comes back, as in the Trados Editor.',
      confirmLabel: accept ? 'Accept all' : 'Reject all',
    });
    if (ok) await decide(reviewable.map((c) => ({ index: c.index, accept })));
  };

  return (
    <div className="tracked-review">
      <p className="inspector-text small">
        This segment has tracked changes. Accept or reject each one: nothing changes until you choose. When none is left, the segment can be edited.
      </p>
      <div className="segment-box" lang={file.targetLanguage}>
        <ReviewText tokens={segment.trados?.review ?? []} segment={segment} />
      </div>
      <ul className="tracked-list">
        {changes.map((c) => (
          <li key={c.index}>
            <span className={cx('tc-kind', `is-${c.type}`)}>{KIND[c.type]}</span>
            <span className="tracked-text">
              <SegmentText text={c.text} />
              <span className="muted small">{[c.author, c.date].filter(Boolean).join(' · ')}</span>
            </span>
            {c.type === 'other' || !canReview ? (
              <span className="muted small">Review it in the Trados Editor</span>
            ) : (
              <span className="tracked-buttons">
                <Button size="sm" variant="secondary" icon={Check} disabled={busy} onClick={() => void decide([{ index: c.index, accept: true }])} aria-label={`Accept ${KIND[c.type].toLowerCase()} text ${c.text}`}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => void decide([{ index: c.index, accept: false }])} aria-label={`Reject ${KIND[c.type].toLowerCase()} text ${c.text}`}>
                  Reject
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="tracked-actions">
        {canReview && reviewable.length > 1 && (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void all(true)}>
              Accept all
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void all(false)}>
              Reject all
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" icon={SquarePen} onClick={() => void openInEditor(file.id, { paragraphUnitId: segment.paragraphUnitId, id: segment.id })}>
          Open in Trados Editor
        </Button>
      </div>
      {changes.length > reviewable.length && <p className="muted small">Review feedback (TQA) is accepted or rejected in the Trados Editor: Fidelis shows it but does not change it.</p>}
      {error && <p className="tone-error-text small">{error}</p>}
    </div>
  );
}
