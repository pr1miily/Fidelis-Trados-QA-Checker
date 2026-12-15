import { useMemo, useState } from 'react';
import { PencilLine } from 'lucide-react';
import type { TextRange } from '../../models';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatNumber } from '../../lib/format';
import { diffWords } from '../../lib/segmentText';
import { proposalTexts, STATUS_LABEL, type CorrectionItem, type CorrectionStatus } from '../../qa/bulkCorrection';
import type { CorrectionEdit, CorrectionOutcome } from '../../state/appStore';
import { Badge, type BadgeTone } from '../../components/Badges';
import { Button } from '../../components/Button';
import { Checkbox, SegmentedControl } from '../../components/FormControls';
import { FileName } from '../../components/FileName';
import { SegmentText } from '../../components/SegmentText';

/** A correction as reviewed: chosen or not, and what happened when it was applied. */
export interface ReviewRow extends CorrectionItem {
  selected: boolean;
  outcome?: CorrectionOutcome['outcome'];
  outcomeReason?: string;
  inEditor?: boolean;
}

const TONE: Record<CorrectionStatus, BadgeTone> = { ready: 'success', review: 'warning', correct: 'neutral', skipped: 'neutral' };
const OUTCOME: Record<CorrectionOutcome['outcome'], { label: string; tone: BadgeTone }> = { applied: { label: 'Applied', tone: 'success' }, skipped: { label: 'Not applied', tone: 'warning' }, failed: { label: 'Failed', tone: 'error' } };

/** Rows that may be chosen: something proposed and not yet applied. */
export const selectable = (row: ReviewRow) => (row.status === 'ready' || row.status === 'review') && row.outcome !== 'applied';

/** Rows built from corrections: the ready ones chosen, those needing review not (the reviewer ticks them). */
export const toRows = (items: CorrectionItem[]): ReviewRow[] => items.map((item) => ({ ...item, selected: item.status === 'ready' }));

/** Merges what applying did into the rows: applied rows are no longer chosen. */
export function withOutcomes(rows: ReviewRow[], outcomes: CorrectionOutcome[]): ReviewRow[] {
  const byKey = new Map(outcomes.map((o) => [o.key, o]));
  return rows.map((row) => {
    const o = byKey.get(row.key);
    return o ? { ...row, outcome: o.outcome, outcomeReason: o.reason, inEditor: o.inEditor, selected: o.outcome !== 'applied' && row.selected } : row;
  });
}

/** Writes the chosen rows (applyCorrections) and returns the rows with what happened; a proposal with wrong tags is not sent. */
export async function applyChosen(rows: ReviewRow[], apply: (edits: CorrectionEdit[], by: 'edit' | 'ai') => Promise<CorrectionOutcome[]>, by: 'edit' | 'ai'): Promise<ReviewRow[]> {
  const edits: CorrectionEdit[] = [];
  const refused: CorrectionOutcome[] = [];
  for (const row of rows.filter((r) => r.selected && selectable(r))) {
    const parsed = proposalTexts(row);
    if (row.proposal === row.original) refused.push({ key: row.key, outcome: 'skipped', reason: 'Nothing to change: edit the proposal first' });
    else if ('error' in parsed) refused.push({ key: row.key, outcome: 'failed', reason: `Not applied: ${parsed.error}` });
    else edits.push({ file: row.file, segment: row.segment, texts: parsed.texts });
  }
  return withOutcomes(rows, [...refused, ...(edits.length > 0 ? await apply(edits, by) : [])]);
}

/** What applying did, in one line: applied (unsaved ones in open Trados documents), not applied, failed. */
export function ApplySummary({ rows }: { rows: ReviewRow[] }) {
  const n = (f: (r: ReviewRow) => boolean) => rows.filter(f).length;
  const applied = n((r) => r.outcome === 'applied');
  const unsaved = n((r) => r.outcome === 'applied' && Boolean(r.inEditor));
  const skipped = n((r) => r.outcome === 'skipped');
  const failed = n((r) => r.outcome === 'failed');
  return (
    <p className={cx('inline-note', failed + skipped > 0 && 'is-warning')} role="status">
      <span>
        Applied to <strong className="num">{formatNumber(applied)}</strong> segment{applied === 1 ? '' : 's'}
        {unsaved > 0 ? ` (${formatNumber(unsaved)} in documents open in the Trados Editor: save them in Trados)` : ''}
        {skipped > 0 ? ` · ${formatNumber(skipped)} not applied` : ''}
        {failed > 0 ? ` · ${formatNumber(failed)} failed` : ''}.{' '}
        {services.mode === 'mock' ? 'Demo data: changed in memory only, nothing is written to any file.' : 'Files not open in the Trados Editor were saved, each with a backup; the segments were re-checked.'}
        {failed + skipped > 0 ? ' The reasons are under Not applied.' : ''}
      </span>
    </p>
  );
}

type Filter = 'all' | CorrectionStatus | 'failed';
// shortcut: renders at most this many rows of a status at once; a "Show more" button adds more (no virtual list yet).
const PAGE = 150;

/**
 * The review of a bulk correction: every segment with its status and why, the source (the term highlighted), the
 * translation and the proposal with their differences marked, and the proposal editable. Nothing is written here.
 */
export function CorrectionReview({
  rows,
  onChange,
  sourceLanguage,
  targetLanguage,
  sourceHighlights,
  revalidate,
  disabled,
}: {
  rows: ReviewRow[];
  onChange: (rows: ReviewRow[]) => void;
  sourceLanguage: string;
  targetLanguage: string;
  sourceHighlights?: (source: string) => TextRange[];
  /** The status and reason of a proposal the reviewer edited. */
  revalidate: (row: ReviewRow, proposal: string) => { status: CorrectionStatus; reason: string };
  disabled?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const count = (f: Filter) => rows.filter((r) => matches(r, f)).length;
  const visible = useMemo(() => rows.filter((r) => matches(r, filter)), [rows, filter]);
  const update = (key: string, patch: Partial<ReviewRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.selected && selectable(r)).length;
  const failed = count('failed');
  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: `All ${formatNumber(rows.length)}` },
    { value: 'ready', label: `Ready ${formatNumber(count('ready'))}` },
    { value: 'review', label: `Review ${formatNumber(count('review'))}` },
    { value: 'correct', label: `Already correct ${formatNumber(count('correct'))}` },
    { value: 'skipped', label: `Skipped ${formatNumber(count('skipped'))}` },
    ...(failed > 0 ? [{ value: 'failed' as const, label: `Not applied ${formatNumber(failed)}` }] : []),
  ];

  return (
    <div className="corr-review">
      <div className="corr-toolbar">
        <SegmentedControl size="sm" value={filter} onChange={(f) => { setFilter(f); setShown(PAGE); }} options={filters} ariaLabel="Show corrections" />
        <span className="corr-toolbar-actions">
          <span className="muted small num">{formatNumber(chosen)} chosen</span>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(rows.map((r) => ({ ...r, selected: selectable(r) && r.status === 'ready' })))} title="Chooses every correction that is ready to apply, and only those">
            Select all ready
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled || chosen === 0} onClick={() => onChange(rows.map((r) => ({ ...r, selected: false })))}>
            Clear
          </Button>
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="muted small corr-empty">No segment has this status.</p>
      ) : (
        <ul className="corr-list">
          {visible.slice(0, shown).map((row) => {
            // Spaces too: a spacing or invisible-character correction must show what changes.
            const diff = row.proposal !== row.original ? diffWords(row.original, row.proposal, { spaces: true }) : null;
            const canChoose = selectable(row) && !disabled;
            const isEditing = editing === row.key && canChoose;
            return (
              <li key={row.key} className={cx('corr-row', `is-${row.status}`, row.selected && selectable(row) && 'is-chosen', row.outcome && `is-${row.outcome}`)}>
                <div className="corr-head">
                  <Checkbox checked={row.selected && selectable(row)} disabled={!canChoose} onChange={(on) => update(row.key, { selected: on })} ariaLabel={`Apply the correction of segment ${row.segment.id}`} />
                  <Badge tone={TONE[row.status]}>{STATUS_LABEL[row.status]}</Badge>
                  {row.outcome && (
                    <Badge tone={OUTCOME[row.outcome].tone} title={row.outcomeReason}>
                      {OUTCOME[row.outcome].label}
                      {row.outcome === 'applied' && row.inEditor ? ' · unsaved in Trados' : ''}
                    </Badge>
                  )}
                  <span className="corr-loc">
                    <FileName name={row.file.name} /> <span className="muted">· Segment {row.segment.id}</span>
                  </span>
                  {canChoose && (
                    <Button size="sm" variant="ghost" icon={PencilLine} onClick={() => setEditing(isEditing ? null : row.key)} aria-pressed={isEditing}>
                      {isEditing ? 'Done' : 'Edit'}
                    </Button>
                  )}
                </div>
                {row.listedFor && <p className="corr-why small muted">{row.listedFor}</p>}
                <p className={cx('corr-reason small', row.outcome === 'failed' || row.outcome === 'skipped' ? 'tone-error-text' : 'muted')}>{row.outcome && row.outcome !== 'applied' && row.outcomeReason ? row.outcomeReason : row.reason}</p>
                <dl className="corr-texts">
                  <dt>Source</dt>
                  <dd lang={sourceLanguage}>
                    <SegmentText text={row.segment.source} highlights={sourceHighlights?.(row.segment.source)} tone="suggestion" />
                  </dd>
                  <dt>Translation</dt>
                  <dd lang={targetLanguage}>
                    <SegmentText text={row.original} highlights={diff?.a} />
                  </dd>
                  <dt>{row.outcome === 'applied' ? 'Applied' : 'Proposed'}</dt>
                  <dd lang={targetLanguage}>
                    {isEditing ? (
                      <textarea
                        className="textarea corr-edit"
                        value={row.proposal}
                        rows={Math.min(6, Math.max(2, Math.ceil(row.proposal.length / 70)))}
                        aria-label={`Proposed translation of segment ${row.segment.id}`}
                        onChange={(e) => {
                          const next = revalidate(row, e.target.value);
                          update(row.key, { proposal: e.target.value, ...next, selected: (next.status === 'ready' || next.status === 'review') && row.selected });
                        }}
                      />
                    ) : diff ? (
                      <SegmentText text={row.proposal} highlights={diff.b} tone="suggestion" />
                    ) : (
                      <span className="muted small">No change</span>
                    )}
                  </dd>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
      {visible.length > shown && (
        <Button size="sm" variant="ghost" onClick={() => setShown(shown + PAGE)}>
          Show {formatNumber(Math.min(PAGE, visible.length - shown))} more of {formatNumber(visible.length - shown)}
        </Button>
      )}
    </div>
  );
}

function matches(row: ReviewRow, filter: Filter): boolean {
  if (filter === 'all') return true;
  if (filter === 'failed') return row.outcome === 'failed' || row.outcome === 'skipped';
  return row.status === filter;
}
