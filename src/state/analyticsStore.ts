import { create } from 'zustand';
import type { ReadinessStatus } from '../qa/readiness';
import { EMPTY_ANALYTICS_FILTER, type AnalyticsFilter, type Dimension, type EventClass, type FindingRef, type HotspotArea, type Period } from '../qa/analytics';

/*
 * The Analytics screen's choices (project, range, period, filters, tab, what is drilled into), kept while moving to QA
 * Results or Translation and back. Nothing here is a figure: the figures are computed again from the QA history.
 */

export type AnalyticsTab = 'overview' | 'readiness' | 'risk' | 'trends' | 'breakdown' | 'resolution' | 'hotspots' | 'findings';
export type AnalyticsRange = 'all' | '7' | '30' | '90' | 'custom';
/** The breakdowns: the analytics' own, and by project (each project's own history). */
export type BreakdownBy = Dimension | 'project';

/** The Readiness tab's choices: the section shown, the delivery or file selected, the files' search and filter. */
export type ReadinessSection = 'gates' | 'files' | 'findings' | 'approvals' | 'history';
export interface ReadinessView {
  section: ReadinessSection;
  /** 'delivery' or a file key. */
  target: string;
  query: string;
  status: ReadinessStatus | 'all' | 'attention';
  showPassed: boolean;
  /** Gates expanded, by id. */
  expanded: string[];
}
export const INITIAL_READINESS_VIEW: ReadinessView = { section: 'gates', target: 'delivery', query: '', status: 'all', showPassed: false, expanded: [] };

/** What the Findings tab lists: resolved from the current figures, so it always matches the filters. */
export type Drill =
  | { kind: 'all' }
  | { kind: 'events'; cls: EventClass; period?: string }
  | { kind: 'period'; key: string }
  | { kind: 'breakdown'; dimension: Dimension; id: string }
  | { kind: 'hotspot'; area: HotspotArea; id: string }
  | { kind: 'unresolved' }
  | { kind: 'persisting' }
  | { kind: 'resolved' }
  | { kind: 'affected' }
  /** The findings a risk rests on. */
  | { kind: 'refs'; title: string; refs: FindingRef[] };

interface AnalyticsState {
  /** The project analysed; null: the project open. */
  projectId: string | null;
  range: AnalyticsRange;
  /** Custom range, local dates (YYYY-MM-DD). */
  from: string;
  to: string;
  period: Period;
  filter: Omit<AnalyticsFilter, 'from' | 'to'>;
  tab: AnalyticsTab;
  dimension: BreakdownBy;
  area: HotspotArea;
  drill: Drill | null;
  readiness: ReadinessView;
  update(patch: Partial<Omit<AnalyticsState, 'update' | 'reset'>>): void;
  reset(): void;
}

const initial = {
  projectId: null,
  range: 'all' as AnalyticsRange,
  from: '',
  to: '',
  period: 'run' as Period,
  filter: EMPTY_ANALYTICS_FILTER,
  tab: 'overview' as AnalyticsTab,
  dimension: 'file' as BreakdownBy,
  area: 'file' as HotspotArea,
  drill: null,
  readiness: INITIAL_READINESS_VIEW,
};

export const useAnalyticsStore = create<AnalyticsState>()((set) => ({
  ...initial,
  update: (patch) => set(patch),
  reset: () => set(initial),
}));

/** The filter of the analytics for the choices: the range as local dates. */
export function analyticsFilter(state: Pick<AnalyticsState, 'range' | 'from' | 'to' | 'filter'>, today = new Date()): AnalyticsFilter {
  if (state.range === 'custom') return { ...state.filter, from: state.from || undefined, to: state.to || undefined };
  if (state.range === 'all') return { ...state.filter };
  const from = new Date(today);
  from.setDate(from.getDate() - Number(state.range) + 1);
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { ...state.filter, from: day(from), to: day(today) };
}
