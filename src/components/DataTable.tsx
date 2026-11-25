import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cx } from '../lib/cx';
import { useElementWidth } from '../hooks/useElementSize';

export interface Column<T> {
  id: string;
  header: ReactNode;
  /** CSS grid track, e.g. "minmax(160px, 1fr)" or "96px". */
  width: string;
  /** Hide the column when the table is narrower than this (px). */
  hideBelow?: number;
  align?: 'start' | 'end' | 'center';
  sortKey?: string;
  className?: string;
  headerTitle?: string;
  cell: (row: T, index: number) => ReactNode;
}

export interface TableSort {
  key: string;
  direction: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** Starting estimate; rows grow to fit their content. */
  rowHeight: number;
  ariaLabel: string;
  selectedKey?: string | null;
  onSelect?: (row: T, index: number) => void;
  onActivate?: (row: T, index: number) => void;
  sort?: TableSort | null;
  onSort?: (key: string) => void;
  rowClassName?: (row: T) => string | undefined;
  /** Return true when the key was handled. */
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>, row: T | undefined, index: number) => boolean | void;
  empty?: ReactNode;
  gridRef?: Ref<HTMLDivElement>;
  className?: string;
}

const HEAD_HEIGHT = 34;

/** Narrowest width of a column track: the px of "96px" or of the first argument of "minmax(120px, 1fr)". */
function minTrackWidth(track: string): number {
  const match = /^(?:minmax\(\s*)?(\d+(?:\.\d+)?)px/.exec(track.trim());
  return match ? Number(match[1]) : 100;
}

/**
 * Virtualized, keyboard-navigable table built on CSS grid rows. Rows take the height of their
 * content (nothing is cut off); below the columns' minimum widths the table scrolls sideways,
 * header and rows together.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowHeight,
  ariaLabel,
  selectedKey,
  onSelect,
  onActivate,
  sort,
  onSort,
  rowClassName,
  onKeyDown,
  empty,
  gridRef,
  className,
}: DataTableProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [wrapperRef, width] = useElementWidth<HTMLDivElement>();
  const visibleColumns = columns.filter((c) => !c.hideBelow || width === 0 || width >= c.hideBelow);
  const template = visibleColumns.map((c) => c.width).join(' ');
  const minWidth = visibleColumns.reduce((sum, c) => sum + minTrackWidth(c.width), 0);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    // Measured heights belong to rows, not positions: keyed by index, a sort or filter would place
    // rows with another row's height (gaps and overlapping rows), because a moved row is not re-measured.
    getItemKey: (index) => rowKey(rows[index]),
    // The sticky header sits above the rows inside the same scroll container.
    scrollMargin: HEAD_HEIGHT,
    overscan: 10,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const selectedIndex = selectedKey ? rows.findIndex((r) => rowKey(r) === selectedKey) : -1;

  // Scrolls only when another row is selected (or the selected one first appears): rows changing
  // around it (a re-check after a save, new findings) keep the user's scroll position.
  const scrolledKey = useRef<string | null>(null);
  useEffect(() => {
    if (selectedIndex < 0 || scrolledKey.current === selectedKey) return;
    scrolledKey.current = selectedKey ?? null;
    virtualizer.scrollToIndex(selectedIndex, { align: 'auto' });
  }, [selectedKey, selectedIndex, virtualizer]);

  const moveTo = (index: number) => {
    if (rows.length === 0) return;
    const next = Math.max(0, Math.min(rows.length - 1, index));
    onSelect?.(rows[next], next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
    if (onKeyDown?.(event, current, selectedIndex)) return;
    const pageSize = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 400) / rowHeight) - 1);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(selectedIndex < 0 ? 0 : selectedIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(selectedIndex < 0 ? 0 : selectedIndex - 1);
        break;
      case 'PageDown':
        event.preventDefault();
        moveTo(selectedIndex + pageSize);
        break;
      case 'PageUp':
        event.preventDefault();
        moveTo(selectedIndex - pageSize);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(rows.length - 1);
        break;
      case 'Enter':
        if (current) {
          event.preventDefault();
          onActivate?.(current, selectedIndex);
        }
        break;
      default:
        break;
    }
  };

  return (
    <div ref={wrapperRef} className={cx('dt', className)} style={{ '--dt-min-width': `${minWidth}px` } as CSSProperties}>
      <div
        ref={gridRef}
        className="dt-grid"
        role="grid"
        aria-label={ariaLabel}
        aria-rowcount={rows.length + 1}
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        <div ref={scrollRef} className="dt-scroll">
        <div className="dt-head" role="row" style={{ gridTemplateColumns: template, height: HEAD_HEIGHT }}>
          {visibleColumns.map((column) => {
            const sorted = sort && column.sortKey === sort.key ? sort.direction : null;
            return (
              <div
                key={column.id}
                role="columnheader"
                aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                className={cx('dt-th', column.align && `align-${column.align}`, column.className)}
                title={column.headerTitle}
              >
                {column.sortKey && onSort ? (
                  <button type="button" className={cx('dt-sort', sorted && 'is-sorted')} onClick={() => onSort(column.sortKey!)} tabIndex={-1}>
                    <span>{column.header}</span>
                    {sorted === 'asc' ? <ArrowUp size={12} /> : sorted === 'desc' ? <ArrowDown size={12} /> : <ChevronsUpDown size={12} className="dt-sort-idle" />}
                  </button>
                ) : (
                  column.header
                )}
              </div>
            );
          })}
        </div>
          {rows.length === 0 ? (
            <div className="dt-empty">{empty}</div>
          ) : (
            <div className="dt-body" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                const key = rowKey(row);
                const selected = key === selectedKey;
                return (
                  <div
                    key={key}
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    role="row"
                    aria-selected={selected}
                    aria-rowindex={item.index + 2}
                    className={cx('dt-row', selected && 'is-selected', item.index % 2 === 1 && 'is-odd', rowClassName?.(row))}
                    style={{ minHeight: rowHeight, transform: `translateY(${item.start - HEAD_HEIGHT}px)`, gridTemplateColumns: template }}
                    onClick={() => onSelect?.(row, item.index)}
                    // A double-click opens the row; without this it also selects the word under the pointer.
                    onMouseDown={(event) => onActivate && event.detail > 1 && event.preventDefault()}
                    onDoubleClick={() => onActivate?.(row, item.index)}
                  >
                    {visibleColumns.map((column) => (
                      <div key={column.id} role="gridcell" className={cx('dt-td', column.align && `align-${column.align}`, column.className)}>
                        {column.cell(row, item.index)}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
