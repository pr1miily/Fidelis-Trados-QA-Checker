/** ISO-8601 timestamp, e.g. "2026-10-03T14:32:05.000Z". */
export type IsoDateString = string;

/**
 * Severity of a QA finding. Mirrors Trados Studio's Error / Warning / Note levels.
 * "error" findings are reported as critical issues in summaries.
 */
export type Severity = 'error' | 'warning' | 'info';

export const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info'];

/** Half-open character range [start, end) inside a source or target string. */
export interface TextRange {
  start: number;
  end: number;
}
