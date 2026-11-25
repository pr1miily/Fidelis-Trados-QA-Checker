/**
 * The Created filter of the project lists (Select Trados project, Projects): a day, a range of days or a month, on
 * the calendar of this computer, so a project created at 00:30 local time is on that day whatever its UTC date.
 * Each mode keeps its own value, so switching modes and back keeps what was chosen.
 */
export interface CreatedFilter {
  mode: 'day' | 'range' | 'month';
  /** YYYY-MM-DD */
  day: string;
  /** YYYY-MM-DD, inclusive; either may be empty (open-ended). */
  from: string;
  to: string;
  /** YYYY-MM */
  month: string;
}

export const NO_CREATED_FILTER: CreatedFilter = { mode: 'day', day: '', from: '', to: '', month: '' };

const pad = (n: number) => String(n).padStart(2, '0');

/** The local calendar day (YYYY-MM-DD) of an ISO time, or undefined when it is missing or not a real date. */
export function localDay(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  // Trados writes 0001-01-01 or 9999-12-31 for "no date".
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 1900 || date.getFullYear() > 9000) return undefined;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isCreatedFilterActive(filter: CreatedFilter): boolean {
  return filter.mode === 'day' ? Boolean(filter.day) : filter.mode === 'range' ? Boolean(filter.from || filter.to) : Boolean(filter.month);
}

/** The range's ends in order: dates picked the wrong way round are the same range. */
const ends = (filter: CreatedFilter) => (filter.from && filter.to && filter.from > filter.to ? [filter.to, filter.from] : [filter.from, filter.to]);

/** Whether a project created at `iso` is shown. Without a valid creation date it is shown only when no filter is set. */
export function createdMatches(filter: CreatedFilter, iso: string | undefined): boolean {
  if (!isCreatedFilterActive(filter)) return true;
  const day = localDay(iso);
  if (!day) return false;
  if (filter.mode === 'day') return day === filter.day;
  if (filter.mode === 'month') return day.startsWith(`${filter.month}-`);
  const [from, to] = ends(filter);
  return (!from || day >= from) && (!to || day <= to);
}

/** A YYYY-MM-DD or YYYY-MM value as a local date (new Date('2026-10-30') is midnight UTC: the day before in the Americas). */
function local(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
}

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

/** "30 Oct 2026", "1 Oct 2026 – 15 Oct 2026", "From 1 Oct 2026", "October 2026"; "All" without a filter. */
export function describeCreatedFilter(filter: CreatedFilter): string {
  if (!isCreatedFilterActive(filter)) return 'All';
  if (filter.mode === 'day') return dayFormat.format(local(filter.day));
  if (filter.mode === 'month') return monthFormat.format(local(filter.month));
  const [from, to] = ends(filter);
  if (from && to) return from === to ? dayFormat.format(local(from)) : `${dayFormat.format(local(from))} – ${dayFormat.format(local(to))}`;
  return from ? `From ${dayFormat.format(local(from))}` : `Until ${dayFormat.format(local(to))}`;
}

/** The filter in a sentence: "on 30 Oct 2026", "between 1 Oct 2026 and 15 Oct 2026", "on or after …", "in October 2026". */
function createdPhrase(filter: CreatedFilter): string {
  if (filter.mode === 'day') return `on ${dayFormat.format(local(filter.day))}`;
  if (filter.mode === 'month') return `in ${monthFormat.format(local(filter.month))}`;
  const [from, to] = ends(filter);
  if (from && to) return from === to ? `on ${dayFormat.format(local(from))}` : `between ${dayFormat.format(local(from))} and ${dayFormat.format(local(to))}`;
  return from ? `on or after ${dayFormat.format(local(from))}` : `on or before ${dayFormat.format(local(to))}`;
}

/** Why a project list shows nothing: the search, the Created filter, or both. */
export function noMatch(query: string, filter: CreatedFilter): string {
  const q = query.trim();
  const date = isCreatedFilterActive(filter) ? `created ${createdPhrase(filter)}` : '';
  if (q) return `No projects match “${q}”${date ? ` and were ${date}` : ''}.`;
  return date ? `No projects were ${date}.` : 'No projects.';
}

/** The creation day of a project for its card: "Created 30 Oct 2026"; '' when unknown. */
export function createdLabel(iso: string | undefined): string {
  const day = localDay(iso);
  return day ? `Created ${dayFormat.format(local(day))}` : '';
}

/** Today on this computer, YYYY-MM-DD. */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
