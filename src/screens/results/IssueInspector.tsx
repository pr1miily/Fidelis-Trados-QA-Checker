import { useEffect, useState } from 'react';
import {
  BookCheck,
  CopyCheck,
  PencilLine,
  SquarePen,
  ArrowDown,
  ArrowUp,
  Bot,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Copy,
  EyeOff,
  Lightbulb,
  ListPlus,
  MapPin,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import type { IssueStatus, QaIssue, RelatedSegment } from '../../models';
import { cx } from '../../lib/cx';
import { CONFIRMATION_LABELS } from '../../lib/format';
import { diffMiddle, stripTags } from '../../lib/segmentText';

// Texts as the consistency checks compare them: without tags, spaces collapsed, case ignored.
const compact = (text: string) => stripTags(text).replace(/&#x[0-9a-f]+;|&#\d+;/gi, '').replace(/\s+/g, ' ').trim().toLowerCase();
import { categoryLabel } from '../../qa/checkCatalog';
import { checkLabel } from '../../qa/configuration';
import { services, type DocumentSegment } from '../../services';
import { SegmentEditor } from '../../components/SegmentEditor';
import { TrackedChangesReview } from './TrackedChangesReview';
import { InspectorHistory } from '../history/FindingHistory';
import { AiSuggestions, FindingExplanation, useEditorDraft } from './FindingInsight';
import { segmentEditKey } from '../../qa/recheck';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { AiBadge, Badge, SeverityBadge } from '../../components/Badges';
import { MenuList, Popover } from '../../components/Popover';
import { ignoreRulesReveal } from '../config/ConfigSidePanels';
import { SegmentText } from '../../components/SegmentText';
import { FileName } from '../../components/FileName';
import { Kbd } from '../../components/Kbd';

export function IssueInspector({
  issue,
  segmentFindings,
  position,
  total,
  filePath,
  sourceLanguage,
  onClose,
  onPrev,
  onNext,
  onSelectFinding,
  onStatus,
  onAddIgnoreRule,
  onCopy,
  editRequested = false,
  onEditStarted,
  onOpenRelated,
}: {
  issue: QaIssue;
  /** Every shown finding of the issue's segment (the issue included), in table order. */
  segmentFindings: QaIssue[];
  position: number;
  total: number;
  filePath?: string;
  sourceLanguage: string;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSelectFinding: (id: string) => void;
  onStatus: (status: IssueStatus) => void;
  onAddIgnoreRule: () => void;
  onCopy: (what: 'source' | 'target' | 'location') => void;
  /** Open Edit translation now (a TM match or term was put in its draft). */
  editRequested?: boolean;
  onEditStarted?: () => void;
  /** Shows another occurrence of a consistency finding (its finding, or its segment). */
  onOpenRelated?: (segment: RelatedSegment) => void;
}) {
  const setIssueNote = useAppStore((s) => s.setIssueNote);
  const openInEditor = useAppStore((s) => s.openInEditor);
  const navigate = useAppStore((s) => s.navigate);
  const segmentRef = { paragraphUnitId: issue.paragraphUnitId, id: issue.segmentId };
  const pending = useAppStore((s) => s.pendingEdits[segmentEditKey(issue.fileId, issue.paragraphUnitId, issue.segmentId)]);
  const hasDraft = useAppStore((s) => Boolean(s.segmentDrafts[segmentEditKey(issue.fileId, issue.paragraphUnitId, issue.segmentId)]));
  const project = useAppStore((s) => s.project);
  const file = project?.files.find((f) => f.id === issue.fileId);
  // Editing the finding's segment: its current content is read from Trados when editing starts.
  const [edit, setEdit] = useState<
    | { state: 'loading' }
    | { state: 'review'; segment: DocumentSegment }
    | { state: 'editing'; segment: DocumentSegment }
    | { state: 'saved'; segment: DocumentSegment; before: DocumentSegment }
    | { state: 'error'; message: string }
    | null
  >(null);
  const openMatchingCorrection = useAppStore((s) => s.openMatchingCorrection);
  const openTermCorrection = useAppStore((s) => s.openTermCorrection);
  // A segment without findings (Same Source, All segments) opens here too: its text, Edit translation and the matching segments.
  const isFinding = Boolean(issue.checkId);
  // Consistency findings: which side the related segments are compared on.
  const match = issue.checkId === 'terminology.inconsistentTarget' ? 'source' : issue.checkId === 'terminology.inconsistentSource' ? 'target' : null;
  // Apply to matching segments, from any segment: the same source text; for "Same translation for different sources", the
  // segments that still have the previous translation.
  const toMatching = (edit?: { before: DocumentSegment; after: DocumentSegment }) =>
    file && openMatchingCorrection({ file, paragraphUnitId: issue.paragraphUnitId, segmentId: issue.segmentId, segmentNumber: issue.segmentNumber, edit, basis: match === 'target' ? 'previous' : 'source' });
  // Bulk Termbase Correction of the termbase entry of this finding.
  const termRef = issue.checkId === 'terminology.termbase' && issue.reference?.kind === 'termbase' ? issue.reference : null;
  useEffect(() => setEdit(null), [issue.id]);
  const toast = useAppStore((s) => s.toast);
  const noteDocumentChange = useAppStore((s) => s.noteDocumentChange);
  const recheckPendingEdits = useAppStore((s) => s.recheckPendingEdits);
  const reportHostError = useAppStore((s) => s.reportHostError);
  const [savingDocument, setSavingDocument] = useState(false);
  // Edits into a document open in the Trados Editor stay unsaved until Trados saves the document.
  const saveDocument = async () => {
    if (!project || !file) return;
    setSavingDocument(true);
    try {
      const { isDirty } = await services.documents.saveDocument(project, file);
      if (isDirty) toast({ tone: 'warning', title: 'The document still has unsaved changes', description: 'Trados did not report a completed save. Check the Trados Editor.' });
      else toast({ tone: 'success', title: `${file.name} saved`, description: 'Saved by Trados Studio. The edited segments are re-checked.' });
      noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty });
      if (!isDirty) void recheckPendingEdits(file);
    } catch (e) {
      if (!reportHostError(e)) toast({ tone: 'error', title: 'Could not save', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSavingDocument(false);
    }
  };

  const startEdit = async () => {
    if (!project || !file) return;
    setEdit({ state: 'loading' });
    try {
      const { segments } = await services.documents.getSegments(project, file);
      const segment = segments.find((s) => s.paragraphUnitId === issue.paragraphUnitId && s.id === issue.segmentId);
      if (!segment?.trados) setEdit({ state: 'error', message: `Segment ${issue.segmentId} was not found in ${file.name}.` });
      // Tracked changes are reviewed first (accept or reject each); then the segment can be edited.
      else if (segment.trados.changes?.length) setEdit({ state: 'review', segment });
      else if (!segment.trados.editable) setEdit({ state: 'error', message: `Fidelis cannot edit this segment because ${segment.trados.reason}. Use Open in Trados Editor.` });
      else setEdit({ state: 'editing', segment });
    } catch (e) {
      setEdit({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };
  useEffect(() => {
    if (!editRequested) return;
    onEditStarted?.();
    void startEdit();
    // startEdit reads the current issue; only a new request starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequested]);
  const fixWithAi = useAppStore((s) => s.fixWithAi);
  const aiFixing = useAppStore((s) => Boolean(s.aiFixProgress));
  const canFixWithAi = services.documents.canEdit && Boolean(services.ai.fixSegment);
  const aiEnabled = useAppStore((s) => s.aiSettings.enabled);
  const suggestionToEditor = useEditorDraft(issue, () => void startEdit());
  const customRules = useAppStore((s) => s.config.customRules);
  const showWhitespace = useAppStore((s) => s.settings.showWhitespace);
  const [note, setNote] = useState(issue.note ?? '');
  const [contextOpen, setContextOpen] = useState(false);
  const [findingsOpen, setFindingsOpen] = useState(true);
  const siblings = segmentFindings.some((f) => f.id === issue.id) ? segmentFindings : [issue, ...segmentFindings];
  // The segment's findings combined on its text. Left out: ignored ones (unless selected) and those
  // still showing an older text of the segment, whose ranges would point at the wrong characters.
  const highlightsOf = (side: 'source' | 'target') =>
    siblings
      .filter((f) => f[side] === issue[side] && (f.id === issue.id || f.status !== 'ignored'))
      .map((f) => ({ id: f.id, severity: f.severity, label: f.message, ranges: side === 'source' ? f.sourceHighlights : f.targetHighlights }));

  useEffect(() => {
    setNote(issue.note ?? '');
  }, [issue.id, issue.note]);

  const suggestionDiff = issue.suggestion !== undefined ? diffMiddle(issue.target, issue.suggestion) : null;
  const ignoredByRule = issue.status === 'ignored' && Boolean(issue.ignoredByRuleId);

  return (
    <aside className="inspector" aria-label="Issue details">
      <div className="inspector-header">
        <div className="inspector-badges">
          {isFinding ? <SeverityBadge severity={issue.severity} /> : <Badge tone="neutral">No QA findings</Badge>}
          <span className="inspector-check" hidden={!isFinding}>
            {categoryLabel(issue.categoryId)} · {checkLabel(issue.checkId, customRules)}
          </span>
          {issue.origin === 'ai' && <AiBadge confidence={issue.aiConfidence} />}
          {issue.addedAt && issue.status === 'open' && <span className="new-chip" title="Found by the re-check after an edit">New</span>}
          {issue.falsePositiveId && <span className="new-chip" title="Marked as not an error: ignored, and ignored again in later runs while the segment and the message stay the same">False positive</span>}
        </div>
        <div className="inspector-nav">
          <span className="muted num small">
            {position} / {total}
          </span>
          <IconButton icon={ArrowUp} label="Previous issue (↑)" size="sm" onClick={onPrev} disabled={position <= 1} />
          <IconButton icon={ArrowDown} label="Next issue (↓)" size="sm" onClick={onNext} disabled={position >= total} />
          <IconButton icon={X} label="Close details (Esc)" size="sm" onClick={onClose} />
        </div>
      </div>

      <div className="inspector-body">
        <h2 className="inspector-title">{isFinding ? issue.message : `Segment ${issue.segmentNumber}`}</h2>
        <button type="button" className="inspector-location" onClick={() => onCopy('location')} title="Copy location">
          <MapPin size={13} aria-hidden />
          <FileName name={issue.fileName} />
          <span className="muted">· Segment {issue.segmentNumber}</span>
          <Copy size={12} className="muted" aria-hidden />
        </button>

        <section className="inspector-section">
          <div className="inspector-section-head">
            <h3>Source <span className="muted">({sourceLanguage})</span></h3>
            <Button variant="ghost" size="sm" icon={Copy} onClick={() => onCopy('source')} title="Copy source (C)">
              Copy
            </Button>
          </div>
          <div className="segment-box" lang={sourceLanguage}>
            <SegmentText text={issue.source} findings={highlightsOf('source')} selectedId={issue.id} onSelectFinding={onSelectFinding} showWhitespace={showWhitespace} />
          </div>
        </section>

        <section className="inspector-section">
          <div className="inspector-section-head">
            <h3>Translation <span className="muted">({issue.targetLanguage})</span></h3>
            <Button variant="ghost" size="sm" icon={Copy} onClick={() => onCopy('target')} title="Copy translation (Shift+C)">
              Copy
            </Button>
          </div>
          <div className="segment-box" lang={issue.targetLanguage}>
            {pending ? (
              <SegmentText text={pending.target} showWhitespace={showWhitespace} />
            ) : (
              <SegmentText text={issue.target} findings={highlightsOf('target')} selectedId={issue.id} onSelectFinding={onSelectFinding} showWhitespace={showWhitespace} />
            )}
          </div>
          {pending && (
            <div className="inline-note">
              <span>Edited in the open Trados document, not saved yet. QA checks the saved file: this segment is re-checked when the document is saved.</span>
              <Button variant="secondary" size="sm" icon={Save} loading={savingDocument} onClick={() => void saveDocument()}>
                Save document
              </Button>
            </div>
          )}
          {hasDraft && !edit && services.documents.canEdit && (
            <div className="inline-note is-warning">
              <PencilLine size={14} aria-hidden /> You have an edit of this segment that is not applied yet.
              <Button variant="ghost" size="sm" onClick={() => void startEdit()}>
                Resume editing
              </Button>
            </div>
          )}
        </section>

        {siblings.length > 1 && (
          <section className="inspector-section">
            <button type="button" className="context-toggle" onClick={() => setFindingsOpen(!findingsOpen)} aria-expanded={findingsOpen}>
              {findingsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {siblings.length} findings in this segment
            </button>
            {findingsOpen && (
              <ul className="segment-findings">
                {siblings.map((f) => (
                  <li key={f.id}>
                    {/* No status label here (the table has the Status column): ignored findings are dimmed. */}
                    <button
                      type="button"
                      className={cx('segment-finding', f.id === issue.id && 'is-current', f.status === 'ignored' && 'is-ignored')}
                      aria-current={f.id === issue.id ? 'true' : undefined}
                      onClick={() => onSelectFinding(f.id)}
                    >
                      <SeverityBadge severity={f.severity} compact />
                      <span className="segment-finding-text">
                        <span>
                          {f.message}
                          {f.addedAt && f.status === 'open' && <span className="new-chip" title="Found by the re-check after an edit">New</span>}
                        </span>
                        {f.detail && <span className="small">{f.detail}</span>}
                        <span className="muted small">{checkLabel(f.checkId, customRules)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {edit && (
          <section className="inspector-section inspector-edit">
            <h3>
              <PencilLine size={14} aria-hidden /> {edit.state === 'review' ? 'Tracked changes' : 'Edit translation'} · segment {issue.segmentId}
            </h3>
            {edit.state === 'loading' && <p className="inspector-text muted">Reading the segment from Trados…</p>}
            {edit.state === 'error' && <p className="tone-error-text small">{edit.message}</p>}
            {edit.state === 'review' && project && file && (
              <TrackedChangesReview
                project={project}
                file={file}
                segment={edit.segment}
                onReviewed={(segment) => setEdit(segment.trados?.changes?.length ? { state: 'review', segment } : segment.trados?.editable ? { state: 'editing', segment } : { state: 'error', message: `Fidelis cannot edit this segment because ${segment.trados?.reason ?? 'it cannot be edited here'}. Use Open in Trados Editor.` })}
              />
            )}
            {edit.state === 'editing' && project && file && (
              <SegmentEditor project={project} file={file} segment={edit.segment} onSaved={(segment) => setEdit({ state: 'saved', segment, before: edit.segment })} onCancel={() => setEdit(null)} />
            )}
            {edit.state === 'saved' && (
              <>
                <div className="segment-box" lang={issue.targetLanguage}>
                  <SegmentText text={edit.segment.target} showWhitespace={showWhitespace} />
                </div>
                <p className="inspector-text muted small">
                  {services.mode === 'mock'
                    ? 'Demo data: changed in memory only. Nothing is written to any file and the findings are not re-checked.'
                    : edit.segment.trados?.inEditor
                      ? 'Applied to the open Trados document. The findings of this segment are re-checked when the document is saved.'
                      : 'Saved to the file and re-checked: the findings of this segment are up to date.'}
                </p>
                {file && (
                  <div className="inline-note">
                    <span>{match === 'target' ? 'Other segments with this source text may still use the previous translation.' : 'Other segments with this source text may still use another translation.'}</span>
                    <Button variant="secondary" size="sm" icon={CopyCheck} onClick={() => toMatching({ before: edit.before, after: edit.segment })} title="Lists the matching segments of the project for review before anything is changed">
                      Apply to matching segments
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {isFinding && (
        <>
        <section className="inspector-section">
          <h3>Detected issue</h3>
          <p className="inspector-text">{issue.detail}</p>
        </section>

        <section className="inspector-section">
          <h3>Expected behavior</h3>
          <p className="inspector-text">{issue.expected}</p>
        </section>

        {termRef && file && services.documents.canEdit && (
          <section className="inspector-section">
            <div className="inline-note">
              <span>Other segments of the project may also use another translation of “{termRef.source}”.</span>
              <Button
                variant="secondary"
                size="sm"
                icon={BookCheck}
                onClick={() =>
                  openTermCorrection({
                    termbase: termRef.resource,
                    entryId: termRef.entryId,
                    sourceTerms: [termRef.source],
                    targetLanguages: [issue.targetLanguage],
                    approved: termRef.terms ?? [],
                    forbidden: termRef.forbidden ?? [],
                    definition: termRef.definition,
                  })
                }
                title="Bulk Termbase Correction: finds every segment of the project with this term and proposes corrections for review"
              >
                Correct in the project…
              </Button>
            </div>
          </section>
        )}

        <FindingExplanation key={issue.id} issue={issue} />
        </>
        )}

        {issue.relatedSegments && issue.relatedSegments.length > 0 && (
          <section className="inspector-section">
            <h3>
              Related segments <span className="muted">· {issue.relatedSegments.length + 1} occurrences</span>
            </h3>
            {/* Every occurrence, this one first: where it is, its source and translation, and whether the side the
                finding is about (the translation, or the source for "same translation") is the same as here. */}
            <ul className="related-list">
              {[
                { fileName: issue.fileName, segmentNumber: issue.segmentNumber, source: issue.source, target: issue.target, fileId: issue.fileId, paragraphUnitId: issue.paragraphUnitId, segmentId: issue.segmentId, current: true },
                ...issue.relatedSegments.map((r) => ({ ...r, current: false })),
              ].map((r, index) => {
                const side = match === 'target' ? 'source' : 'target';
                const same = compact(r[side]) === compact(issue[side]);
                const location = (
                  <>
                    <span className="related-loc">
                      <FileName name={r.fileName} />
                      <span className="muted">
                        · Segment {r.segmentNumber}
                        {r.segmentId && r.segmentId !== String(r.segmentNumber) ? ` (ID ${r.segmentId})` : ''}
                      </span>
                      {r.current ? <span className="related-chip is-current">This segment</span> : <span className={cx('related-chip', !same && 'is-different')}>{side === 'target' ? (same ? 'Same translation' : !compact(r.target) ? 'Not translated' : 'Different translation') : same ? 'Same source' : 'Different source'}</span>}
                    </span>
                    <span className="related-text muted small" lang={sourceLanguage}>
                      <SegmentText text={r.source} />
                    </span>
                    <span className="related-text" lang={issue.targetLanguage}>
                      <SegmentText text={r.target} />
                    </span>
                  </>
                );
                const openable = !r.current && Boolean(r.fileId && r.paragraphUnitId && r.segmentId);
                return (
                  <li key={index} className={cx(r.current && 'is-current')} aria-current={r.current ? 'true' : undefined}>
                    {openable && onOpenRelated ? (
                      <button type="button" className="related-open" onClick={() => onOpenRelated(r)} title="Show this segment">
                        {location}
                      </button>
                    ) : (
                      <div className="related-open" title={r.current || r.segmentId ? undefined : 'Run QA again to open this segment from here'}>
                        {location}
                      </div>
                    )}
                    {openable && services.documents.canEdit && (
                      <IconButton icon={SquarePen} label="Open in Trados Editor" size="sm" onClick={() => void openInEditor(r.fileId!, { paragraphUnitId: r.paragraphUnitId!, id: r.segmentId! })} />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {isFinding && <InspectorHistory issue={issue} />}

        {isFinding && (
        <section className="inspector-section suggestion">
          <div className="inspector-section-head">
            <h3>
              <Lightbulb size={14} aria-hidden /> Suggested correction
            </h3>
            {canFixWithAi ? (
              <Button variant="secondary" size="sm" icon={Sparkles} loading={aiFixing} disabled={issue.locked} onClick={() => void fixWithAi([issue])} title="Ask the AI model for a corrected translation of this segment (all its findings) and write it to Trados">
                Fix with AI
              </Button>
            ) : (
              <span className="suggestion-note">Suggestion only · not applied</span>
            )}
          </div>
          {issue.suggestion !== undefined && suggestionDiff ? (
            <div className="segment-box is-suggestion" lang={issue.targetLanguage}>
              <SegmentText text={issue.suggestion} highlights={suggestionDiff.after.end > suggestionDiff.after.start ? [suggestionDiff.after] : []} tone="suggestion" showWhitespace={showWhitespace} />
            </div>
          ) : (
            <p className="inspector-text muted">No automatic suggestion for this finding. Correct the segment in Trados Studio.</p>
          )}
          {issue.suggestion !== undefined && suggestionToEditor && (
            <Button variant="ghost" size="sm" icon={PencilLine} disabled={issue.locked} onClick={() => void suggestionToEditor(issue.suggestion!, 'suggested correction')} title="Puts the suggestion into Edit translation, after asking; you check and save it">
              Use in editor
            </Button>
          )}
          <p className="readonly-hint">
            {canFixWithAi
              ? 'Fix with AI writes a corrected translation (tags unchanged) and re-checks the segment; the change is shown above the findings with Undo. Or edit the segment yourself.'
              : 'Suggestions are never applied automatically. Correct the segment in the segment view or the Trados Editor, then run QA again.'}
          </p>
        </section>

        )}

        {isFinding && aiEnabled && services.ai.suggestFixes && project && file && <AiSuggestions issue={issue} siblings={siblings} project={project} file={file} sourceLanguage={sourceLanguage} onEdit={() => void startEdit()} />}

        {issue.origin === 'ai' && (
          <section className="inspector-section ai-explain">
            <h3>
              <Bot size={14} aria-hidden /> AI finding
            </h3>
            <p className="inspector-text">
              Found by the AI review{issue.aiModel ? ` · ${issue.aiModel}` : ''} (confidence {Math.round((issue.aiConfidence ?? 0) * 100)}%). AI findings complement the rule-based checks and should be verified by a linguist.
            </p>
          </section>
        )}

        <section className="inspector-section">
          <h3>Location</h3>
          <dl className="deflist deflist-1 compact">
            <div className="deflist-row">
              <dt>File</dt>
              <dd className="break-all">{issue.fileName}</dd>
            </div>
            {filePath && (
              <div className="deflist-row">
                <dt>Path</dt>
                <dd className="mono small break-all">{filePath}</dd>
              </div>
            )}
            <div className="deflist-row">
              <dt>Segment</dt>
              <dd>
                #{issue.segmentNumber} <span className="muted">(ID {issue.segmentId})</span>
              </dd>
            </div>
            <div className="deflist-row">
              <dt>Paragraph unit</dt>
              <dd className="mono small">{issue.paragraphUnitId}</dd>
            </div>
            <div className="deflist-row">
              <dt>Segment status</dt>
              <dd>
                {CONFIRMATION_LABELS[issue.segmentStatus] ?? issue.segmentStatus}
                {issue.locked && <span className="muted"> · locked</span>}
                {issue.matchInfo && <span className="muted"> · {issue.matchInfo}</span>}
              </dd>
            </div>
            {issue.sourceRef && (
              <>
                <div className="deflist-row">
                  <dt>Excel source</dt>
                  <dd>
                    {issue.sourceRef.sourceCell ? `Cell ${issue.sourceRef.sourceCell}` : `Row ${issue.sourceRef.row}`}
                    {issue.sourceRef.targetCell && ` → ${issue.sourceRef.targetCell}`}
                    {issue.sourceRef.sheet && <span className="muted"> · sheet “{issue.sourceRef.sheet}”</span>}
                    <div className="small muted break-all">{issue.sourceRef.workbook}</div>
                  </dd>
                </div>
                {issue.sourceRef.taskId && (
                  <div className="deflist-row">
                    <dt>Task ID</dt>
                    <dd className="mono small">
                      {issue.sourceRef.taskId}
                      {issue.sourceRef.category && <span className="muted"> · {issue.sourceRef.category}</span>}
                    </dd>
                  </div>
                )}
                {issue.sourceRef.lengthLimit !== undefined && (
                  <div className="deflist-row">
                    <dt>Length limit</dt>
                    <dd>{issue.sourceRef.lengthLimit} characters</dd>
                  </div>
                )}
                {issue.sourceRef.reviewNote && (
                  <div className="deflist-row">
                    <dt>Review note</dt>
                    <dd className="small source-note">{issue.sourceRef.reviewNote}</dd>
                  </div>
                )}
              </>
            )}
            {issue.comments
              ?.filter((comment) => comment.replace(/\s+/g, ' ').trim() !== issue.sourceRef?.reviewNote?.replace(/\s+/g, ' ').trim())
              .map((comment, index) => (
                <div key={index} className="deflist-row">
                  <dt>Trados comment</dt>
                  <dd className="small source-note">{comment}</dd>
                </div>
              ))}
          </dl>
          <button type="button" className="context-toggle" onClick={() => setContextOpen(!contextOpen)} aria-expanded={contextOpen}>
            {contextOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Surrounding segments
          </button>
          {contextOpen && (
            <div className="context-list">
              {[issue.context?.previous, { segmentNumber: issue.segmentNumber, source: issue.source, target: issue.target }, issue.context?.next]
                .filter((s): s is NonNullable<typeof s> => Boolean(s))
                .map((s) => (
                  <div key={s.segmentNumber} className={cx('context-row', s.segmentNumber === issue.segmentNumber && 'is-current')}>
                    <span className="context-num num">{s.segmentNumber}</span>
                    <span className="context-text">
                      <SegmentText text={s.source} />
                    </span>
                    <span className="context-text">
                      <SegmentText text={s.target} />
                    </span>
                  </div>
                ))}
            </div>
          )}
        </section>

        {/* The status is set with the buttons below (R, I, U) and shown in the table. */}
        {isFinding && (
        <section className="inspector-section">
          <label className="note-field">
            <span className="field-label">Reviewer note</span>
            <textarea
              className="textarea"
              rows={2}
              value={note}
              placeholder="Add a note for the translator or project manager…"
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== (issue.note ?? '') && void setIssueNote(issue.id, note)}
            />
          </label>
        </section>
        )}
      </div>

      <div className="inspector-actions">
        {isFinding && (issue.status === 'reviewed' ? (
          <Button variant="secondary" icon={RotateCcw} onClick={() => onStatus('open')}>
            Reopen <Kbd>U</Kbd>
          </Button>
        ) : (
          <Button variant="primary" icon={CircleCheck} onClick={() => onStatus('reviewed')}>
            Mark as Reviewed <Kbd>R</Kbd>
          </Button>
        ))}
        {isFinding && (issue.status === 'ignored' ? (
          <Button variant="secondary" icon={RotateCcw} onClick={() => onStatus('open')}>
            Un-ignore
          </Button>
        ) : (
          <Button variant="secondary" icon={EyeOff} onClick={() => onStatus('ignored')}>
            Ignore <Kbd>I</Kbd>
          </Button>
        ))}
        {isFinding && (
        <Popover
          placement="up"
          trigger={({ open, toggle }) => (
            <Button variant="ghost" icon={ListPlus} iconRight={ChevronDown} onClick={toggle} aria-haspopup="menu" aria-expanded={open} title={ignoredByRule ? 'This finding is ignored by an ignore rule' : undefined}>
              Ignore Rules
            </Button>
          )}
        >
          {(close) => (
            <MenuList
              onClose={close}
              items={[
                { label: 'Add to Ignore Rules…', icon: ListPlus, onSelect: onAddIgnoreRule },
                {
                  label: 'Manage Ignore Rules',
                  icon: Settings2,
                  onSelect: () => {
                    ignoreRulesReveal.pending = true;
                    navigate('config');
                  },
                },
              ]}
            />
          )}
        </Popover>
        )}
        {services.documents.canEdit && (
          <div className="inspector-copy">
            <Button variant="ghost" size="sm" icon={PencilLine} disabled={edit?.state === 'loading' || edit?.state === 'editing'} onClick={() => void startEdit()}>
              Edit translation
            </Button>
            <Button variant="ghost" size="sm" icon={CopyCheck} onClick={() => toMatching()} title="Applies this segment's current translation to the other segments with the same source text, after you review them">
              Apply to matching segments
            </Button>
            <Button variant="ghost" size="sm" icon={SquarePen} onClick={() => void openInEditor(issue.fileId, segmentRef)}>
              Open in Trados Editor
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}
