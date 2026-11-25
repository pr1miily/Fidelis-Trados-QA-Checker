import type { ProjectSummary, SegmentConfirmationLevel } from '../models';
const numberFormat = new Intl.NumberFormat('en-US');
const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

/** 1,284 below 10k, otherwise 12.9K / 1.2M. */
export function formatCompact(value: number): string {
  return Math.abs(value) < 10_000 ? numberFormat.format(value) : compactFormat.format(value);
}

export function formatPercent(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

/** "850 ms", "14.2 s", "2 min 05 s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} min ${String(rest).padStart(2, '0')} s`;
}

/** Countdown style "0:42" / "12:05". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

export function formatTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return `${dateFormat.format(new Date(iso))}, ${timeFormat.format(new Date(iso))}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Today 14:32", "Yesterday 16:20", "Monday 09:10", "28 Sep 14:00". */
export function formatRelativeDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = timeFormat.format(date);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  if (days > 1 && days < 7) return `${weekdayFormat.format(date)} ${time}`;
  return `${shortDateFormat.format(date)} ${time}`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatTimeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(iso);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const CONFIRMATION_LABELS: Record<SegmentConfirmationLevel, string> = {
  notTranslated: 'Not translated',
  draft: 'Draft',
  translated: 'Translated',
  translationRejected: 'Translation rejected',
  translationApproved: 'Translation approved',
  signOffRejected: 'Sign-off rejected',
  signedOff: 'Signed off',
};

/** "3 files · 523 words", or why the size is not known. */
export function formatProjectSize(project: Pick<ProjectSummary, 'totals' | 'error'>): string {
  if (project.error) return 'Trados could not read this project';
  if (!project.totals) return 'Not read yet';
  const { fileCount, wordCount } = project.totals;
  return `${formatNumber(fileCount)} file${fileCount === 1 ? '' : 's'} · ${formatNumber(wordCount)} word${wordCount === 1 ? '' : 's'}`;
}
