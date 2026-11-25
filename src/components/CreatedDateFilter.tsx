import { ChevronDown } from 'lucide-react';
import { cx } from '../lib/cx';
import { describeCreatedFilter, isCreatedFilterActive, NO_CREATED_FILTER, today, type CreatedFilter } from '../lib/createdFilter';
import { SegmentedControl } from './FormControls';
import { Popover } from './Popover';

const MODES = [
  { value: 'day' as const, label: 'Date', title: 'Projects created on one day' },
  { value: 'range' as const, label: 'Range', title: 'Projects created between two days, both included' },
  { value: 'month' as const, label: 'Month', title: 'Projects created in one month' },
];

/** A mode switched to without its own value takes it from the one shown (a day becomes its month, a one-day range). */
function switchMode(filter: CreatedFilter, mode: CreatedFilter['mode']): CreatedFilter {
  const next = { ...filter, mode };
  if (mode === 'range' && !next.from && !next.to && filter.day) Object.assign(next, { from: filter.day, to: filter.day });
  if (mode === 'month' && !next.month) next.month = (filter.day || filter.from || filter.to).slice(0, 7);
  if (mode === 'day' && !next.day) next.day = filter.from || filter.to;
  return next;
}

/**
 * Created filter of the project lists (Select Trados project, Projects): one day (the default), a range of days or a
 * month, on this computer's calendar. `withoutDate`: listed projects without a creation date, left out while it is set.
 */
export function CreatedDateFilter({ filter, onChange, withoutDate = 0 }: { filter: CreatedFilter; onChange: (filter: CreatedFilter) => void; withoutDate?: number }) {
  const active = isCreatedFilterActive(filter);
  const set = (patch: Partial<CreatedFilter>) => onChange({ ...filter, ...patch });
  return (
    <Popover
      width={300}
      // At the end of its row; fixed to the window: the Select Trados project dialog's body would clip it.
      align="end"
      fixed
      trigger={({ open, toggle }) => (
        <button type="button" className={cx('filter-trigger', active && 'is-active', open && 'is-open')} onClick={toggle} aria-haspopup="dialog" aria-expanded={open} title="Filter by the date the project was created in Trados">
          <span className="filter-trigger-label">Created</span>
          <span className="filter-trigger-value">{describeCreatedFilter(filter)}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
    >
      <div className="filter-panel created-panel">
        <SegmentedControl size="sm" ariaLabel="Created: one date, a range or a month" value={filter.mode} options={MODES} onChange={(mode) => onChange(switchMode(filter, mode))} />
        {filter.mode === 'day' && (
          <label className="created-field">
            <span>Created on</span>
            <input type="date" className="input" value={filter.day} onChange={(e) => set({ day: e.target.value })} />
          </label>
        )}
        {filter.mode === 'range' && (
          <div className="created-range">
            <label className="created-field">
              <span>From</span>
              <input type="date" className="input" value={filter.from} max={filter.to || undefined} onChange={(e) => set({ from: e.target.value })} />
            </label>
            <label className="created-field">
              <span>To</span>
              <input type="date" className="input" value={filter.to} min={filter.from || undefined} onChange={(e) => set({ to: e.target.value })} />
            </label>
          </div>
        )}
        {filter.mode === 'month' && (
          <label className="created-field">
            <span>Created in</span>
            <input type="month" className="input" value={filter.month} onChange={(e) => set({ month: e.target.value })} />
          </label>
        )}
        <div className="filter-panel-actions">
          <button type="button" className="link-btn" onClick={() => set(filter.mode === 'month' ? { month: today().slice(0, 7) } : filter.mode === 'range' ? { from: today(), to: today() } : { day: today() })}>
            {filter.mode === 'month' ? 'This month' : 'Today'}
          </button>
          <button type="button" className="link-btn" onClick={() => onChange({ ...NO_CREATED_FILTER, mode: filter.mode })} disabled={!active}>
            Clear
          </button>
        </div>
        {active && withoutDate > 0 && (
          <p className="created-note muted small">
            {withoutDate} project{withoutDate === 1 ? ' has' : 's have'} no creation date and {withoutDate === 1 ? 'is' : 'are'} not shown.
          </p>
        )}
      </div>
    </Popover>
  );
}
