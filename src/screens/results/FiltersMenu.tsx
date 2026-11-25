import type { ReactNode } from 'react';
import { ChevronDown, ListFilter } from 'lucide-react';
import { cx } from '../../lib/cx';
import { Checkbox } from '../../components/FormControls';
import { Popover } from '../../components/Popover';
import { FILTER_LABELS, type FilterId } from './filterBar';

export interface FilterControl {
  id: FilterId;
  /** It restricts the findings now. */
  active: boolean;
  control: ReactNode;
}

/**
 * Every filter of the findings table in one place: each one shown in the bar or kept here, with its value either way;
 * how many restrict the findings, and Reset. More settings of the table (columns) below.
 */
export function FiltersMenu({
  controls,
  visible,
  onShow,
  onDefaultBar,
  activeCount,
  onReset,
  extra,
}: {
  controls: FilterControl[];
  visible: Set<FilterId>;
  onShow: (id: FilterId, on: boolean) => void;
  onDefaultBar: () => void;
  activeCount: number;
  onReset: () => void;
  extra?: ReactNode;
}) {
  const hiddenActive = controls.filter((c) => c.active && !visible.has(c.id)).length;
  return (
    <Popover
      align="end"
      width={380}
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className={cx('filter-trigger', activeCount > 0 && 'is-active', open && 'is-open')}
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={hiddenActive > 0 ? `${hiddenActive} active filter${hiddenActive === 1 ? ' is' : 's are'} not in the bar` : 'All filters, and which ones the bar shows'}
        >
          <ListFilter size={14} aria-hidden />
          <span className="filter-trigger-label">Filters</span>
          {activeCount > 0 && <span className="filter-count num">{activeCount}</span>}
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
    >
      <div className="filter-menu">
        <div className="filter-menu-head">
          <strong>Filters</strong>
          <span className="muted small">{activeCount > 0 ? `${activeCount} active` : 'None active'}</span>
          <button type="button" className="link-btn" onClick={onReset} disabled={activeCount === 0}>
            Reset filters
          </button>
        </div>
        <ul className="filter-menu-list">
          {controls.map((c) => {
            const inBar = visible.has(c.id);
            return (
              <li key={c.id} className={cx('filter-menu-item', c.active && 'is-active')}>
                <div className="filter-menu-row">
                  <span className="filter-menu-label">
                    {FILTER_LABELS[c.id]}
                    {c.active && <span className="filter-menu-on">active</span>}
                  </span>
                  <Checkbox label="Show in bar" checked={inBar} onChange={(on) => onShow(c.id, on)} />
                </div>
                {!inBar && <div className="filter-menu-control">{c.control}</div>}
              </li>
            );
          })}
        </ul>
        {extra && <div className="filter-menu-extra">{extra}</div>}
        <div className="filter-menu-foot">
          <button type="button" className="link-btn" onClick={onDefaultBar}>
            Default bar
          </button>
          <span className="muted small">Filters not in the bar keep their values.</span>
        </div>
      </div>
    </Popover>
  );
}
