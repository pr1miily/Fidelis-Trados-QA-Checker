import type { ReactNode } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { cx } from '../lib/cx';
import { LoadingCat } from './LoadingCat';
import { formatLanguage } from '../lib/languages';

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        {eyebrow && <div className="page-eyebrow">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  padded = true,
  icon: Icon,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
  icon?: LucideIcon;
}) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <div className="card-header">
          <div className="card-heading">
            {title && (
              <h2 className="card-title">
                {Icon && <Icon size={15} aria-hidden />}
                {title}
              </h2>
            )}
            {subtitle && <div className="card-subtitle">{subtitle}</div>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      <div className={cx('card-body', !padded && 'is-flush')}>{children}</div>
    </section>
  );
}

export function EmptyState({ icon: Icon, title, description, actions, compact }: { icon?: LucideIcon; title: ReactNode; description?: ReactNode; actions?: ReactNode; compact?: boolean }) {
  return (
    <div className={cx('empty-state', compact && 'is-compact')}>
      {Icon && (
        <div className="empty-icon">
          <Icon size={compact ? 20 : 26} aria-hidden />
        </div>
      )}
      <div className="empty-title">{title}</div>
      {description && <div className="empty-desc">{description}</div>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

export function LanguagePair({ source, targets, display = 'code', compact }: { source: string; targets: string[]; display?: 'code' | 'name'; compact?: boolean }) {
  const shown = compact && targets.length > 2 ? targets.slice(0, 2) : targets;
  return (
    <span className="lang-pair" title={`${formatLanguage(source, 'name')} → ${targets.map((t) => formatLanguage(t, 'name')).join(', ')}`}>
      <span className="lang-chip">{formatLanguage(source, display)}</span>
      <ArrowRight size={12} className="lang-arrow" aria-hidden />
      {shown.map((target) => (
        <span key={target} className="lang-chip is-target">
          {formatLanguage(target, display)}
        </span>
      ))}
      {shown.length < targets.length && <span className="lang-more">+{targets.length - shown.length}</span>}
    </span>
  );
}

/** The Fidelis cat while something loads: the TM and Termbase panels, the Termbases screen. */
export function CatLoader({ label, size = 96, className }: { label: string; size?: number; className?: string }) {
  return (
    <div className={cx('resource-loading', className)} role="status" aria-label={label}>
      <LoadingCat size={size} aria-hidden />
    </div>
  );
}

export function Spinner({ size = 16, label }: { size?: number; label?: string }) {
  return (
    <span className="spinner" role="status" aria-label={label ?? 'Loading'}>
      <LoadingCat size={size} aria-hidden />
    </span>
  );
}

export function DefinitionList({ items, columns = 1 }: { items: { label: ReactNode; value: ReactNode; mono?: boolean }[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cx('deflist', `deflist-${columns}`)}>
      {items.map((item, index) => (
        <div key={index} className="deflist-row">
          <dt>{item.label}</dt>
          <dd className={item.mono ? 'mono' : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
