import { Check, CircleCheck, CircleDashed, CircleX, Clock, FileClock, FileSearch, FileX, OctagonX, RotateCcw, ShieldCheck, TriangleAlert, Unlink, UserCheck, X, type LucideIcon } from 'lucide-react';
import { Badge, type BadgeTone } from '../../components/Badges';
import { cx } from '../../lib/cx';
import type { FileScanStatus } from '../../qa/fileScan';
import type { GateId, GateResult, Readiness, ReadinessStatus } from '../../qa/readiness';

/*
 * One set of status indicators for Delivery readiness: every status has a label and an icon, never a color alone.
 * Evidence problems (results outdated, files not scanned, failed scans, missing resources) and evidence not checked
 * look different from quality failures; an approved exception never looks like a pass.
 */

export interface StateMeta {
  label: string;
  tone: BadgeTone;
  icon: LucideIcon;
}

export const READINESS_META: Record<ReadinessStatus, StateMeta> = {
  ready: { label: 'Ready', tone: 'success', icon: CircleCheck },
  warnings: { label: 'Ready with warnings', tone: 'warning', icon: TriangleAlert },
  blocked: { label: 'Blocked', tone: 'error', icon: OctagonX },
  review: { label: 'Needs review', tone: 'accent', icon: UserCheck },
  notEvaluated: { label: 'Not evaluated', tone: 'neutral', icon: CircleDashed },
};

export type DecisionState = 'approved' | 'rejected' | 'pending' | 'outdated' | 'notRequired';
export type GateState = 'passed' | 'failed' | 'warning' | 'exception' | 'notChecked' | 'stale' | 'notScanned' | 'scanFailed' | 'missing' | DecisionState;

export const GATE_META: Record<GateState, StateMeta> = {
  passed: { label: 'Passed', tone: 'success', icon: Check },
  failed: { label: 'Failed', tone: 'error', icon: X },
  warning: { label: 'Warning', tone: 'warning', icon: TriangleAlert },
  exception: { label: 'Approved exception', tone: 'warning', icon: ShieldCheck },
  notChecked: { label: 'Not checked', tone: 'neutral', icon: CircleDashed },
  stale: { label: 'Results outdated', tone: 'info', icon: FileClock },
  notScanned: { label: 'Not scanned', tone: 'info', icon: FileSearch },
  scanFailed: { label: 'Scan failed', tone: 'info', icon: FileX },
  missing: { label: 'Resource missing', tone: 'info', icon: Unlink },
  approved: { label: 'Approved', tone: 'success', icon: CircleCheck },
  rejected: { label: 'Rejected', tone: 'error', icon: CircleX },
  pending: { label: 'Pending', tone: 'accent', icon: Clock },
  outdated: { label: 'Outdated', tone: 'warning', icon: RotateCcw },
  notRequired: { label: 'Not required', tone: 'neutral', icon: CircleDashed },
};

/** Gates whose failure is missing or stale evidence, not a quality problem. */
const EVIDENCE: Partial<Record<GateId, GateState>> = { current: 'stale', coverage: 'notScanned', failedScans: 'scanFailed', resources: 'missing' };

export function decisionState(r: Readiness, required: boolean): DecisionState {
  if (!r.approval) return required ? 'pending' : 'notRequired';
  if (!r.approvalValid) return 'outdated';
  return r.approval.decision === 'approved' ? 'approved' : 'rejected';
}

export function gateState(g: GateResult, r: Readiness): GateState {
  if (g.id === 'approval') return decisionState(r, true);
  if (g.exception) return 'exception';
  if (g.outcome === 'pass') return 'passed';
  if (g.outcome === 'unknown') return 'notChecked';
  return EVIDENCE[g.id] ?? (g.mandatory ? 'failed' : 'warning');
}

/** Stops the delivery: a mandatory gate failing without an approved exception, or a rejection in force. */
export function isBlocking(g: GateResult, r: Readiness): boolean {
  if (g.id === 'approval') return r.approvalValid && r.approval?.decision === 'rejected';
  return g.mandatory && g.outcome === 'fail' && !g.exception;
}

export type GateGroup = 'blocking' | 'attention' | 'passed';
export function gateGroup(g: GateResult, r: Readiness): GateGroup {
  if (isBlocking(g, r)) return 'blocking';
  const s = gateState(g, r);
  return s === 'passed' || s === 'approved' ? 'passed' : 'attention';
}

/** A file's state against its latest scan, as evidence. */
export const FILE_STATE_META: Record<FileScanStatus | 'checking' | 'unknown', StateMeta> = {
  passed: { label: 'Current', tone: 'success', icon: Check },
  findings: { label: 'Current', tone: 'success', icon: Check },
  changed: { label: 'Changed since scan', tone: 'info', icon: FileClock },
  notScanned: { label: 'Not scanned', tone: 'info', icon: FileSearch },
  failed: { label: 'Scan failed', tone: 'info', icon: FileX },
  checking: { label: 'Checking…', tone: 'neutral', icon: Clock },
  unknown: { label: 'Not known', tone: 'neutral', icon: CircleDashed },
};

export function StateBadge({ meta, title, className }: { meta: StateMeta; title?: string; className?: string }) {
  return (
    <Badge tone={meta.tone} icon={meta.icon} title={title} className={cx('rd-badge', meta.icon === CircleDashed && 'is-dashed', className)}>
      {meta.label}
    </Badge>
  );
}

export function ReadinessBadge({ status, large, title }: { status: ReadinessStatus; large?: boolean; title?: string }) {
  return <StateBadge meta={READINESS_META[status]} title={title} className={cx(large && 'rd-badge-lg')} />;
}

export function GateBadge({ gate, readiness }: { gate: GateResult; readiness: Readiness }) {
  return <StateBadge meta={GATE_META[gateState(gate, readiness)]} />;
}
