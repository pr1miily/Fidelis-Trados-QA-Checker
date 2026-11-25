import type { QaCategoryId, QaRun } from '../models';
import { STATE_LABEL, breakdown, findingState, type Analytics, type Direction } from './analytics';
import type { ProjectHistory } from './history';
import { escapeHtml } from './reportFormatters';

/*
 * The analytics export: the same figures as the Analytics screen for the same project, range and filters, computed
 * from the same records, as tables (Excel sheets, CSV sections, HTML / PDF sections), with every finding referenced.
 */

export interface AnalyticsLabels {
  file(key: string): string;
  category(id: QaCategoryId): string;
  check(id: string): string;
  language(code: string): string;
}

export interface Table {
  name: string;
  header: string[];
  rows: string[][];
}

/** What the analytics measure, and what they do not: said wherever the figures are shown or exported. */
export const QA_LIMITS =
  'These figures count what the QA checks of the profile found. They measure QA results, not linguistic quality: a segment without findings can still be wrong, and a finding can be acceptable in context. They compare like with like only (the same checks, language pairs and files, enough segments).';

export const DIRECTION_LABEL: Record<Direction, string> = { improving: 'Improving', declining: 'Declining', stable: 'Stable', notComparable: 'Not comparable' };
const n = (value: number | undefined, digits = 0) => (value === undefined || !Number.isFinite(value) ? '' : value.toFixed(digits));
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '');
const runLabel = (run: QaRun) => `Run #${run.number} (${run.completedAt.slice(0, 10)})`;

export function rangeLabel(a: Analytics): string {
  const { from, to } = a.filter;
  return from || to ? `${from ?? 'start'} to ${to ?? 'today'}` : 'All runs kept';
}

export function filterLabel(a: Analytics, labels: AnalyticsLabels): string {
  const f = a.filter;
  const parts = [
    f.runIds.length ? `Runs: ${a.runs.map((r) => `#${r.number}`).join(', ')}` : '',
    f.languagePairs.length ? `Language pairs: ${f.languagePairs.join(', ')}` : '',
    f.targetLanguages.length ? `Languages: ${f.targetLanguages.map(labels.language).join(', ')}` : '',
    f.fileKeys.length ? `Files: ${f.fileKeys.map(labels.file).join(', ')}` : '',
    f.categories.length ? `Categories: ${f.categories.map(labels.category).join(', ')}` : '',
    f.checkIds.length ? `Checks: ${f.checkIds.map(labels.check).join(', ')}` : '',
    f.severities.length ? `Severities: ${f.severities.join(', ')}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'None';
}

export function analyticsTables(history: ProjectHistory, a: Analytics, labels: AnalyticsLabels, projectName: string): Table[] {
  const o = a.overview;
  const e = a.events;
  const r = a.resolution;
  const overview: Table = {
    name: 'Overview',
    header: ['Metric', 'Value', 'How it is counted'],
    rows: [
      ['What this measures', 'QA results', QA_LIMITS],
      ['Project', projectName, ''],
      ['Date range', rangeLabel(a), 'Local dates of the runs, inclusive'],
      ['Filters', filterLabel(a, labels), ''],
      ['QA runs', String(a.runs.length), 'Completed runs kept in the QA history'],
      ['Files scanned', String(o.files), 'Distinct files; a file scanned several times counts once (its latest scan)'],
      ['File scans', String(o.fileScans), 'Every scan of a file, rescans included'],
      ['Failed file scans', String(o.failedScans), 'Files a run could not read: not checked, nothing in them resolved'],
      ['Files not scanned', String(a.coverage.notScanned.length), 'Project files no run of the range read or tried to'],
      ['Segments in QA scope', String(o.segments), 'Of the latest scan of each file'],
      ['Segments out of scope', String(o.outOfScope), 'Left out by the QA profile (status, locked, matches)'],
      ['Findings', String(o.counts.findings), 'Open and reviewed findings of the latest scans; ignored ones are not included'],
      ['Errors / warnings / info', `${o.counts.severity.error} / ${o.counts.severity.warning} / ${o.counts.severity.info}`, ''],
      ['Findings per 1,000 segments', n(o.density, 2), 'Findings ÷ segments in QA scope × 1,000'],
      ['Segments without findings (QA indicator)', o.segments ? `${o.segments - o.affectedSegments} of ${o.segments} (${pct(o.segments - o.affectedSegments, o.segments)})` : '', 'Segments in QA scope with no finding (not ignored) ÷ segments in QA scope. A QA result, not a measure of linguistic quality'],
      ['Ignored', String(o.counts.state.ignored), 'Ignored by a reviewer'],
      ['Ignored by rule', String(o.counts.state.ignoredByRule), 'Ignored by an Ignore Rule'],
      ['False positives', String(o.counts.state.falsePositive), 'Marked as not an error'],
      ['AI findings (to verify)', String(o.counts.ai), 'Findings of the AI review, not ignored'],
      ['Findings with a suggested correction', String(o.counts.withSuggestion), 'Suggestions are never applied automatically'],
      ['New', String(e.new), 'Per rescan: not found by the previous scan of the file'],
      ['Recurring', String(e.recurring), 'Per rescan: found again after a scan that no longer found it'],
      ['Resolved', String(e.resolved), 'Per rescan: not found by the next scan of the file (it was not ignored)'],
      ['Gone while ignored', String(e.goneWhileIgnored), 'No longer found, but ignored when last found: not counted as resolved'],
      ['Persisting', String(e.persisting + e.changed), 'Per rescan: found again by the next scan (including changed ones)'],
      ['Not compared', String(e.notCompared), 'A check that ran in one scan only, a segment out of scope in one, or a file not read in both'],
      ['Persisting at the end', String(a.persisting.length), 'Findings of the latest scan of each file that the previous scan of the file found too'],
      ['Unresolved across deliveries', String(r.unresolved.length), 'Still found, by two scans in a row or more'],
      ['Overall trend', a.overall ? `${DIRECTION_LABEL[a.overall.direction]}${a.overall.reasons.length ? `: ${a.overall.reasons.join('; ')}` : ''}` : 'One period only', 'First period against the last, findings per 1,000 segments'],
    ],
  };
  const trends: Table = {
    name: 'Trends',
    header: ['Period', 'Runs', 'Files', 'Segments in scope', 'Findings', 'Errors', 'Warnings', 'Info', 'Per 1,000 segments', 'Against the period before', 'Change', 'Why not comparable', 'New', 'Recurring', 'Resolved'],
    rows: a.trend.map((b) => [
      b.label,
      b.snapshot.runs.map((x) => `#${x.number}`).join(' '),
      String(b.snapshot.files),
      String(b.snapshot.segments),
      String(b.snapshot.counts.findings),
      String(b.snapshot.counts.severity.error),
      String(b.snapshot.counts.severity.warning),
      String(b.snapshot.counts.severity.info),
      n(b.snapshot.density, 2),
      b.vsPrevious ? DIRECTION_LABEL[b.vsPrevious.direction] : '',
      b.vsPrevious?.change !== undefined && Number.isFinite(b.vsPrevious.change) ? `${(b.vsPrevious.change * 100).toFixed(1)}%` : '',
      b.vsPrevious?.reasons.join('; ') ?? '',
      String(b.events.new),
      String(b.events.recurring),
      String(b.events.resolved),
    ]),
  };
  const sev = (row: { severity: Record<'error' | 'warning' | 'info', number> }) => [String(row.severity.error), String(row.severity.warning), String(row.severity.info)];
  const categories: Table = {
    name: 'Categories',
    header: ['Category', 'Findings', 'Errors', 'Warnings', 'Info', 'Share of findings', 'Ignored', 'False positives'],
    rows: breakdown(history, a, 'category').map((x) => [labels.category(x.id as QaCategoryId), String(x.findings), ...sev(x), pct(x.findings, o.counts.findings), String(x.ignored), String(x.falsePositives)]),
  };
  const rules: Table = {
    name: 'Rules',
    header: ['Check', 'Findings', 'Errors', 'Warnings', 'Info', 'Share of findings', 'Ignored', 'False positives', 'Recurrences', 'Still open'],
    rows: breakdown(history, a, 'check').map((x) => {
      const rec = r.rules.find((y) => y.checkId === x.id);
      return [labels.check(x.id), String(x.findings), ...sev(x), pct(x.findings, o.counts.findings), String(x.ignored), String(x.falsePositives), String(rec?.recurrences ?? 0), String(rec?.open ?? 0)];
    }),
  };
  const files: Table = {
    name: 'Files',
    header: ['File', 'Language', 'Segments in scope', 'Findings', 'Errors', 'Warnings', 'Info', 'Per 1,000 segments', 'Unusually high density', 'Ignored', 'False positives'],
    rows: breakdown(history, a, 'file').map((x) => [labels.file(x.id), x.items[0]?.issue.targetLanguage ?? '', n(x.segments), String(x.findings), ...sev(x), n(x.density, 2), x.unusual ? 'Yes' : '', String(x.ignored), String(x.falsePositives)]),
  };
  const unresolved: Table = {
    name: 'Unresolved',
    header: ['File', 'Segment', 'Severity', 'Check', 'Finding', 'First found', 'Scans in a row', 'Age (days)', 'Last found', 'Finding ID'],
    rows: r.unresolved.map((u) => [labels.file(u.ref.key), String(u.ref.issue.segmentNumber), u.ref.issue.severity, labels.check(u.ref.issue.checkId), u.ref.issue.message, runLabel(u.firstFound), String(u.scans), n(u.ageDays, 1), runLabel(u.ref.run), u.ref.issue.id]),
  };
  const resolution: Table = {
    name: 'Resolution',
    header: ['Metric', 'Value', 'Denominator'],
    rows: [
      ['Findings resolved', String(r.episodes.length), 'Resolved in the range (not ignored when last found)'],
      ['Average time to resolve (days)', n(r.averageDays, 1), 'From the scan that first found it to the scan that no longer found it'],
      ['Median time to resolve (days)', n(r.medianDays, 1), ''],
      ['Resolution rate', pct(r.rate.resolved, r.rate.base), `${r.rate.resolved} resolved of ${r.rate.base} findings of a previous scan compared with the next scan`],
      ['Recurrence after resolution', pct(r.recurrence.reappeared, r.recurrence.base), `${r.recurrence.reappeared} found again of ${r.recurrence.base} resolved and checked again later`],
      ['Gone while ignored', String(r.goneWhileIgnored), 'Not counted as resolved'],
      ['Fixed in Fidelis after the run', String(r.fixedInFidelis), 'Edits and Fix with AI, re-checked'],
      ...r.rules.map((x) => [`Recurring rule: ${labels.check(x.checkId)}`, String(x.recurrences), `${x.groups} findings recurring, ${x.open} still open`]),
    ],
  };
  const findings: Table = {
    name: 'Findings',
    header: ['Run', 'File', 'Language', 'Segment', 'Severity', 'Category', 'Check', 'Status', 'Origin', 'Finding', 'Source', 'Translation', 'Suggested correction (not applied)', 'Finding ID'],
    rows: o.items.map(({ issue, run, key }) => [
      runLabel(run),
      labels.file(key),
      issue.targetLanguage,
      String(issue.segmentNumber),
      issue.severity,
      labels.category(issue.categoryId),
      labels.check(issue.checkId),
      STATE_LABEL[findingState(issue)],
      issue.origin === 'ai' ? 'AI (to verify)' : 'Rule',
      issue.message,
      issue.source,
      issue.target,
      issue.suggestion ?? '',
      issue.id,
    ]),
  };
  return [overview, trends, categories, rules, files, unresolved, resolution, findings];
}

export function analyticsHtml(tables: Table[], a: Analytics, projectName: string, style: string, appName: string): string {
  const table = (t: Table) =>
    `<table><thead><tr>${t.header.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Quality analytics · ${escapeHtml(projectName)}</title>
<style>
${style}
  td { font-size: 12px; overflow-wrap: anywhere; }
</style></head>
<body>
<header>
  <h1>Translation quality analytics · ${escapeHtml(projectName)}</h1>
  <div class="meta"><span>${escapeHtml(rangeLabel(a))}</span><span>${a.runs.length} QA runs</span><span>${a.overview.counts.findings} findings, ${a.overview.segments} segments in QA scope</span></div>
  <div class="note">Generated by ${escapeHtml(appName)} from the QA history kept on this computer. Figures are computed from the stored runs and findings; ignored findings and false positives are counted apart and never as resolved. ${escapeHtml(QA_LIMITS)}</div>
</header>
${tables.map((t) => `<section><h2>${escapeHtml(t.name)}</h2>${t.rows.length ? table(t) : '<p>None.</p>'}</section>`).join('\n')}
</body></html>`;
}
