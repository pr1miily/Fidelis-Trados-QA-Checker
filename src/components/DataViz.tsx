import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, type LucideIcon } from 'lucide-react';
import type { Severity } from '../models';
import { cx } from '../lib/cx';
import { formatCompact, formatNumber } from '../lib/format';

/**
 * Stat tile: label · value · optional delta vs. a named period.
 * Delta color = direction × whether "up" is good (for issues, down is good).
 */
export function KpiTile({
  label,
  value,
  sublabel,
  delta,
  upIsGood = false,
  deltaLabel = 'vs previous run',
  icon: Icon,
  tone,
  onClick,
  active,
  title,
}: {
  label: string;
  value: number | string;
  sublabel?: ReactNode;
  delta?: number;
  upIsGood?: boolean;
  deltaLabel?: string;
  icon?: LucideIcon;
  tone?: Severity | 'success';
  onClick?: () => void;
  active?: boolean;
  title?: string;
}) {
  const content = (
    <>
      <div className="kpi-label">
        {Icon && <Icon size={14} className={cx('kpi-icon', tone && `tone-${tone}`)} aria-hidden />}
        <span>{label}</span>
      </div>
      <div className="kpi-value">{typeof value === 'number' ? formatCompact(value) : value}</div>
      {delta !== undefined && Number.isFinite(delta) && Math.abs(delta) >= 0.5 ? (
        <div className={cx('kpi-delta', (delta < 0) === !upIsGood ? 'is-good' : 'is-bad')}>
          {delta < 0 ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />}
          <span>
            {Math.abs(delta).toFixed(0)}% {deltaLabel}
          </span>
        </div>
      ) : sublabel ? (
        <div className="kpi-sub">{sublabel}</div>
      ) : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={cx('kpi', 'is-clickable', active && 'is-active')} onClick={onClick} title={title}>
        {content}
      </button>
    );
  }
  return (
    <div className="kpi" title={title}>
      {content}
    </div>
  );
}

export function ProgressBar({ value, tone = 'accent', size = 'md', label }: { value: number; tone?: 'accent' | 'success' | 'warning' | 'error'; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={cx('progress', `progress-${size}`, `progress-${tone}`)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)} aria-label={label}>
      <div className="progress-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Stacked severity bar with 2px surface gaps between segments. */
export function SeverityBar({ errors, warnings, infos, total, height = 8, showEmpty = true }: { errors: number; warnings: number; infos: number; total?: number; height?: number; showEmpty?: boolean }) {
  const sum = errors + warnings + infos;
  const base = Math.max(total ?? sum, 1);
  if (sum === 0 && !showEmpty) return null;
  const parts: { key: Severity; value: number }[] = [
    { key: 'error', value: errors },
    { key: 'warning', value: warnings },
    { key: 'info', value: infos },
  ];
  return (
    <div
      className="sev-bar"
      style={{ height }}
      role="img"
      aria-label={`${formatNumber(errors)} errors, ${formatNumber(warnings)} warnings, ${formatNumber(infos)} info`}
      title={`${formatNumber(errors)} errors · ${formatNumber(warnings)} warnings · ${formatNumber(infos)} info`}
    >
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <span key={p.key} className={`sev-bar-seg seg-${p.key}`} style={{ width: `${(p.value / base) * 100}%` }} />
        ))}
    </div>
  );
}

export function SeverityLegend() {
  return (
    <div className="sev-legend" aria-hidden>
      <span>
        <i className="seg-error" /> Error
      </span>
      <span>
        <i className="seg-warning" /> Warning
      </span>
      <span>
        <i className="seg-info" /> Info
      </span>
    </div>
  );
}

/** Horizontal bar list: one series, one color, value labelled at the tip. */
export function BarList({
  items,
  onSelect,
  maxValue,
  emptyText = 'Nothing to show',
}: {
  items: { id: string; label: string; value: number; hint?: string; icon?: ReactNode }[];
  onSelect?: (id: string) => void;
  maxValue?: number;
  emptyText?: string;
}) {
  if (items.length === 0) return <div className="empty-inline">{emptyText}</div>;
  const max = Math.max(maxValue ?? 0, ...items.map((i) => i.value), 1);
  return (
    <ul className="bar-list">
      {items.map((item) => {
        const body = (
          <>
            <span className="bar-list-label">
              {item.icon}
              <span className="truncate">{item.label}</span>
            </span>
            <span className="bar-list-track">
              <span className="bar-list-fill" style={{ width: `${(item.value / max) * 100}%` }} />
            </span>
            <span className="bar-list-value num">{formatNumber(item.value)}</span>
          </>
        );
        return (
          <li key={item.id}>
            {onSelect ? (
              <button type="button" className="bar-list-row is-clickable" onClick={() => onSelect(item.id)} title={item.hint ?? `${item.label}: ${formatNumber(item.value)}`}>
                {body}
              </button>
            ) : (
              <div className="bar-list-row" title={item.hint}>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Meter: fill on a lighter track of the same ramp. */
export function Meter({ value, max, tone = 'accent' }: { value: number; max: number; tone?: 'accent' | 'warning' | 'error' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const effectiveTone = tone === 'accent' && pct >= 90 ? 'error' : tone === 'accent' && pct >= 75 ? 'warning' : tone;
  return (
    <div className={cx('meter', `meter-${effectiveTone}`)} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="meter-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}
