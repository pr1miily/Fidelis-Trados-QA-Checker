import type { ProjectResource, QaCategoryId, QaRun, Severity } from '../models';
import { EMPTY_ANALYTICS_FILTER, analyze, isActive, per1000, type FindingRef } from './analytics';
import type { FileScan } from './fileScan';
import type { ProjectHistory } from './history';
import { LEVEL_LABEL, LEVEL_RANK, type RiskAssessment, type RiskLevel } from './risk';

/*
 * Delivery readiness: whether a project's files and the delivery as a whole meet its quality gates, from the QA
 * history (the latest scan of each file), the files as they are now (SHA-256), the risk assessment and the project's
 * TMs and termbases. Nothing passes on missing evidence: a gate that cannot be checked is "unknown", and an unknown
 * mandatory gate makes the status "Not evaluated". Read only: findings, files and risk are never changed; approvals are
 * recorded apart (readinessStore) and never change a gate's result.
 *
 * Status, in this order:
 *   Not evaluated       no completed run, or a mandatory gate cannot be checked (file state not known, project not open);
 *   Blocked             a mandatory gate fails and no valid approval records it as an exception, or a valid rejection;
 *   Needs review        the gates pass (or failures are approved exceptions) but a required approval is missing or outdated;
 *   Ready with warnings a non-mandatory gate fails or cannot be checked, or a failure was approved as an exception;
 *   Ready               every enabled gate passes.
 */

export type GateId = 'coverage' | 'current' | 'failedScans' | 'errors' | 'warnings' | 'density' | 'categories' | 'risk' | 'resources' | 'recurring' | 'approval';
export type ReadinessStatus = 'ready' | 'warnings' | 'blocked' | 'review' | 'notEvaluated';
export type GateOutcome = 'pass' | 'fail' | 'unknown';

export const STATUS_LABEL: Record<ReadinessStatus, string> = { ready: 'Ready', warnings: 'Ready with warnings', blocked: 'Blocked', review: 'Needs review', notEvaluated: 'Not evaluated' };

export interface Gate {
  id: GateId;
  enabled: boolean;
  /** Mandatory gates block; the others warn. */
  mandatory: boolean;
  /** coverage: minimum %; errors, warnings: maximum open findings; density: maximum per 1,000 segments. */
  limit?: number;
  /** categories: QA categories that must have no open finding. */
  categories?: QaCategoryId[];
  /** risk: the highest risk level allowed. */
  maxRisk?: RiskLevel;
}

export interface GateConfig {
  version: number;
  savedAt: string;
  /** Who saved it, as entered (Fidelis has no user accounts). */
  savedBy?: string;
  note?: string;
  gates: Gate[];
}

export const GATE_INFO: Record<GateId, { name: string; description: string }> = {
  coverage: { name: 'QA coverage', description: 'The share of the project’s files that a completed QA run has read.' },
  current: { name: 'Up-to-date QA results', description: 'No file changed since its latest scan (SHA-256): its results must still be valid.' },
  failedScans: { name: 'No failed scans', description: 'No file whose latest QA attempt could not read it.' },
  errors: { name: 'Open errors', description: 'Error-severity findings still open (not reviewed, not ignored) in the latest scans.' },
  warnings: { name: 'Open warnings', description: 'Warning findings still open in the latest scans.' },
  density: { name: 'Findings per 1,000 segments', description: 'Open and reviewed findings per 1,000 segments in QA scope.' },
  categories: { name: 'Mandatory categories', description: 'QA categories that must have no open finding.' },
  risk: { name: 'Predicted risk', description: 'The highest risk level allowed by the predictive risk assessment.' },
  resources: { name: 'TMs and termbases available', description: 'No TM or termbase of the project is missing.' },
  recurring: { name: 'Nothing carried over', description: 'No finding still found by two deliveries in a row or more.' },
  approval: { name: 'Approval', description: 'A reviewer has approved it, for the evidence as it is now.' },
};

export const DEFAULT_GATES: Gate[] = [
  { id: 'coverage', enabled: true, mandatory: true, limit: 100 },
  { id: 'current', enabled: true, mandatory: true },
  { id: 'failedScans', enabled: true, mandatory: true },
  { id: 'errors', enabled: true, mandatory: true, limit: 0 },
  { id: 'warnings', enabled: true, mandatory: false, limit: 0 },
  { id: 'density', enabled: false, mandatory: false, limit: 10 },
  { id: 'categories', enabled: false, mandatory: true, categories: [] },
  { id: 'risk', enabled: true, mandatory: false, maxRisk: 'moderate' },
  { id: 'resources', enabled: true, mandatory: true },
  { id: 'recurring', enabled: true, mandatory: false },
  { id: 'approval', enabled: true, mandatory: true },
];

export interface Approval {
  id: string;
  projectId: string;
  /** 'delivery' or a file key. */
  target: string;
  decision: 'approved' | 'rejected';
  reviewer: string;
  at: string;
  comment?: string;
  /** Failed mandatory gates approved as exceptions (a reason is required). */
  exceptions: GateId[];
  /** The evidence the decision was made on: a later change makes it outdated. */
  evidence: string;
  configVersion: number;
  /** The decision it followed, as shown to the reviewer (two reviewers deciding on the same state conflict). */
  previousId?: string;
}

export interface GateResult {
  id: GateId;
  name: string;
  description: string;
  mandatory: boolean;
  outcome: GateOutcome;
  /** An approved exception: the gate still fails, a reviewer approved it with a reason. */
  exception?: Approval;
  actual: string;
  expected: string;
  /** Files and findings behind the result. */
  files: string[];
  findings: FindingRef[];
  run?: QaRun;
  action: string;
}

export interface Readiness {
  target: string;
  status: ReadinessStatus;
  /** Why, in words: the gates that decide the status. */
  reasons: string[];
  gates: GateResult[];
  /** The evidence an approval is tied to. */
  evidence: string;
  /** The latest decision on it, valid or outdated. */
  approval?: Approval;
  approvalValid: boolean;
}

export interface DeliveryReadiness {
  at: string;
  configVersion: number;
  latestRun?: QaRun;
  delivery: Readiness;
  files: Readiness[];
}

export interface ReadinessInput {
  history: ProjectHistory;
  projectId: string;
  projectFiles?: { id: string; name: string; targetLanguage: string }[];
  /** The files' state against their last scan; null while not known. */
  fileStates?: Map<string, FileScan> | null;
  resources?: ProjectResource[];
  risk?: RiskAssessment | null;
  config: GateConfig;
  approvals: Approval[];
  now?: string;
}

const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

/** The latest decision recorded for a target. */
export function latestDecision(approvals: Approval[], projectId: string, target: string): Approval | undefined {
  return approvals.filter((a) => a.projectId === projectId && a.target === target).pop();
}

/** When Consistency (TM, repeated segments) was split from Terminology (termbase): Fidelis 0.21.2. */
const CONSISTENCY_SPLIT = '2026-11-19';

/**
 * The categories a Mandatory categories gate asks for. One saved before the split meant both by Terminology (then
 * "Terminology / consistency"), and still does: a mandatory gate never checks less than when it was saved.
 */
export function gateCategories(gate: Gate, config: Pick<GateConfig, 'savedAt'>): QaCategoryId[] {
  const wanted = gate.categories ?? [];
  const legacy = Boolean(config.savedAt) && config.savedAt < CONSISTENCY_SPLIT;
  return legacy && wanted.includes('terminology') && !wanted.includes('consistency') ? [...wanted, 'consistency'] : wanted;
}

export function assessReadiness(input: ReadinessInput): DeliveryReadiness {
  const { history, config } = input;
  const at = input.now ?? new Date().toISOString();
  const a = analyze(history, EMPTY_ANALYTICS_FILTER, 'run', input.projectFiles);
  const latestRun = a.runs[a.runs.length - 1];
  const enabled = config.gates.filter((g) => g.enabled);
  const open = (ref: FindingRef) => isActive(ref.issue) && ref.issue.status === 'open';
  const keyOf = (fileId: string) => history.runs.map((r) => history.keyOf(r.id, fileId)).filter((k): k is string => Boolean(k)).pop() ?? fileId;
  const scannedKeys = new Set<string>();
  for (const run of a.runs) for (const f of run.files) scannedKeys.add(history.keyOf(run.id, f.fileId) ?? f.fileId);
  const keys = input.projectFiles ? input.projectFiles.map((f) => keyOf(f.id)) : [...new Set([...scannedKeys, ...a.coverage.failed.map((f) => f.key)])];
  const stateOf = (key: string) => {
    const f = input.projectFiles?.find((p) => keyOf(p.id) === key);
    return f && input.fileStates ? input.fileStates.get(f.id) : undefined;
  };
  const segmentsOf = (key: string) => {
    for (let i = a.runs.length - 1; i >= 0; i--) {
      const s = history.scan(a.runs[i].id, key);
      if (s) return Math.max(0, s.file.segments - s.outOfScope.size);
    }
    return 0;
  };

  function gate(g: Gate, key?: string): GateResult {
    const info = GATE_INFO[g.id];
    const base = { id: g.id, name: info.name, description: info.description, mandatory: g.mandatory, files: [] as string[], findings: [] as FindingRef[], run: latestRun };
    const items = a.overview.items.filter((r) => !key || r.key === key);
    const files = key ? [key] : keys;
    switch (g.id) {
      case 'coverage': {
        if (!input.projectFiles) return { ...base, outcome: 'unknown', actual: 'the project’s files are known for the project open only', expected: `${g.limit ?? 100}% of the files scanned`, action: 'Open the project in Fidelis.' };
        const missing = files.filter((k) => !scannedKeys.has(k));
        const share = files.length ? ((files.length - missing.length) / files.length) * 100 : 100;
        return { ...base, outcome: share >= (g.limit ?? 100) ? 'pass' : 'fail', actual: `${files.length - missing.length} of ${n(files.length, 'file')} scanned (${share.toFixed(0)}%)`, expected: `${g.limit ?? 100}% or more`, files: missing, action: 'Run QA on the files not scanned yet.' };
      }
      case 'current': {
        if (!input.projectFiles || !input.fileStates) return { ...base, outcome: 'unknown', actual: 'whether the files changed since their scan is not known yet', expected: 'No file changed since its latest scan', action: 'Wait for the files to be checked (inside Trados, with the project open).' };
        const changed = files.filter((k) => stateOf(k)?.status === 'changed');
        return { ...base, outcome: changed.length ? 'fail' : 'pass', actual: changed.length ? `${n(changed.length, 'file')} changed since ${changed.length === 1 ? 'its' : 'their'} latest scan` : 'every scanned file is as it was scanned', expected: 'No file changed since its latest scan', files: changed, action: 'Run QA again on the changed files (QA History → Re-QA).' };
      }
      case 'failedScans': {
        const failed = a.coverage.failed.filter((f) => !key || f.key === key);
        return { ...base, outcome: failed.length ? 'fail' : 'pass', actual: failed.length ? `${n(failed.length, 'file')} could not be read by ${failed.length === 1 ? 'its' : 'their'} latest attempt` : 'no failed scan', expected: 'None', files: failed.map((f) => f.key), action: 'Make the files readable and run QA on them again.' };
      }
      case 'errors':
      case 'warnings': {
        const severity: Severity = g.id === 'errors' ? 'error' : 'warning';
        const found = items.filter((r) => open(r) && r.issue.severity === severity);
        return { ...base, outcome: found.length <= (g.limit ?? 0) ? 'pass' : 'fail', actual: n(found.length, `open ${severity}`), expected: `${g.limit ?? 0} or fewer`, files: [...new Set(found.map((r) => r.key))], findings: found, action: `Correct the open ${severity}s, mark those reviewed after checking them, or mark false positives.` };
      }
      case 'density': {
        const count = items.filter((r) => isActive(r.issue)).length;
        const segments = key ? segmentsOf(key) : a.overview.segments;
        const rate = per1000(count, segments);
        if (rate === undefined) return { ...base, outcome: 'unknown', actual: 'no segment in QA scope', expected: `${g.limit ?? 10} or fewer per 1,000 segments`, action: 'Run QA on the files.' };
        return { ...base, outcome: rate <= (g.limit ?? 10) ? 'pass' : 'fail', actual: `${rate.toFixed(1)} per 1,000 segments (${count} findings, ${segments} segments)`, expected: `${g.limit ?? 10} or fewer`, files: key ? [key] : [], findings: items.filter((r) => isActive(r.issue)), action: 'Review the files with the most findings first.' };
      }
      case 'categories': {
        const wanted = gateCategories(g, config);
        const found = items.filter((r) => open(r) && wanted.includes(r.issue.categoryId));
        return { ...base, outcome: found.length ? 'fail' : 'pass', actual: wanted.length ? `${n(found.length, 'open finding')} in ${wanted.join(', ')}` : 'no category chosen', expected: 'None', files: [...new Set(found.map((r) => r.key))], findings: found, action: 'Resolve the open findings of these categories.' };
      }
      case 'risk': {
        const max = g.maxRisk ?? 'moderate';
        const level = key ? input.risk?.files.find((f) => f.id === key)?.level : input.risk?.project.level;
        if (!level) return { ...base, outcome: 'unknown', actual: 'no risk assessment', expected: `${LEVEL_LABEL[max]} or lower`, action: 'Open Analytics → Risk.' };
        // Insufficient data is not "low": it cannot pass a risk gate.
        if (level === 'insufficient') return { ...base, outcome: 'unknown', actual: 'insufficient data for a risk level', expected: `${LEVEL_LABEL[max]} or lower`, action: 'Run QA again after the next delivery to build the history.' };
        const over = key ? (LEVEL_RANK[level] > LEVEL_RANK[max] ? [key] : []) : (input.risk?.files ?? []).filter((f) => LEVEL_RANK[f.level] > LEVEL_RANK[max]).map((f) => f.id);
        return { ...base, outcome: LEVEL_RANK[level] <= LEVEL_RANK[max] ? 'pass' : 'fail', actual: LEVEL_LABEL[level], expected: `${LEVEL_LABEL[max]} or lower`, files: over, action: 'See Analytics → Risk for the evidence and the recommended actions.' };
      }
      case 'resources': {
        if (!input.resources) return { ...base, outcome: 'unknown', actual: 'the project’s TMs and termbases are known for the project open only', expected: 'None missing', action: 'Open the project in Fidelis.' };
        const missing = input.resources.filter((r) => r.enabled && r.availability === 'missing' && r.kind !== 'machineTranslation');
        return { ...base, outcome: missing.length ? 'fail' : 'pass', actual: missing.length ? `missing: ${missing.map((r) => r.name).join(', ')}` : 'none missing', expected: 'None missing', action: 'Restore or relink the missing resources in the project settings.' };
      }
      case 'recurring': {
        const u = a.resolution.unresolved.filter((x) => !key || x.ref.key === key);
        return { ...base, outcome: u.length ? 'fail' : 'pass', actual: `${n(u.length, 'finding')} carried over`, expected: 'None', files: [...new Set(u.map((x) => x.ref.key))], findings: u.map((x) => x.ref), action: 'Review the findings found by two deliveries in a row.' };
      }
      case 'approval':
        // Decided after the others: it depends on the evidence and the decisions recorded.
        return { ...base, outcome: 'unknown', actual: '', expected: 'Approved for the evidence as it is now', action: 'Review and approve.' };
    }
  }

  function readiness(target: string, key?: string): Readiness {
    const gates = enabled.map((g) => gate(g, key));
    // The evidence a decision is tied to: the latest run, the files' state, the gates' results and the configuration.
    const states = key ? stateOf(key)?.status ?? null : (input.projectFiles?.map((f) => input.fileStates?.get(f.id)?.status ?? null) ?? null);
    const evidence = JSON.stringify([latestRun?.id ?? null, config.version, states, gates.filter((x) => x.id !== 'approval').map((x) => [x.id, x.outcome, x.actual])]);
    const approval = latestDecision(input.approvals, input.projectId, target);
    const approvalValid = Boolean(approval && approval.evidence === evidence && approval.configVersion === config.version);
    const exceptions = approvalValid && approval!.decision === 'approved' ? new Set(approval!.exceptions) : new Set<GateId>();
    for (const g of gates) if (g.outcome === 'fail' && exceptions.has(g.id)) g.exception = approval;
    const approvalGate = gates.find((g) => g.id === 'approval');
    if (approvalGate) {
      approvalGate.outcome = approvalValid && approval!.decision === 'approved' ? 'pass' : 'fail';
      approvalGate.actual = !approval ? 'not reviewed yet' : !approvalValid ? `${approval.decision === 'approved' ? 'approved' : 'rejected'} by ${approval.reviewer}, but the evidence changed since: to review again` : `${approval.decision === 'approved' ? 'approved' : 'rejected'} by ${approval.reviewer}`;
    }
    const blocking = gates.filter((g) => g.mandatory && g.id !== 'approval');
    const reasons: string[] = [];
    let status: ReadinessStatus;
    if (!latestRun) {
      status = 'notEvaluated';
      reasons.push('No completed QA run.');
    } else if (blocking.some((g) => g.outcome === 'unknown')) {
      status = 'notEvaluated';
      reasons.push(...blocking.filter((g) => g.outcome === 'unknown').map((g) => `${g.name}: ${g.actual}.`));
    } else if (blocking.some((g) => g.outcome === 'fail' && !g.exception)) {
      status = 'blocked';
      reasons.push(...blocking.filter((g) => g.outcome === 'fail' && !g.exception).map((g) => `${g.name}: ${g.actual} (expected: ${g.expected}).`));
    } else if (approval && approvalValid && approval.decision === 'rejected') {
      status = 'blocked';
      reasons.push(`Rejected by ${approval.reviewer}${approval.comment ? `: ${approval.comment}` : ''}.`);
    } else if (approvalGate && approvalGate.outcome === 'fail') {
      status = 'review';
      reasons.push(`Approval: ${approvalGate.actual}.`);
    } else {
      const warned = gates.filter((g) => (g.outcome === 'fail' && (!g.mandatory || g.exception)) || (!g.mandatory && g.outcome === 'unknown'));
      status = warned.length ? 'warnings' : 'ready';
      reasons.push(...(warned.length ? warned.map((g) => `${g.name}: ${g.outcome === 'unknown' ? 'not checked' : g.actual}${g.exception ? ` (approved exception: ${g.exception.comment ?? ''})` : ''}.`) : ['Every enabled gate passes.']));
    }
    return { target, status, reasons, gates, evidence, approval, approvalValid };
  }

  return { at, configVersion: config.version, latestRun, delivery: readiness('delivery'), files: keys.map((k) => readiness(k, k)) };
}

/** A decision to record, checked: no change since the decision shown, no double record, a reason for exceptions. */
export function checkDecision(approvals: Approval[], next: Approval, current: Readiness): { ok: true } | { ok: false; error: string } {
  const latest = latestDecision(approvals, next.projectId, next.target);
  if ((latest?.id ?? undefined) !== next.previousId) return { ok: false, error: `Another decision was recorded meanwhile (${latest?.decision} by ${latest?.reviewer} at ${latest?.at}). Look at it before deciding.` };
  if (latest && latest.decision === next.decision && latest.evidence === next.evidence && latest.reviewer === next.reviewer && latest.exceptions.join() === next.exceptions.join()) return { ok: false, error: 'This decision is already recorded.' };
  if (!next.reviewer.trim()) return { ok: false, error: 'Enter the reviewer’s name.' };
  if (next.evidence !== current.evidence) return { ok: false, error: 'The evidence changed while you were deciding: look at the gates again.' };
  if (next.decision === 'approved' && current.gates.some((g) => g.mandatory && g.id !== 'approval' && g.outcome === 'unknown')) return { ok: false, error: 'A mandatory gate could not be checked: it cannot be approved until it is.' };
  const missing = current.gates.filter((g) => g.mandatory && g.id !== 'approval' && g.outcome === 'fail' && !next.exceptions.includes(g.id));
  if (next.decision === 'approved' && missing.length) return { ok: false, error: `Failed mandatory gates must be approved as exceptions, with a reason: ${missing.map((g) => g.name).join(', ')}.` };
  if ((next.exceptions.length || next.decision === 'rejected') && !next.comment?.trim()) return { ok: false, error: 'A reason is required for an exception or a rejection.' };
  return { ok: true };
}
