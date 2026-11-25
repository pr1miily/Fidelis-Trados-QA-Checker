import { useState } from 'react';
import { ClipboardCopy, Flag, PencilLine, Scale, Sparkles } from 'lucide-react';
import type { ProjectFile, QaIssue, TradosProject } from '../../models';
import { explainFinding } from '../../qa/explain';
import { getCheck } from '../../qa/checkCatalog';
import { checkLabel } from '../../qa/configuration';
import { segmentEditKey } from '../../qa/recheck';
import { parseEditable, toEditable, type EditableTarget } from '../../qa/segmentEditing';
import { services, type DocumentSegment } from '../../services';
import type { AiSuggestResult } from '../../services/types';
import { aiRunRequest, useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { SegmentText } from '../../components/SegmentText';
import { useSegmentLookups } from './ResourcePanels';

/*
 * Explainable QA in the details panel: why a finding was reported (rule, evidence, definite or potential), AI
 * alternatives on request, and false-positive feedback. Nothing here changes the translation: a suggestion goes
 * into Edit translation, where the linguist checks it and saves it through Trados like any edit.
 */

/** The segment as Edit translation would open it (tags as markers), or why it cannot be edited here. */
async function readEditable(project: TradosProject, file: ProjectFile, issue: QaIssue): Promise<{ segment: DocumentSegment; editable: EditableTarget }> {
  const segment = (await services.documents.getSegments(project, file)).segments.find((s) => s.paragraphUnitId === issue.paragraphUnitId && s.id === issue.segmentId);
  if (!segment?.trados) throw new Error(`Segment ${issue.segmentId} was not found in ${file.name}.`);
  if (segment.trados.changes?.length) throw new Error('This segment has tracked changes: accept or reject them first (Edit translation), then use the suggestion.');
  if (!segment.trados.editable) throw new Error(`Fidelis cannot edit this segment because ${segment.trados.reason}.`);
  return { segment, editable: toEditable(segment.trados.tokens, segment.trados.sourceTokens) };
}

/** Puts a text into Edit translation (a draft), after asking; the linguist saves it. Tags must match the segment's. */
export function useEditorDraft(issue: QaIssue, onEdit: () => void) {
  const project = useAppStore((s) => s.project);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const setDraft = useAppStore((s) => s.setSegmentDraft);
  const file = project?.files.find((f) => f.id === issue.fileId);
  if (!project || !file || !services.documents.canEdit) return null;
  return async (text: string, what: string) => {
    const ok = await confirm({ title: `Use this ${what}?`, message: 'It replaces the translation in Edit translation, tags kept. Nothing is saved until you check it and save the edit.', confirmLabel: 'Use in editor' });
    if (!ok) return;
    try {
      // Read again: the draft must fit the segment as it is now.
      const { segment, editable } = await readEditable(project, file, issue);
      const parsed = parseEditable(text, editable.markers, editable.text, editable.legend, editable.restorable, editable.duplicates);
      if ('error' in parsed) throw new Error(`It does not fit the segment's tags: ${parsed.error}`);
      setDraft(segmentEditKey(file.id, issue.paragraphUnitId, issue.segmentId), {
        text,
        signature: segment.trados!.signature,
        confirmation: segment.confirmation === 'notTranslated' || segment.confirmation === 'draft' ? 'translated' : segment.confirmation,
      });
      onEdit();
      toast({ tone: 'info', title: 'Placed in the editor', description: 'Check it, then save the edit.' });
    } catch (error) {
      toast({ tone: 'error', title: 'Could not place it in the editor', description: error instanceof Error ? error.message : String(error), error, component: 'editor' });
    }
  };
}

/** Why it was flagged: the rule, definite or potential, the evidence; and the false-positive feedback. */
export function FindingExplanation({ issue }: { issue: QaIssue }) {
  const customRules = useAppStore((s) => s.config.customRules);
  const markFalsePositive = useAppStore((s) => s.markFalsePositive);
  const marked = useAppStore((s) => (issue.falsePositiveId ? s.falsePositives.find((f) => f.id === issue.falsePositiveId) : undefined));
  const [marking, setMarking] = useState(false);
  const [note, setNote] = useState('');
  const explanation = explainFinding(issue);
  const rule = getCheck(issue.checkId);
  const definite = explanation.nature === 'definite';
  return (
    <section className="inspector-section finding-why">
      <div className="inspector-section-head">
        <h3>
          <Scale size={14} aria-hidden /> Why it was flagged
        </h3>
        <span className={`history-chip ${definite ? 'is-new' : 'is-recurring'}`} title={explanation.natureReason}>
          {definite ? 'Definite error' : 'Potential issue'}
        </span>
      </div>
      <p className="inspector-text small">
        <strong>{issue.origin === 'ai' ? 'AI check' : 'Rule'}: {checkLabel(issue.checkId, customRules)}.</strong> {rule?.description}
      </p>
      <p className="inspector-text small muted">{explanation.natureReason}</p>
      {explanation.evidence.length > 0 && (
        <dl className="deflist deflist-1 compact evidence-list">
          {explanation.evidence.map((e, i) => (
            <div key={i} className="deflist-row">
              <dt>{e.label}</dt>
              <dd className="small">{e.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {issue.falsePositiveId ? (
        <p className="inline-note small">
          <Flag size={13} aria-hidden /> Marked as a false positive{marked?.note ? ` (“${marked.note}”)` : ''}. Later runs ignore this finding again while the source, the translation and the message stay the same; a change shows it again. Un-ignore withdraws the mark.
        </p>
      ) : marking ? (
        <div className="false-positive-form">
          <label className="note-field">
            <span className="field-label">Why is it not an error? (optional)</span>
            <textarea className="textarea" rows={2} value={note} autoFocus placeholder="For example: a brand name, or an intended difference" onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="tracked-actions">
            <Button
              variant="primary"
              size="sm"
              icon={Flag}
              onClick={() => {
                setMarking(false);
                void markFalsePositive(issue.id, note);
              }}
            >
              Mark as false positive
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setMarking(false)}>
              Cancel
            </Button>
          </div>
          <p className="readonly-hint">The finding is ignored and your feedback is kept on this computer (Settings exports it). QA rules do not change.</p>
        </div>
      ) : (
        issue.status !== 'ignored' && (
          <Button variant="ghost" size="sm" icon={Flag} onClick={() => setMarking(true)}>
            Not an error? Mark as false positive
          </Button>
        )
      )}
    </section>
  );
}

type Answer = (AiSuggestResult & { usable: (string | null)[] }) | { error: string };

const VERDICT = {
  error: { label: 'Likely a real error', tone: 'is-new' },
  notError: { label: 'Likely not an error here', tone: 'is-resolved' },
  unsure: { label: 'Not sure', tone: 'is-muted' },
} as const;

/** AI alternatives for the finding, on request: each with why and the model's confidence; used only through the editor. */
export function AiSuggestions({ issue, siblings, project, file, sourceLanguage, onEdit }: { issue: QaIssue; siblings: QaIssue[]; project: TradosProject; file: ProjectFile; sourceLanguage: string; onEdit: () => void }) {
  const aiEnabled = useAppStore((s) => s.aiSettings.enabled);
  const settings = useAppStore((s) => s.settings);
  const customRules = useAppStore((s) => s.config.customRules);
  const toast = useAppStore((s) => s.toast);
  const showWhitespace = settings.showWhitespace;
  const toEditor = useEditorDraft(issue, onEdit);
  const lookups = useSegmentLookups(
    project,
    { file, paragraphUnitId: issue.paragraphUnitId, segmentId: issue.segmentId, source: issue.source, target: issue.target, lookupSource: issue.lookupSource, lookupTarget: issue.lookupTarget, sourceLanguage, targetLanguage: issue.targetLanguage },
    { tm: settings.tmLookup, termbase: settings.termLookup },
  );
  const [answers, setAnswers] = useState<Map<string, Answer>>(new Map());
  const [asking, setAsking] = useState(false);
  // An answer is for one finding and one translation: after a saved edit it is asked again.
  const answerKey = `${issue.id}\u0001${issue.target}`;
  const answer = answers.get(answerKey);
  if (!services.ai.suggestFixes || !aiEnabled) return null;

  const ask = async () => {
    setAsking(true);
    try {
      const ai = await aiRunRequest('suggestions for this finding');
      if (!ai.enabled) return;
      // With the editor's markers when the segment can be edited here, so a suggestion can go into the editor.
      const base = await readEditable(project, file, issue).catch(() => null);
      const tm = lookups.tm?.state === 'done' ? (lookups.tm.value.matches.get(lookups.source) ?? []).slice(0, 3).map((m) => `${m.score}% ${m.tm}: ${m.source} → ${m.target}`) : [];
      const terms = lookups.terms?.state === 'done' ? lookups.terms.value.hits.map((h) => `${h.sourceTerm} → ${h.targetTerms.join(' / ') || '(no translation)'}${h.forbiddenTerms?.length ? ` (forbidden: ${h.forbiddenTerms.join(', ')})` : ''}`) : [];
      const evidence = explainFinding(issue).evidence.filter((e) => e.kind !== 'source' && e.kind !== 'target').map((e) => `${e.label}: ${e.value}`);
      const near = (s?: { source: string; target: string }) => (s ? [{ source: s.source, translation: s.target }] : []);
      const result = await services.ai.suggestFixes!({
        sourceLanguage,
        targetLanguage: issue.targetLanguage,
        source: issue.source,
        translation: base?.editable.text ?? issue.target,
        legend: base ? base.editable.legend.filter((l) => l.marker !== l.label).map((l) => `${l.marker} = ${l.label}`) : [],
        finding: `${checkLabel(issue.checkId, customRules)}: ${issue.message}. ${issue.detail}${issue.expected ? ` Expected: ${issue.expected}` : ''}`,
        before: near(issue.context?.previous),
        after: near(issue.context?.next),
        findings: siblings.filter((f) => f.id !== issue.id && f.status !== 'ignored').map((f) => `${f.message}: ${f.detail}`),
        terms,
        tm,
        notes: evidence,
        method: ai.method,
      });
      // Each alternative keeps the segment's tags, or it can only be copied.
      const usable = result.alternatives.map((a) => {
        if (!base) return 'This segment cannot be edited here: copy it instead.';
        const parsed = parseEditable(a.translation, base.editable.markers, base.editable.text, base.editable.legend, base.editable.restorable, base.editable.duplicates);
        return 'error' in parsed ? `The tags were changed (${parsed.error}): copy it and fix the tags instead.` : null;
      });
      setAnswers((m) => new Map(m).set(answerKey, { ...result, usable }));
    } catch (error) {
      setAnswers((m) => new Map(m).set(answerKey, { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setAsking(false);
    }
  };
  const copy = async (text: string) => {
    await services.platform.copyText(text);
    toast({ tone: 'success', title: 'Suggestion copied' });
  };

  return (
    <section className="inspector-section ai-suggestions">
      <div className="inspector-section-head">
        <h3>
          <Sparkles size={14} aria-hidden /> AI suggestions
        </h3>
        <Button variant="secondary" size="sm" icon={Sparkles} loading={asking} onClick={() => void ask()} title="Sends this segment, the finding, the segments around it, and its TM matches and terms to the AI connection of AI Settings, once you allow it">
          {answer ? 'Ask again' : 'Suggest corrections'}
        </Button>
      </div>
      {!answer && <p className="readonly-hint">Asks the AI model whether this finding is a real error here and for up to three corrected translations, each with why. Nothing is applied.</p>}
      {answer && 'error' in answer && <p className="tone-error-text small">{answer.error}</p>}
      {answer && !('error' in answer) && (
        <>
          <p className="inspector-text small">
            <span className={`history-chip ${VERDICT[answer.verdict].tone}`}>{VERDICT[answer.verdict].label}</span> {answer.assessment}
          </p>
          <p className="suggestion-note">AI-generated · not verified · {answer.via}</p>
          {answer.alternatives.length === 0 ? (
            <p className="muted small">No alternative suggested.</p>
          ) : (
            <ol className="ai-alternatives">
              {answer.alternatives.map((a, i) => (
                <li key={i}>
                  <div className="segment-box is-suggestion" lang={issue.targetLanguage}>
                    <SegmentText text={a.translation} tone="suggestion" showWhitespace={showWhitespace} />
                  </div>
                  <p className="small">
                    <span className="muted">Confidence {Math.round(a.confidence * 100)}%.</span> {a.rationale}
                  </p>
                  {answer.usable[i] && <p className="small tone-warning-text">{answer.usable[i]}</p>}
                  <div className="tracked-actions">
                    {toEditor && !answer.usable[i] && (
                      <Button variant="secondary" size="sm" icon={PencilLine} disabled={issue.locked} onClick={() => void toEditor(a.translation, 'AI suggestion')}>
                        Use in editor
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" icon={ClipboardCopy} onClick={() => void copy(a.translation)}>
                      Copy
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
