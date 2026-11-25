import type { ReactNode } from 'react';
import {
  Bot,
  Circle,
  CircleCheck,
  EyeOff,
  Info,
  OctagonAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { FileQaStatus, IssueStatus, Severity } from '../models';
import { cx } from '../lib/cx';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'error' | 'info';

export function Badge({ tone = 'neutral', icon: Icon, children, className, title }: { tone?: BadgeTone; icon?: LucideIcon; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cx('badge', `badge-${tone}`, className)} title={title}>
      {Icon && <Icon size={12} aria-hidden />}
      {children}
    </span>
  );
}

export const SEVERITY_META: Record<Severity, { label: string; icon: LucideIcon; tone: BadgeTone }> = {
  error: { label: 'Error', icon: OctagonAlert, tone: 'error' },
  warning: { label: 'Warning', icon: TriangleAlert, tone: 'warning' },
  info: { label: 'Info', icon: Info, tone: 'info' },
};

export function SeverityIcon({ severity, size = 14 }: { severity: Severity; size?: number }) {
  const { icon: Icon, label } = SEVERITY_META[severity];
  return <Icon size={size} className={`sev-icon sev-${severity}`} aria-label={label} role="img" />;
}

/** Severity is always shown with a distinct icon and a label, never by color alone. */
export function SeverityBadge({ severity, compact }: { severity: Severity; compact?: boolean }) {
  const meta = SEVERITY_META[severity];
  return (
    <span className={cx('sev-badge', `sev-badge-${severity}`, compact && 'is-compact')} title={meta.label}>
      <meta.icon size={13} aria-hidden />
      {!compact && <span>{meta.label}</span>}
      {compact && <span className="sr-only">{meta.label}</span>}
    </span>
  );
}

export const STATUS_META: Record<IssueStatus, { label: string; icon: LucideIcon }> = {
  open: { label: 'Open', icon: Circle },
  reviewed: { label: 'Reviewed', icon: CircleCheck },
  ignored: { label: 'Ignored', icon: EyeOff },
};

export function StatusBadge({ status, byRule }: { status: IssueStatus; byRule?: boolean }) {
  const meta = STATUS_META[status];
  return (
    <span className={cx('status-badge', `status-${status}`)} title={byRule ? 'Ignored by an ignore rule' : meta.label}>
      <meta.icon size={13} aria-hidden />
      <span>{byRule ? 'Ignored (rule)' : meta.label}</span>
    </span>
  );
}

export const FILE_STATUS_META: Record<FileQaStatus, { label: string; icon: LucideIcon }> = {
  failed: { label: 'Errors', icon: OctagonAlert },
  warnings: { label: 'Warnings', icon: TriangleAlert },
  passed: { label: 'Passed', icon: CircleCheck },
};

export function FileStatusBadge({ status }: { status: FileQaStatus }) {
  const meta = FILE_STATUS_META[status];
  return (
    <span className={cx('file-status', `file-status-${status}`)}>
      <meta.icon size={13} aria-hidden />
      <span>{meta.label}</span>
    </span>
  );
}

export function AiBadge({ confidence }: { confidence?: number }) {
  return (
    <span className="ai-badge" title={confidence !== undefined ? `AI finding · confidence ${Math.round(confidence * 100)}%` : 'AI finding'}>
      <Bot size={12} aria-hidden />
      AI{confidence !== undefined && <span className="ai-conf">{Math.round(confidence * 100)}%</span>}
    </span>
  );
}
