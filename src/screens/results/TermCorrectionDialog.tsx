import { useCallback, useEffect, useRef, useState } from 'react';
import { BookCheck, Sparkles, Square } from 'lucide-react';
import type { ProjectFile, TextRange } from '../../models';
import { services } from '../../services';
import { connectionFor, connectionLabel } from '../../services/ai/aiService';
import type { DocumentSegment } from '../../services/types';
import { formatNumber } from '../../lib/format';
import { stripTags } from '../../lib/segmentText';
import {
  assessTermProposal,
  classifyTermUse,
  describeSourceMatch,
  editableOf,
  findSourceTerms,
  hitIsEntry,
  literalTermReplacement,
  type CorrectionItem,
  type TermEntrySpec,
  type TermMatch,
} from '../../qa/bulkCorrection';
import { segmentEditKey } from '../../qa/recheck';
import { useAppStore } from '../../state/appStore';
import { Badge } from '../../components/Badges';
import { Button } from '../../components/Button';
import { ProgressBar } from '../../components/DataViz';
import { SegmentedControl, Select } from '../../components/FormControls';
import { EmptyState } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { ApplySummary, applyChosen, CorrectionReview, selectable, toRows, type ReviewRow } from './CorrectionReview';

/** Bulk Termbase Correction of one entry, opened from a Terminology finding or the Termbases screen (kept over every screen). */
export function TermCorrectionDialog() {
  const spec = useAppStore((s) => s.termCorrection);
  const close = useAppStore((s) => s.closeTermCorrection);
  if (!spec) return null;
  return <TermDialog key={`${spec.termbase}|${spec.entryId ?? spec.sourceTerms[0]}`} spec={spec} onClose={close} />;
}

interface Occurrence {
  file: ProjectFile;
  segment: DocumentSegment;
  /** The entry's source terms found in the source, as whole words. */
  matches: TermMatch[];
  status: 'correct' | 'skipped' | 'needs' | 'review';
  reason: string;
}

/** The entry as the scan found it: Trados' reading of its approved and forbidden terms, or the finding's. */
interface Entry {
  sourceTerm: string;
  approved: string[];
  forbidden: string[];
  definition?: string;
  /** How the occurrences were found: Trados' term recognition, or Fidelis's term matching only (with why). */
  recognition: { by: 'trados' } | { by: 'fidelis'; why: string };
}

type Phase =
  | { state: 'scanning'; step: string; done: number; total: number }
  | { state: 'scanned' }
  | { state: 'generating'; done: number; total: number }
  | { state: 'review' }
  | { state: 'applying' }
  | { state: 'done' }
  | { state: 'error'; message: string };

function TermDialog({ spec, onClose }: { spec: TermEntrySpec; onClose: () => void }) {
  const project = useAppStore((s) => s.project);
  const aiSettings = useAppStore((s) => s.aiSettings);
  const applyCorrections = useAppStore((s) => s.applyCorrections);
  const prepareAi = useAppStore((s) => s.prepareAi);
  const confirm = useAppStore((s) => s.confirm);
  const reportHostError = useAppStore((s) => s.reportHostError);
  const [language, setLanguage] = useState(spec.targetLanguages[0] ?? '');
  const [phase, setPhase] = useState<Phase>({ state: 'scanning', step: 'Reading the files', done: 0, total: 0 });
  const [entry, setEntry] = useState<Entry | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [preferred, setPreferred] = useState('');
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [by, setBy] = useState<'ai' | 'edit'>('edit');
  const closed = useRef(false);
  const scanId = useRef(0);
  const stop = useRef<AbortController | null>(null);
  // Mounted again (React's development double run) means open again.
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      stop.current?.abort();
    };
  }, []);

  // The project's files of the language, every segment whose source has the term; in Trados, only those where Trados
  // recognises this entry (the termbase check's own search), the entry's approved and forbidden terms as Trados reads them.
  const scan = useCallback(
    async (lang: string) => {
      if (!project) return;
      // A scan for another language started since: this one's results are dropped.
      const id = ++scanId.current;
      const stale = () => closed.current || id !== scanId.current;
      setRows([]);
      setPreferred('');
      const files = project.files.filter((f) => f.targetLanguage === lang);
      const found: { file: ProjectFile; segment: DocumentSegment; matches: TermMatch[] }[] = [];
      try {
        for (const [i, file] of files.entries()) {
          if (stale()) return;
          setPhase({ state: 'scanning', step: 'Reading the files, read-only', done: i, total: files.length });
          for (const segment of (await services.documents.getSegments(project, file)).segments) {
            // Exact whole words only: "Items" or "Itemized" never bring a segment in for "item".
            const matches = findSourceTerms(spec.sourceTerms, segment.source, project.sourceLanguage);
            if (matches.length > 0) found.push({ file, segment, matches });
          }
        }
      } catch (error) {
        if (!stale()) setPhase({ state: 'error', message: reportHostError(error) ? 'Trados Studio is not answering.' : `The files could not be read: ${error instanceof Error ? error.message : String(error)}` });
        return;
      }
      let found2 = found;
      let next: Entry = { sourceTerm: spec.sourceTerms[0] ?? '', approved: spec.approved, forbidden: spec.forbidden, definition: spec.definition, recognition: { by: 'fidelis', why: 'Termbase searches need the Fidelis plug-in in Trados Studio.' } };
      const lookup = services.lookups?.terminology;
      if (lookup && found.length > 0) {
        const texts = [...new Set(found.map((o) => stripTags(o.segment.source)))];
        try {
          setPhase({ state: 'scanning', step: 'Searching the termbase as the termbase check does', done: 0, total: texts.length });
          const hits = await lookup.lookup(project, project.sourceLanguage, lang, texts, (done) => !stale() && setPhase({ state: 'scanning', step: 'Searching the termbase as the termbase check does', done, total: texts.length }));
          const hitOf = (o: (typeof found)[number]) => (hits.get(stripTags(o.segment.source)) ?? []).find((h) => hitIsEntry(spec, h));
          found2 = found.filter((o) => hitOf(o));
          const hit = found2.length > 0 ? hitOf(found2[0]) : undefined;
          next = hit
            ? { sourceTerm: hit.sourceTerm, approved: hit.targetTerms, forbidden: hit.forbiddenTerms ?? [], definition: hit.definition ?? spec.definition, recognition: { by: 'trados' } }
            : { ...next, recognition: { by: 'trados' } };
        } catch (error) {
          if (reportHostError(error)) {
            setPhase({ state: 'error', message: 'Trados Studio is not answering.' });
            return;
          }
          next = { ...next, recognition: { by: 'fidelis', why: `Trados could not search the termbase (${error instanceof Error ? error.message : String(error)}).` } };
        }
      }
      if (stale()) return;
      setEntry(next);
      setOccurrences(found2.map((o) => ({ ...o, ...classifyTermUse(o.segment, next.approved, next.forbidden) })));
      setPhase({ state: 'scanned' });
    },
    [project, spec, reportHostError],
  );
  useEffect(() => {
    void scan(language);
  }, [scan, language]);

  const toCorrect = occurrences.filter((o) => o.status === 'needs');
  const aiOn = aiSettings.enabled && Boolean(services.ai.correctTerm);
  const term = entry && { source: entry.sourceTerm, approved: entry.approved, forbidden: entry.forbidden, preferred: preferred || undefined, definition: entry.definition };

  // AI only now, after the user asked: each segment with the entry; every answer checked before review.
  const generate = async () => {
    if (!project || !entry || !term) return;
    const method = toCorrect.length > 0 && aiOn ? await prepareAi('Termbase correction') : null;
    if (method) {
      const ok = await confirm({
        title: `Generate ${formatNumber(toCorrect.length)} correction${toCorrect.length === 1 ? '' : 's'} with AI?`,
        message: `For each segment, its source, its translation and the termbase entry (“${entry.sourceTerm}” → ${entry.approved.map((t) => `“${t}”`).join(', ') || 'no approved term'}) are sent to ${connectionLabel(connectionFor(aiSettings, method))}. Nothing is written until you apply the corrections you reviewed.`,
        confirmLabel: 'Generate',
      });
      if (!ok) return;
    }
    setBy(method ? 'ai' : 'edit');
    const controller = new AbortController();
    stop.current = controller;
    const made: CorrectionItem[] = [];
    let done = 0;
    setPhase({ state: 'generating', done: 0, total: toCorrect.length });
    for (const o of occurrences) {
      const editable = editableOf(o.segment);
      const listedFor = `${describeSourceMatch(o.matches)}${entry.recognition.by !== 'trados' ? '' : services.mode === 'mock' ? '; the demo termbase search finds this entry in it' : '; Trados recognises this entry in it'}`;
      const base = { key: segmentEditKey(o.file.id, o.segment.paragraphUnitId, o.segment.id), file: o.file, segment: o.segment, original: editable.text, proposal: editable.text, listedFor };
      if (o.status !== 'needs') {
        made.push({ ...base, status: o.status, reason: o.reason });
        continue;
      }
      if (closed.current) return;
      const stopped = controller.signal.aborted;
      if (method && !stopped) {
        try {
          const answer = await services.ai.correctTerm!({
            sourceLanguage: project.sourceLanguage,
            targetLanguage: language,
            source: o.segment.source,
            translation: editable.text,
            legend: editable.legend.filter((l) => l.marker !== l.label).map((l) => `${l.marker} = ${l.label}`),
            term,
            method,
            signal: controller.signal,
          });
          const proposal = answer.status === 'alreadyCorrect' ? editable.text : answer.translation;
          made.push({ ...base, proposal, ...assessTermProposal(o.segment, proposal, term, { ai: { status: answer.status, reason: answer.reason } }) });
        } catch (error) {
          made.push({ ...base, status: 'review', reason: controller.signal.aborted ? 'Not generated (stopped): edit the translation' : `The AI model could not correct it (${error instanceof Error ? error.message : String(error)}): edit the translation` });
        }
      } else {
        // Without AI: only a forbidden term written as itself is replaced, and only by a single approved term; never "Ready".
        const replacement = preferred || (entry.approved.length === 1 ? entry.approved[0] : '');
        const literal = replacement ? literalTermReplacement(editable.text, entry.forbidden, replacement) : null;
        const checked = assessTermProposal(o.segment, literal ?? editable.text, term);
        made.push({
          ...base,
          proposal: literal ?? editable.text,
          status: 'review',
          reason: literal ? `Forbidden term replaced as written, without AI: check its form and agreement. ${checked.status === 'review' && !checked.reason.startsWith('Prepared') ? checked.reason : ''}`.trim() : stopped ? 'Not generated (stopped): edit the translation' : 'Prepared without AI: edit the translation to use the approved term',
        });
      }
      setPhase({ state: 'generating', done: ++done, total: toCorrect.length });
    }
    stop.current = null;
    setRows(toRows(made));
    setPhase({ state: 'review' });
  };

  const apply = async () => {
    setPhase({ state: 'applying' });
    setRows(await applyChosen(rows, applyCorrections, by));
    setPhase({ state: 'done' });
  };

  const terms = entry ? [entry.sourceTerm, ...spec.sourceTerms.filter((t) => t.toLocaleLowerCase() !== entry.sourceTerm.toLocaleLowerCase())] : spec.sourceTerms;
  const termRanges = (text: string): TextRange[] => findSourceTerms(terms, text, project?.sourceLanguage ?? '').map(({ start, end }) => ({ start, end }));
  const chosen = rows.filter((r) => r.selected && selectable(r)).length;
  const count = (status: Occurrence['status']) => occurrences.filter((o) => o.status === status).length;
  const busy = phase.state === 'applying' || phase.state === 'generating';

  return (
    <Modal
      open
      width={1000}
      className="corr-dialog"
      title={`Correct “${entry?.sourceTerm ?? spec.sourceTerms[0]}” in the project`}
      description={`Termbase ${spec.termbase}${spec.entryId !== undefined ? ` · entry ${spec.entryId}` : ''}. Every segment of the project whose source has this term as a whole word (any case; not inside a longer word, no plural or other form) is checked against the entry; corrections are proposed for review, and only the ones you choose are written.`}
      onClose={phase.state === 'applying' ? () => undefined : onClose}
      footer={
        <>
          {phase.state === 'generating' && (
            <Button variant="secondary" icon={Square} onClick={() => stop.current?.abort()}>
              Stop
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={phase.state === 'applying'}>
            {phase.state === 'done' ? 'Close' : 'Cancel'}
          </Button>
          {phase.state === 'scanned' && (
            <Button variant="primary" icon={toCorrect.length > 0 && aiOn ? Sparkles : BookCheck} onClick={() => void generate()}>
              {toCorrect.length === 0 ? 'Show the segments' : aiOn ? `Generate ${formatNumber(toCorrect.length)} correction${toCorrect.length === 1 ? '' : 's'} with AI` : `Prepare ${formatNumber(toCorrect.length)} correction${toCorrect.length === 1 ? '' : 's'}`}
            </Button>
          )}
          {(phase.state === 'review' || phase.state === 'applying') && (
            <Button variant="primary" icon={BookCheck} onClick={() => void apply()} disabled={chosen === 0} loading={phase.state === 'applying'}>
              Apply {formatNumber(chosen)} correction{chosen === 1 ? '' : 's'}
            </Button>
          )}
        </>
      }
    >
      <div className="corr-entry">
        {spec.targetLanguages.length > 1 && (
          <label className="corr-field">
            <span className="field-label">Target language</span>
            <Select value={language} onChange={setLanguage} disabled={busy || phase.state === 'review' || phase.state === 'done'} options={spec.targetLanguages.map((l) => ({ value: l, label: l }))} aria-label="Target language" />
          </label>
        )}
        {entry && (
          <dl className="deflist deflist-1 compact corr-entry-terms">
            <div className="deflist-row">
              <dt>Approved</dt>
              <dd lang={language}>{entry.approved.length > 0 ? entry.approved.join(' · ') : <span className="muted">No approved translation in {language}</span>}</dd>
            </div>
            {entry.forbidden.length > 0 && (
              <div className="deflist-row">
                <dt>Forbidden</dt>
                <dd lang={language} className="term-forbidden">
                  {entry.forbidden.join(' · ')}
                </dd>
              </div>
            )}
            {entry.definition && (
              <div className="deflist-row">
                <dt>Definition</dt>
                <dd className="small">{entry.definition}</dd>
              </div>
            )}
            {entry.approved.length > 1 && (phase.state === 'scanned' || phase.state === 'generating') && (
              <div className="deflist-row">
                <dt>Use</dt>
                <dd>
                  <SegmentedControl size="sm" value={preferred} onChange={setPreferred} ariaLabel="Approved term to use" options={[{ value: '', label: 'By context' }, ...entry.approved.map((t) => ({ value: t, label: t }))]} />
                </dd>
              </div>
            )}
          </dl>
        )}
        {entry?.recognition.by === 'fidelis' && <p className="inline-note is-warning small">{entry.recognition.why} The occurrences were found by Fidelis’s whole-word matching of the entry’s source terms only.</p>}
      </div>

      {phase.state === 'scanning' && (
        <div className="corr-progress">
          <p className="muted small">
            {phase.step}: <span className="num">{formatNumber(phase.done)}</span> of <span className="num">{formatNumber(phase.total)}</span>
          </p>
          <ProgressBar value={(phase.done / Math.max(1, phase.total)) * 100} size="sm" label={phase.step} />
        </div>
      )}
      {phase.state === 'generating' && (
        <div className="corr-progress">
          <p className="muted small">
            Generating corrections: <span className="num">{formatNumber(phase.done)}</span> of <span className="num">{formatNumber(phase.total)}</span>. Stop keeps what is generated; the rest is left for you to edit.
          </p>
          <ProgressBar value={(phase.done / Math.max(1, phase.total)) * 100} size="sm" label="Corrections generated" />
        </div>
      )}
      {phase.state === 'error' && <p className="inline-note is-warning">{phase.message}</p>}
      {phase.state === 'scanned' &&
        (occurrences.length === 0 ? (
          <EmptyState compact icon={BookCheck} title={`No ${language} segment has “${entry?.sourceTerm ?? spec.sourceTerms[0]}”`} description="No segment of the project’s files in this language has the term as a whole word in its source (and recognised by Trados as this entry)." />
        ) : (
          <div className="corr-scan">
            <p>
              <strong className="num">{formatNumber(occurrences.length)}</strong> segment{occurrences.length === 1 ? ' has' : 's have'} the term in {language}:
            </p>
            <div className="corr-counts">
              <Badge tone="warning">{formatNumber(toCorrect.length)} to correct</Badge>
              <Badge tone="neutral">{formatNumber(count('correct'))} already correct</Badge>
              {count('review') > 0 && <Badge tone="warning">{formatNumber(count('review'))} to review</Badge>}
              <Badge tone="neutral">{formatNumber(count('skipped'))} skipped</Badge>
            </div>
            {toCorrect.length > 0 && (
              <p className="muted small">
                {aiOn
                  ? 'The AI model fits the approved term into each sentence (its grammatical form, agreement, articles), changing nothing else; each proposal is then checked (tags, approved and forbidden terms, how much changed). Uncertain ones need your review.'
                  : 'AI is off (AI Settings): the corrections are prepared without AI. A forbidden term written as itself is replaced by the approved one; every proposal needs your review and can be edited.'}
              </p>
            )}
          </div>
        ))}
      {phase.state === 'done' && <ApplySummary rows={rows} />}
      {(phase.state === 'review' || phase.state === 'applying' || phase.state === 'done') && term && (
        <CorrectionReview
          rows={rows}
          onChange={setRows}
          sourceLanguage={project?.sourceLanguage ?? ''}
          targetLanguage={language}
          sourceHighlights={termRanges}
          disabled={phase.state === 'applying'}
          revalidate={(row, proposal) => assessTermProposal(row.segment, proposal, term, { ai: { status: 'corrected', reason: 'Edited in this review' } })}
        />
      )}
    </Modal>
  );
}
