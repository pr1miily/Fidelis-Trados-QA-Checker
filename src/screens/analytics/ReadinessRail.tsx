import { useState } from 'react';
import { ArrowLeft, ArrowRight, CircleCheck, ListChecks, ShieldCheck } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import type { FindingRef } from '../../qa/analytics';
import type { Approval, GateId, Readiness } from '../../qa/readiness';
import { localStore } from '../../services/local/store';
import { useAppStore } from '../../state/appStore';
import { useReadinessStore } from '../../state/readinessStore';
import { Button } from '../../components/Button';
import { Checkbox, TextInput } from '../../components/FormControls';
import { FileName } from '../../components/FileName';
import { GATE_META, ReadinessBadge, StateBadge, decisionState, gateGroup } from './readinessUi';

/** The findings behind a target's gates that are not passing, once each. */
export function outstandingOf(r: Readiness): FindingRef[] {
  const seen = new Map<string, FindingRef>();
  for (const g of r.gates) if (g.outcome !== 'pass') for (const f of g.findings) seen.set(f.issue.id, f);
  return [...seen.values()];
}

/**
 * The selected delivery or file, beside every section: its status and why (for a file), and its review decision, in
 * one predictable place. A decision is recorded apart; it never changes a gate's result or a finding.
 */
export function ReadinessRail({
  readiness: r,
  projectId,
  configVersion,
  approvalRequired,
  nameOf,
  onBack,
  onDrill,
  onGates,
}: {
  readiness: Readiness;
  projectId: string;
  configVersion: number;
  approvalRequired: boolean;
  nameOf: (target: string) => string;
  onBack: () => void;
  onDrill: (title: string, refs: FindingRef[]) => void;
  /** Opens the Quality gates section on it; absent while that section is shown. */
  onGates?: () => void;
}) {
  const file = r.target !== 'delivery';
  const open = r.gates.filter((g) => g.id !== 'approval' && gateGroup(g, r) !== 'passed').length;
  const findings = outstandingOf(r);
  return (
    <div className="rd-rail-inner">
      <header className="rd-rail-head">
        <span className="rd-eyebrow">{file ? 'File' : 'Delivery'}</span>
        <h3 className="rd-rail-title">{file ? <FileName name={nameOf(r.target)} /> : nameOf(r.target)}</h3>
        {file && (
          <button type="button" className="link-btn small" onClick={onBack}>
            <ArrowLeft size={12} aria-hidden /> Back to the delivery
          </button>
        )}
      </header>

      {file && (
        <section className="rd-rail-section" aria-label="Readiness of the file">
          <ReadinessBadge status={r.status} />
          <ul className="rd-reasons small">
            {r.reasons.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
          <div className="rd-actions">
            {onGates && (
              <Button size="sm" variant="ghost" icon={ListChecks} onClick={onGates}>
                Its quality gates ({open} not passing)
              </Button>
            )}
            {findings.length > 0 && (
              <Button size="sm" variant="secondary" icon={ArrowRight} onClick={() => onDrill(`${nameOf(r.target)}: outstanding findings`, findings)}>
                Show {findings.length} outstanding finding{findings.length === 1 ? '' : 's'}
              </Button>
            )}
          </div>
        </section>
      )}

      <DecisionForm key={r.target} readiness={r} projectId={projectId} configVersion={configVersion} required={approvalRequired} nameOf={nameOf} />
    </div>
  );
}

function DecisionForm({ readiness: r, projectId, configVersion, required, nameOf }: { readiness: Readiness; projectId: string; configVersion: number; required: boolean; nameOf: (t: string) => string }) {
  const decide = useReadinessStore((s) => s.decide);
  const toast = useAppStore((s) => s.toast);
  const [reviewer, setReviewer] = useState(() => localStore.read<string>('reviewerName', ''));
  const [comment, setComment] = useState('');
  const [exceptions, setExceptions] = useState<GateId[]>([]);
  const [error, setError] = useState<string>();
  // The decision shown: a new one is checked against it (another recorded meanwhile is a conflict).
  const shown = r.approval;
  const state = decisionState(r, required);
  const failed = r.gates.filter((g) => g.mandatory && g.id !== 'approval' && g.outcome === 'fail');
  const chosen = exceptions.filter((g) => failed.some((f) => f.id === g));
  const record = (decision: Approval['decision']) => {
    localStore.write('reviewerName', reviewer.trim());
    const result = decide({ projectId, target: r.target, decision, reviewer: reviewer.trim(), comment: comment.trim() || undefined, exceptions: decision === 'approved' ? chosen : [], evidence: r.evidence, configVersion, previousId: shown?.id }, r);
    if (!result.ok) return setError(result.error);
    setError(undefined);
    setComment('');
    setExceptions([]);
    toast({ tone: 'success', title: `${decision === 'approved' ? 'Approved' : 'Rejected'}: ${nameOf(r.target)}`, description: 'Recorded with the evidence as it is now; a change makes it outdated.' });
  };
  return (
    <section className="rd-rail-section rd-decision" aria-label="Review decision">
      <div className="rd-decision-head">
        <h4 className="rd-subtitle">
          <ShieldCheck size={14} aria-hidden /> Review
        </h4>
        <StateBadge meta={GATE_META[state]} />
      </div>
      <p className="small">
        {state === 'notRequired' && 'The gates do not require an approval. A decision can still be recorded.'}
        {state === 'pending' && 'No reviewer has decided yet. The Approval gate requires one for the evidence as it is now.'}
        {shown && state === 'outdated' && `${shown.decision === 'approved' ? 'Approved' : 'Rejected'} by ${shown.reviewer} on ${formatDateTime(shown.at)}, but the evidence or the gates changed since. Review again.`}
        {shown && (state === 'approved' || state === 'rejected') && `${state === 'approved' ? 'Approved' : 'Rejected'} by ${shown.reviewer} on ${formatDateTime(shown.at)}${shown.comment ? `: “${shown.comment}”` : ''}.`}
      </p>

      <label className="rd-field">
        <span className="field-label">Reviewer</span>
        <TextInput value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Your name" />
        <span className="field-help">As entered: Fidelis has no user accounts.</span>
      </label>

      {failed.length > 0 && (
        <fieldset className="rd-exceptions">
          <legend className="field-label">Approve as exceptions</legend>
          {failed.map((g) => (
            <Checkbox key={g.id} checked={exceptions.includes(g.id)} onChange={(on) => setExceptions((x) => (on ? [...x, g.id] : x.filter((y) => y !== g.id)))} label={g.name} description={g.actual} />
          ))}
          <p className="field-help">An exception records that a reviewer accepted the failure, with a reason. The gate still fails everywhere, including the report; findings and QA results are not changed.</p>
        </fieldset>
      )}

      <label className="rd-field">
        <span className="field-label">Reason{failed.length ? ' (required for exceptions and rejections)' : ' (required for a rejection)'}</span>
        <textarea className="textarea" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>

      {error && (
        <p className="tone-error-text small" role="alert">
          {error}
        </p>
      )}
      <div className="rd-actions">
        <Button size="sm" variant="primary" icon={CircleCheck} disabled={r.status === 'notEvaluated'} title={r.status === 'notEvaluated' ? 'Cannot be approved until the evidence is complete' : undefined} onClick={() => record('approved')}>
          {chosen.length ? `Approve with ${chosen.length} exception${chosen.length === 1 ? '' : 's'}` : 'Approve'}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => record('rejected')}>
          Reject
        </Button>
      </div>
    </section>
  );
}
