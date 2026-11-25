import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from '../lib/cx';
import { Checkbox, SearchInput } from './FormControls';
import { Popover } from './Popover';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
  /** Secondary text shown under the label (e.g. a full file name). */
  hint?: string;
}

/** Multi-select filter with search and per-option counts. */
export function FilterDropdown<T extends string>({
  label,
  options,
  selected,
  onChange,
  searchable,
  width = 300,
  renderLabel,
}: {
  label: string;
  options: FilterOption<T>[];
  selected: T[];
  onChange: (next: T[]) => void;
  searchable?: boolean;
  width?: number;
  renderLabel?: (option: FilterOption<T>) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const selectedSet = new Set(selected);
  const summary =
    selected.length === 0
      ? 'All'
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? '1 selected')
        : `${selected.length} selected`;

  return (
    // In a layer of its own: inside the Filters menu, a dialog or a wrapping bar, no container clips its list.
    <Popover
      width={width}
      fixed
      onOpenChange={(open) => !open && setQuery('')}
      trigger={({ open, toggle }) => (
        <button type="button" className={cx('filter-trigger', selected.length > 0 && 'is-active', open && 'is-open')} onClick={toggle} aria-haspopup="dialog" aria-expanded={open}>
          <span className="filter-trigger-label">{label}</span>
          <span className="filter-trigger-value">{summary}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
    >
      <div className="filter-panel">
        {searchable && (
          <div className="filter-panel-search">
            <SearchInput value={query} onChange={setQuery} placeholder={`Filter ${label.toLowerCase()}…`} />
          </div>
        )}
        <div className="filter-panel-actions">
          <button type="button" className="link-btn" onClick={() => onChange(visible.map((o) => o.value))}>
            Select {query ? 'shown' : 'all'}
          </button>
          <button type="button" className="link-btn" onClick={() => onChange([])} disabled={selected.length === 0}>
            Clear
          </button>
        </div>
        <div className="filter-panel-list">
          {visible.length === 0 && <div className="filter-panel-empty">No matches</div>}
          {visible.map((option) => (
            <label key={option.value} className={cx('filter-option', option.count === 0 && 'is-zero')} title={option.hint ?? option.label}>
              <Checkbox
                checked={selectedSet.has(option.value)}
                onChange={(checked) => onChange(checked ? [...selected, option.value] : selected.filter((v) => v !== option.value))}
                ariaLabel={option.label}
              />
              {option.icon}
              <span className="filter-option-text">
                <span className="filter-option-label">{renderLabel ? renderLabel(option) : option.label}</span>
              </span>
              {option.count !== undefined && <span className="filter-option-count num">{option.count.toLocaleString('en-US')}</span>}
            </label>
          ))}
        </div>
      </div>
    </Popover>
  );
}
