import { useEffect, useState } from 'react';
import { CopyCheck } from 'lucide-react';
import type { ProjectFile } from '../../models';
import { services } from '../../services';
import type { DocumentSegment } from '../../services/types';
import { formatNumber } from '../../lib/format';
import { planMatching, proposalTexts, type MatchBasis, type MatchOrigin } from '../../qa/bulkCorrection';
import { useAppStore, type MatchingRequest } from '../../state/appStore';
import { Button } from '../../components/Button';
import { ProgressBar } from '../../components/DataViz';
import { SegmentedControl } from '../../components/FormControls';
import { EmptyState } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { ApplySummary, applyChosen, CorrectionReview, selectable, toRows, type ReviewRow } from './CorrectionReview';

/** Apply to matching segments, opened from any segment of QA Results or Translation (AppShell keeps it over every screen). */
export function MatchingCorrectionDialog() {
  const request = useAppStore((s) => s.matchingCorrection);
  const close = useAppStore((s) => s.closeMatchingCorrection);
  if (!request) return null;
  return <MatchingDialog key={`${request.file.id}|${request.paragraphUnitId}|${request.segmentId}`} request={request} onClose={close} />;
}

type Phase = { state: 'reading'; done: number; total: number } | { state: 'review' } | { state: 'applying' } | { state: 'done' } | { state: 'error'; message: string };

function MatchingDialog({ request, onClose }: { request: MatchingRequest; onClose: () => void }) {
  const project = useAppStore((s) => s.project);
  const applyCorrections = useAppStore((s) => s.applyCorrections);
  const reportHostError = useAppStore((s) => s.reportHostError);
  const [phase, setPhase] = useState<Phase>({ state: 'reading', done: 0, total: 0 });
  const [basis, setBasis] = useState<MatchBasis>(request.basis);
  const [read, setRead] = useState<{ files: { file: ProjectFile; segments: DocumentSegment[] }[]; origin: MatchOrigin } | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const edited = request.edit && request.edit.before.target !== request.edit.after.target;

  // Every file of the segment's target language, read once (the open Editor document as it is, unsaved edits included).
  useEffect(() => {
    if (!project) return;
    const files = project.files.filter((f) => f.targetLanguage === request.file.targetLanguage);
    // Per run: a run left behind (the dialog closed, or React running the effect again) stops and sets nothing.
    let closed = false;
    void (async () => {
      const out: { file: ProjectFile; segments: DocumentSegment[] }[] = [];
      try {
        for (const [i, file] of files.entries()) {
          if (closed) return;
          setPhase({ state: 'reading', done: i, total: files.length });
          out.push({ file, segments: (await services.documents.getSegments(project, file)).segments });
        }
      } catch (error) {
        if (!closed) setPhase({ state: 'error', message: reportHostError(error) ? 'Trados Studio is not answering.' : `The files could not be read: ${error instanceof Error ? error.message : String(error)}` });
        return;
      }
      if (closed) return;
      const current = out.find((f) => f.file.id === request.file.id)?.segments.find((s) => s.paragraphUnitId === request.paragraphUnitId && s.id === request.segmentId);
      const before = request.edit?.before ?? current;
      const after = request.edit?.after ?? current;
      if (!before || !after) {
        setPhase({ state: 'error', message: `Segment ${request.segmentNumber} was not found in ${request.file.name}.` });
        return;
      }
      setRead({ files: out, origin: { file: request.file, before, after } });
      setPhase({ state: 'review' });
    })();
    return () => {
      closed = true;
    };
  }, [project, request, reportHostError]);

  // The criteria are explicit and do not depend on the filter the segment was opened from.
  useEffect(() => {
    if (read) setRows(toRows(planMatching(read.files, read.origin, basis)));
  }, [read, basis]);

  const chosen = rows.filter((r) => r.selected && selectable(r)).length;
  const busy = phase.state === 'applying';
  const apply = async () => {
    setPhase({ state: 'applying' });
    setRows(await applyChosen(rows, applyCorrections, 'edit'));
    setPhase({ state: 'done' });
  };
  const criteria =
    basis === 'previous'
      ? `Segments of the ${request.file.targetLanguage} files whose source text is the same as segment ${request.segmentNumber}’s and that still have its previous translation. Segments with that translation but another source text are listed as skipped.`
      : `Every segment of the ${request.file.targetLanguage} files whose source text is the same as segment ${request.segmentNumber}’s: the same words, case, numbers and tags; spacing and end punctuation may differ. Sources that differ only in case or tags are listed for review, not chosen. Each gets the ${edited ? 'new' : 'current'} translation of segment ${request.segmentNumber}, between its own tags.`;

  return (
    <Modal
      open
      width={980}
      className="corr-dialog"
      title={`Apply segment ${request.segmentNumber}’s translation to matching segments`}
      description={criteria}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {phase.state === 'done' ? 'Close' : 'Cancel'}
          </Button>
          {phase.state !== 'done' && (
            <Button variant="primary" icon={CopyCheck} onClick={() => void apply()} disabled={phase.state !== 'review' || chosen === 0} loading={busy}>
              Apply to {formatNumber(chosen)} segment{chosen === 1 ? '' : 's'}
            </Button>
          )}
        </>
      }
    >
      {edited && (
        <SegmentedControl<MatchBasis>
          size="sm"
          value={basis}
          onChange={setBasis}
          ariaLabel="Which segments"
          options={[
            { value: 'source', label: 'Same source text' },
            { value: 'previous', label: 'Same source with the previous translation' },
          ]}
        />
      )}
      {phase.state === 'reading' && (
        <div className="corr-progress">
          <p className="muted small">
            Reading the files, read-only: <span className="num">{formatNumber(phase.done)}</span> of <span className="num">{formatNumber(phase.total)}</span>
          </p>
          <ProgressBar value={(phase.done / Math.max(1, phase.total)) * 100} size="sm" label="Files read" />
        </div>
      )}
      {phase.state === 'error' && <p className="inline-note is-warning">{phase.message}</p>}
      {phase.state === 'done' && <ApplySummary rows={rows} />}
      {(phase.state === 'review' || phase.state === 'applying' || phase.state === 'done') &&
        (rows.length === 0 ? (
          <EmptyState compact icon={CopyCheck} title="No other segment matches" description={basis === 'previous' ? 'No other segment with this source text has the previous translation.' : 'No other segment of these files has this source text.'} />
        ) : (
          <CorrectionReview
            rows={rows}
            onChange={setRows}
            sourceLanguage={project?.sourceLanguage ?? ''}
            targetLanguage={request.file.targetLanguage}
            disabled={busy}
            revalidate={(row, proposal) => {
              const parsed = proposalTexts({ segment: row.segment, proposal });
              return 'error' in parsed ? { status: 'review', reason: `The tags do not match the segment’s: ${parsed.error}` } : { status: row.status === 'review' ? 'review' : 'ready', reason: 'Edited in this review' };
            }}
          />
        ))}
    </Modal>
  );
}
