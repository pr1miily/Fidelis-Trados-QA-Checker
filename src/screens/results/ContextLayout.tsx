import type { ReactNode } from 'react';
import { CircleSlash, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { Spinner } from '../../components/Layout';

/*
 * The building blocks of the Translation context dialog. Every tab is made of the same parts, so every tab has the same
 * spacing, type, dividers and states (tokens: `.cell-modal` in screens.css):
 *   ContextPanel   the scrolling content of a tab
 *   ContextIntro   one line on what the tab shows, with the tab's actions on the right
 *   ContextSection a titled group (count, metadata, actions); sections are divided by a rule, not boxed
 *   ContextList    rows divided by rules in one frame; ContextItem is a row (clickable, current)
 *   TextPair       source and translation side by side (one above the other when narrow)
 *   TextBlock      a framed text with a header line (the Excel cell panes)
 *   Facts          labels and values aligned in two columns
 *   ContextState   loading, empty, unavailable and error, in one form
 */

export function ContextPanel({ label, hidden, children }: { label: string; hidden: boolean; children: ReactNode }) {
  return (
    <div className="ctx-panel" tabIndex={0} aria-label={label} hidden={hidden}>
      {children}
    </div>
  );
}

export function ContextIntro({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ctx-intro">
      <p>{children}</p>
      {actions && <div className="ctx-actions">{actions}</div>}
    </div>
  );
}

export function ContextSection({
  title,
  icon: Icon,
  count,
  meta,
  actions,
  description,
  current,
  label,
  children,
}: {
  title: ReactNode;
  icon?: LucideIcon;
  count?: number;
  meta?: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  /** The selected segment's part: marked with the accent bar. */
  current?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <section className={cx('ctx-section', current && 'is-current')} aria-label={label}>
      <header className="ctx-section-head">
        <h3 className="ctx-section-title">
          {Icon && <Icon size={14} aria-hidden />}
          {title}
          {count !== undefined && <span className="ctx-count num">{count}</span>}
        </h3>
        {meta && <span className="ctx-meta">{meta}</span>}
        {actions && <span className="ctx-actions">{actions}</span>}
      </header>
      {description && <p className="ctx-desc">{description}</p>}
      {children}
    </section>
  );
}

export function ContextList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul className="ctx-list" aria-label={label}>
      {children}
    </ul>
  );
}

export function ContextItem({ head, children, current, onClick, ariaCurrent }: { head: ReactNode; children?: ReactNode; current?: boolean; onClick?: () => void; ariaCurrent?: boolean }) {
  const body = (
    <>
      <span className="ctx-item-head">{head}</span>
      {children}
    </>
  );
  return (
    <li className={cx('ctx-item', current && 'is-current')}>
      {onClick ? (
        <button type="button" className="ctx-item-body is-clickable" onClick={onClick} aria-current={ariaCurrent ? 'true' : undefined}>
          {body}
        </button>
      ) : (
        <div className="ctx-item-body">{body}</div>
      )}
    </li>
  );
}

export function TextPair({ source, target, labels, sourceLang, targetLang }: { source: ReactNode; target: ReactNode; labels?: [string, string]; sourceLang?: string; targetLang?: string }) {
  return (
    <span className="ctx-pair">
      <span className="ctx-text" lang={sourceLang}>
        {labels && <span className="ctx-label">{labels[0]}</span>}
        {source}
      </span>
      <span className="ctx-text" lang={targetLang}>
        {labels && <span className="ctx-label">{labels[1]}</span>}
        {target}
      </span>
    </span>
  );
}

export function TextBlock({ head, children, lang, label }: { head: ReactNode; children: ReactNode; lang?: string; label?: string }) {
  return (
    <section className="ctx-block" aria-label={label}>
      <header className="ctx-block-head">{head}</header>
      <div className="ctx-block-text" lang={lang}>
        {children}
      </div>
    </section>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode; lang?: string; tone?: 'error' }[] }) {
  return (
    <dl className="ctx-facts">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd lang={item.lang} className={cx(item.tone === 'error' && 'tone-error-text')}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const STATE_ICON: Record<'empty' | 'unavailable' | 'error', LucideIcon> = { empty: CircleSlash, unavailable: Info, error: TriangleAlert };

/** Loading, nothing found, not available here, or failed: the same frame and type everywhere in the dialog. */
export function ContextState({ kind, title, description, action, icon }: { kind: 'loading' | 'empty' | 'unavailable' | 'error'; title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  const Icon = kind === 'loading' ? null : (icon ?? STATE_ICON[kind]);
  return (
    <div className={cx('ctx-state', `is-${kind}`)} role={kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined}>
      {kind === 'loading' ? <Spinner size={16} label={typeof title === 'string' ? title : undefined} /> : Icon && <Icon size={16} aria-hidden className="ctx-state-icon" />}
      <span className="ctx-state-text">
        <strong>{title}</strong>
        {description && <span>{description}</span>}
      </span>
      {action && <span className="ctx-actions">{action}</span>}
    </div>
  );
}
