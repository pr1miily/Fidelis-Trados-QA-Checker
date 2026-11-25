import { useState } from 'react';

/*
 * The filters of the findings table (Translation and QA Results): the ones shown in the bar, chosen by the user in the
 * Filters menu and remembered on this computer. A filter not in the bar keeps its value and still applies; the menu
 * sets it.
 */

export type FilterId = 'qaStatus' | 'sameSource' | 'status' | 'severity' | 'category' | 'file' | 'origin' | 'segment';
export type FilterScreen = 'translation' | 'results';

export const FILTER_LABELS: Record<FilterId, string> = {
  qaStatus: 'Segment QA status',
  sameSource: 'Same source',
  status: 'Finding status',
  severity: 'Severity',
  category: 'Category',
  file: 'File',
  origin: 'Origin',
  segment: 'Segment numbers',
};

const ALL_FILTERS = Object.keys(FILTER_LABELS) as FilterId[];

/** In the bar at first, the same on both screens; the other filters are in the Filters menu. */
export const DEFAULT_VISIBLE: Record<FilterScreen, FilterId[]> = {
  translation: ['qaStatus', 'status', 'severity', 'category'],
  results: ['qaStatus', 'status', 'severity', 'category'],
};

/** The remembered choice: known filters only, in their order; nothing stored or a damaged value gives the default. */
export function parseVisible(raw: string | null, screen: FilterScreen): FilterId[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(value)) return ALL_FILTERS.filter((id) => value.includes(id));
  } catch {
    // The default.
  }
  return DEFAULT_VISIBLE[screen];
}

const storageKey = (screen: FilterScreen) => `martell.filterBar.${screen}`;

export function useVisibleFilters(screen: FilterScreen) {
  const [visible, setVisible] = useState<FilterId[]>(() => {
    try {
      return parseVisible(localStorage.getItem(storageKey(screen)), screen);
    } catch {
      return DEFAULT_VISIBLE[screen];
    }
  });
  const save = (next: FilterId[]) => {
    setVisible(next);
    try {
      localStorage.setItem(storageKey(screen), JSON.stringify(next));
    } catch {
      // Not remembered.
    }
  };
  return {
    visible: new Set(visible),
    show: (id: FilterId, on: boolean) => save(on ? ALL_FILTERS.filter((f) => f === id || visible.includes(f)) : visible.filter((f) => f !== id)),
    reset: () => save(DEFAULT_VISIBLE[screen]),
  };
}
