import { useRef, useState } from 'react';
import type { ProjectFile, SegmentConfirmationLevel, TradosProject } from '../models';
import { services, type DocumentSegment } from '../services';
import { entityCharacter, parseEditable, toEditable } from '../qa/segmentEditing';
import { segmentEditKey } from '../qa/recheck';
import { CONFIRMATION_LABELS } from '../lib/format';
import { useAppStore } from '../state/appStore';
import { Button } from './Button';
import { Select } from './FormControls';

const STATUS_OPTIONS = (Object.keys(CONFIRMATION_LABELS) as SegmentConfirmationLevel[]).map((value) => ({ value, label: CONFIRMATION_LABELS[value] }));

/** A tag as the legend shows it: an entity with the character it stands for, a space or break by name. */
const legendText = (label: string) => {
  const character = entityCharacter(label);
  if (character) return `${character} ${label}`;
  if (label.trim()) return label;
  return /\n|\r/.test(label) ? 'line break' : label.includes('\t') ? 'tab' : label ? 'space' : 'empty';
};

/**
 * Edits the translation of one Trados segment. Tags are written as themselves (<b>, {0}, &#x1f384;), or as numbered
 * markers (⟨1⟩…⟨/1⟩, ⟨2/⟩) where that would be ambiguous; they are kept, and only the text between them changes. Saves straight to the file, or into the document when the file is
 * open in the Trados Editor (DocumentService.updateSegment), with the status chosen here.
 */
export function SegmentEditor({
  project,
  file,
  segment,
  onSaved,
  onCancel,
}: {
  project: TradosProject;
  file: ProjectFile;
  segment: DocumentSegment;
  onSaved: (segment: DocumentSegment, isDirty: boolean) => void;
  onCancel: () => void;
}) {
  const hostStatus = useAppStore((s) => s.hostStatus);
  const running = useAppStore((s) => s.activeRun?.progress.phase === 'running');
  const toast = useAppStore((s) => s.toast);
  const noteDocumentChange = useAppStore((s) => s.noteDocumentChange);
  const lastStatus = useAppStore((s) => s.lastSegmentStatus);
  const rememberStatus = useAppStore((s) => s.rememberSegmentStatus);
  const segmentsSaved = useAppStore((s) => s.segmentsSaved);
  const recordCorrections = useAppStore((s) => s.recordCorrections);
  const reportHostError = useAppStore((s) => s.reportHostError);
  const setDraft = useAppStore((s) => s.setSegmentDraft);
  const draftKey = segmentEditKey(file.id, segment.paragraphUnitId, segment.id);
  // The content the edit is based on: Trados refuses the edit if the segment changed since.
  const [start] = useState(() => ({ editable: toEditable(segment.trados?.tokens ?? [], segment.trados?.sourceTokens), signature: segment.trados?.signature ?? '' }));
  const restorable = start.editable.restorable;
  const area = useRef<HTMLTextAreaElement>(null);
  // Tags written as themselves need no key; numbered markers do.
  const numbered = start.editable.legend.filter((l) => l.marker !== l.label);
  // A draft typed earlier for this segment, if the segment has not changed since.
  const [draft] = useState(() => {
    const saved = useAppStore.getState().segmentDrafts[draftKey];
    return saved && saved.signature === start.signature ? saved : undefined;
  });
  const [text, setText] = useState(draft?.text ?? start.editable.text);
  // The status last chosen while the app is open; otherwise as confirming in Trados: an untranslated or
  // draft segment becomes Translated, other statuses stay.
  const [status, setStatus] = useState<SegmentConfirmationLevel>(
    () => draft?.confirmation ?? lastStatus ?? (segment.confirmation === 'notTranslated' || segment.confirmation === 'draft' ? 'translated' : segment.confirmation),
  );
  const keepDraft = (next: string, confirmation: SegmentConfirmationLevel) =>
    setDraft(draftKey, next !== start.editable.text ? { text: next, signature: start.signature, confirmation } : null);
  const cancel = () => {
    setDraft(draftKey, null);
    onCancel();
  };
  const [picked, setPicked] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const inEditor = Boolean(segment.trados?.inEditor);

  const apply = async () => {
    if (services.hostStatus && hostStatus?.state !== 'ready') return setError('Trados Studio is not answering. The edit was not saved.');
    if (running) return setError('A QA run is reading the files. Save the edit when it has finished.');
    const parsed = parseEditable(text, start.editable.markers, start.editable.text, start.editable.legend, restorable, start.editable.duplicates);
    if ('error' in parsed) return setError(parsed.error);
    setSaving(true);
    setError(undefined);
    try {
      const result = await services.documents.updateSegment(project, file, { ...segment, trados: segment.trados && { ...segment.trados, signature: start.signature } }, parsed.texts, status, parsed.inserts, parsed.removes);
      if (picked) rememberStatus(status);
      setDraft(draftKey, null);
      noteDocumentChange({ projectId: project.id.replace(/^prj_/, ''), fileIds: [file.id.replace(/^f_/, '')], isDirty: result.isDirty });
      toast(
        services.mode === 'mock'
          ? { tone: 'success', title: `Segment ${segment.id} changed (demo)`, description: 'Demo data: nothing is written to any file, and findings are not re-checked.' }
          : result.backup
            ? { tone: 'success', title: `Segment ${segment.id} saved to the file`, description: `The previous version of the file is kept in ${result.backup}` }
            : { tone: 'success', title: `Segment ${segment.id} changed in the Trados document`, description: 'Save the document to keep it.' },
      );
      recordCorrections(file, [result.segment], 'edit');
      onSaved(result.segment, result.isDirty);
      // QA Results and the Translation view show the same edit; the findings follow (re-check).
      void segmentsSaved(file, [result.segment], inEditor, { review: true });
    } catch (e) {
      setError(reportHostError(e) ? 'Trados Studio is not answering. The edit was not saved.' : e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  /** Puts a tag of the source at the cursor (in place of the selection). */
  const insert = (marker: string) => {
    const field = area.current;
    const from = field?.selectionStart ?? text.length;
    const next = text.slice(0, from) + marker + text.slice(field?.selectionEnd ?? from);
    setText(next);
    keepDraft(next, status);
    setError(undefined);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(from + marker.length, from + marker.length);
    });
  };

  return (
    <div className="segment-editor" data-segment-key={draftKey}>
      <textarea
        ref={area}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          keepDraft(e.target.value, status);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void apply();
          } else if (e.key === 'Escape') cancel();
        }}
        rows={Math.min(8, Math.max(2, Math.ceil(text.length / 70)))}
        aria-label={`Translation of segment ${segment.id}`}
        lang={file.targetLanguage}
        autoFocus
      />
      {start.editable.legend.length > 0 && (
        <div className="segment-legend small muted">
          Keep every tag once, in its place.
          {numbered.length > 0 && (
            <>
              {' '}
              Tags without visible or unambiguous text are numbered (type ⟨1⟩ as {'<1>'}, ⟨/1⟩ as {'</1>'}, ⟨2/⟩ as {'<2/>'}):{' '}
              {numbered.map((l, i) => (
                <span key={i} className="legend-item">
                  <code>{l.marker}</code> {legendText(l.label)}
                </span>
              ))}
            </>
          )}
        </div>
      )}
      {restorable.length > 0 && (
        <div className="segment-legend small muted">
          Tags of the source missing here: type one where it belongs, or put it at the cursor. It is saved as the source&apos;s own Trados tag.
          {restorable.map((r) => (
            <button key={r.id} type="button" className="legend-insert" onClick={() => insert(r.marker)} title={`Put ${r.marker} at the cursor`}>
              <code>{r.marker}</code>
              {r.marker !== r.label ? ` ${legendText(r.label)}` : entityCharacter(r.label) ? ` ${entityCharacter(r.label)}` : ''}
            </button>
          ))}
        </div>
      )}
      {start.editable.duplicates.map((d) => (
        <div key={d.indexes[0]} className="segment-legend small muted">
          <code>{d.label}</code> is here {d.indexes.length} times, in the source {d.indexes.length - d.surplus === 1 ? 'once' : `${d.indexes.length - d.surplus} times`}: delete the extra {d.surplus === 1 ? 'copy' : 'copies'}.
        </div>
      ))}
      {draft && <p className="small muted">Resumed your unapplied edit of this segment. Cancel discards it.</p>}
      {error && <p className="tone-error-text small">{error}</p>}
      <div className="segment-editor-actions">
        <Select<SegmentConfirmationLevel>
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPicked(true);
            if (text !== start.editable.text) keepDraft(text, value);
          }}
          options={STATUS_OPTIONS} aria-label="Status after saving" className="segment-status" />
        <Button variant="primary" size="sm" loading={saving} onClick={() => void apply()} title="Ctrl+Enter">
          {inEditor ? 'Apply to Trados document' : 'Save to file'}
        </Button>
        <Button variant="ghost" size="sm" onClick={cancel} title="Discard this edit">
          Cancel
        </Button>
        <span className="muted small">
          {inEditor
            ? 'Open in the Trados Editor: the translation and status go into the open document, unsaved until you save it. The source stays as it is.'
            : 'Saved to the file at once with this status. The source stays as it is; the previous file version is kept as a backup.'}
        </span>
      </div>
    </div>
  );
}
