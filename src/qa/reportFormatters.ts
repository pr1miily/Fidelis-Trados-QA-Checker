import type { QaIssue, QaRun, ReportFormat, ReportOptions } from '../models';
import { APP_NAME } from '../config/app';
import { formatDateTime, formatDuration, formatNumber } from '../lib/format';
import { categoryLabel } from './checkCatalog';
import { checkLabel } from './configuration';
import { zipStore } from '../data/zipWriter';

/** Pure report builders (no DOM), usable by the mock and by a future Node backend. */

export const DEFAULT_REPORT_OPTIONS: ReportOptions = {
  includeSummary: true,
  includeFileBreakdown: true,
  includeIssueList: true,
  includeSourceTarget: true,
  includeSuggestions: true,
  includeNotes: true,
  statuses: 'excludeIgnored',
};

export function issuesForReport(issues: QaIssue[], options: ReportOptions): QaIssue[] {
  switch (options.statuses) {
    case 'open':
      return issues.filter((i) => i.status === 'open');
    case 'excludeIgnored':
      return issues.filter((i) => i.status !== 'ignored');
    default:
      return issues;
  }
}

const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' } as const;
const STATUS_LABEL = { open: 'Open', reviewed: 'Reviewed', ignored: 'Ignored' } as const;

/** Neutralizes spreadsheet formula injection and escapes quotes. */
function csvCell(value: string | number | undefined): string {
  let text = value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

type Cell = string | number | undefined;

function issueTable(run: QaRun, issues: QaIssue[], options: ReportOptions): { header: string[]; rows: Cell[][] } {
  const customRules = getCustomRules(run);
  const header = ['File', 'Segment', 'Target language', 'Category', 'Check', 'Severity', 'Origin', 'Status', 'Issue', 'Detail'];
  if (options.includeSourceTarget) header.push('Source', 'Translation');
  if (options.includeSuggestions) header.push('Suggested correction');
  if (options.includeNotes) header.push('Reviewer note');
  const rows = issuesForReport(issues, options).map((issue) => {
    const row: (string | number | undefined)[] = [
      issue.fileName,
      issue.segmentNumber,
      issue.targetLanguage,
      categoryLabel(issue.categoryId),
      checkLabel(issue.checkId, customRules),
      SEVERITY_LABEL[issue.severity],
      issue.origin === 'ai' ? `AI${issue.aiModel ? ` (${issue.aiModel})` : ''}` : 'Rule',
      STATUS_LABEL[issue.status],
      issue.message,
      issue.detail,
    ];
    if (options.includeSourceTarget) row.push(issue.source, issue.target);
    if (options.includeSuggestions) row.push(issue.suggestion);
    if (options.includeNotes) row.push(issue.note);
    return row;
  });
  return { header, rows };
}

export function issuesToCsv(run: QaRun, issues: QaIssue[], options: ReportOptions): string {
  const { header, rows } = issueTable(run, issues, options);
  // BOM so Excel opens the UTF-8 file with the right encoding.
  return `\uFEFF${[header.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n')}\r\n`;
}

function xmlText(value: string): string {
  // XML 1.0 cannot hold most control characters.
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Excel refuses to open a workbook with a longer cell text. */
const EXCEL_CELL_MAX = 32_767;

/** One worksheet: bold header row (style 1), numbers as numbers, text as inline strings. */
function sheetXml(header: string[], rows: Cell[][], widths: number[]): string {
  const cell = (value: Cell, ref: string, style = 0) =>
    value === undefined || value === ''
      ? ''
      : typeof value === 'number'
        ? `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xmlText(value.length > EXCEL_CELL_MAX ? `${value.slice(0, EXCEL_CELL_MAX - 1)}…` : value)}</t></is></c>`;
  const lines = [header, ...rows].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, `${columnName(c)}${r + 1}`, r === 0 ? 1 : 0)).join('')}</row>`);
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const lastCell = `${columnName(header.length - 1)}${rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${lines.join('')}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`;
}

/** Excel workbook: Summary, Files and Issues sheets (the same content as the CSV and HTML reports). */
export function runToXlsx(run: QaRun, issues: QaIssue[], options: ReportOptions): Uint8Array {
  const s = run.summary;
  const sheets: { name: string; xml: string }[] = [];
  if (options.includeSummary) {
    const rows: Cell[][] = [
      ['Project', run.projectName],
      ['QA run', run.number],
      ['Completed', formatDateTime(run.completedAt)],
      ['Languages', `${run.sourceLanguage} → ${run.targetLanguages.join(', ')}`],
      ['Profile', run.profileName],
      ['Files checked', s.filesChecked],
      ['Segments checked', s.segmentsChecked],
      ['Total issues', s.totalIssues],
      ['Errors', s.errors],
      ['Warnings', s.warnings],
      ['Info', s.infos],
      ['Checks passed', `${s.checksPassed} / ${s.checksRun}`],
      ['Duration', formatDuration(s.durationMs)],
      ...Object.entries(s.byCategory)
        .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
        .map(([id, count]): Cell[] => [`Issues: ${categoryLabel(id as QaIssue['categoryId'])}`, count ?? 0]),
    ];
    sheets.push({ name: 'Summary', xml: sheetXml(['Item', 'Value'], rows, [28, 60]) });
  }
  if (options.includeFileBreakdown) {
    const rows = run.files.map((f): Cell[] => [f.fileName, f.targetLanguage, f.words, f.segments, f.errors, f.warnings, f.infos, f.status === 'failed' ? 'Errors' : f.status === 'warnings' ? 'Warnings' : 'Passed']);
    sheets.push({ name: 'Files', xml: sheetXml(['File', 'Language', 'Words', 'Segments', 'Errors', 'Warnings', 'Info', 'Status'], rows, [60, 12, 10, 10, 9, 10, 8, 11]) });
  }
  if (options.includeIssueList || sheets.length === 0) {
    const { header, rows } = issueTable(run, issues, options);
    sheets.push({ name: 'Issues', xml: sheetXml(header, rows, header.map((h) => (['Source', 'Translation', 'Detail', 'Suggested correction', 'File'].includes(h) ? 50 : h === 'Issue' ? 32 : 14))) });
  }
  return packageXlsx(sheets);
}

/** A workbook of sheets with a bold header row and frozen panes (terminology exports use it too). */
export function tablesToXlsx(tables: { name: string; header: string[]; rows: string[][] }[]): Uint8Array {
  // Excel's sheet names: 31 characters at most, without \ / ? * [ ] :
  return packageXlsx(tables.map((t) => ({ name: t.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet', xml: sheetXml(t.header, t.rows, t.header.map((h) => Math.min(60, Math.max(12, h.length + 4)))) })));
}

function packageXlsx(sheets: { name: string; xml: string }[]): Uint8Array {
  const ns = 'http://schemas.openxmlformats.org';
  return zipStore([
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, i) => `<sheet name="${sheet.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    },
    ...sheets.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheet.xml })),
  ]);
}

export function escapeHtml(value: string | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getCustomRules(run: QaRun) {
  // Mock runs keep their configuration in a recipe; live runs store it directly.
  const recipe = run.engineMeta?.recipe as { configuration?: { customRules?: [] } } | undefined;
  const live = run.engineMeta?.configuration as { customRules?: [] } | undefined;
  return recipe?.configuration?.customRules ?? live?.customRules ?? [];
}

/** The page style of the HTML (and PDF) reports. */
export const REPORT_STYLE = `  :root { color-scheme: light; --ink:#16181d; --muted:#5d6470; --line:#e2e4e8; --bg:#ffffff; --soft:#f5f6f8; --err:#c62f35; --warn:#9a6700; --info:#2f5fa8; --ok:#1d7a3e; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; font: 13px/1.5 "Segoe UI", system-ui, sans-serif; color: var(--ink); background: var(--bg); }
  header { border-bottom: 1px solid var(--line); padding-bottom: 16px; margin-bottom: 24px; }
  h1 { margin: 0 0 4px; font-size: 22px; } h2 { font-size: 15px; margin: 28px 0 10px; }
  .meta { color: var(--muted); display: flex; flex-wrap: wrap; gap: 4px 18px; }
  .note { margin-top: 10px; color: var(--muted); font-size: 12px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .tile { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--soft); }
  .tile .label { color: var(--muted); font-size: 12px; } .tile .value { font-size: 20px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 12px; color: var(--muted); font-weight: 600; background: var(--soft); }
  .num { text-align: right; font-variant-numeric: tabular-nums; } .file { word-break: break-all; max-width: 320px; }
  .seg { font-size: 12px; max-width: 280px; white-space: pre-wrap; } .muted { color: var(--muted); font-size: 12px; }
  .sev, .status { font-weight: 600; font-size: 12px; } .sev.error, .status.failed { color: var(--err); } .sev.warning, .status.warnings { color: var(--warn); } .sev.info { color: var(--info); } .status.passed { color: var(--ok); }
  @media print {
    body { padding: 0; } section { break-inside: auto; } tr { break-inside: avoid; }
    /* Fixed columns: long Trados file names wrap instead of squeezing the column to one character. */
    table.issues { table-layout: fixed; }
    table.issues th:nth-child(1) { width: 17%; } table.issues th:nth-child(2) { width: 5%; } table.issues th:nth-child(3) { width: 8%; } table.issues th:nth-child(4) { width: 10%; }
    table.issues td { overflow-wrap: anywhere; } .file { word-break: normal; overflow-wrap: anywhere; }
  }
`;

export function runToHtml(run: QaRun, issues: QaIssue[], options: ReportOptions): string {
  const customRules = getCustomRules(run);
  const included = issuesForReport(issues, options);
  const s = run.summary;
  const categories = Object.entries(s.byCategory).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));

  const summary = options.includeSummary
    ? `<section><h2>Summary</h2><div class="tiles">
        ${[
          ['Files checked', formatNumber(s.filesChecked)],
          ['Segments checked', formatNumber(s.segmentsChecked)],
          ['Total issues', formatNumber(s.totalIssues)],
          ['Errors', formatNumber(s.errors)],
          ['Warnings', formatNumber(s.warnings)],
          ['Info', formatNumber(s.infos)],
          ['Checks passed', `${s.checksPassed} / ${s.checksRun}`],
          ['Duration', formatDuration(s.durationMs)],
        ]
          .map(([label, value]) => `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div></div>`)
          .join('')}
      </div>
      <table><thead><tr><th>Category</th><th class="num">Issues</th></tr></thead><tbody>
        ${categories.map(([id, count]) => `<tr><td>${escapeHtml(categoryLabel(id as QaIssue['categoryId']))}</td><td class="num">${formatNumber(count ?? 0)}</td></tr>`).join('')}
      </tbody></table></section>`
    : '';

  const files = options.includeFileBreakdown
    ? `<section><h2>Files</h2><table><thead><tr><th>File</th><th>Language</th><th class="num">Words</th><th class="num">Segments</th><th class="num">Errors</th><th class="num">Warnings</th><th class="num">Info</th><th>Status</th></tr></thead><tbody>
        ${run.files
          .map(
            (f) =>
              `<tr><td class="file">${escapeHtml(f.fileName)}</td><td>${escapeHtml(f.targetLanguage)}</td><td class="num">${formatNumber(f.words)}</td><td class="num">${formatNumber(f.segments)}</td><td class="num">${f.errors}</td><td class="num">${f.warnings}</td><td class="num">${f.infos}</td><td><span class="status ${f.status}">${f.status === 'failed' ? 'Errors' : f.status === 'warnings' ? 'Warnings' : 'Passed'}</span></td></tr>`,
          )
          .join('')}
      </tbody></table></section>`
    : '';

  const list = options.includeIssueList
    ? `<section><h2>Issues (${formatNumber(included.length)})</h2><table class="issues"><thead><tr><th>File</th><th class="num">Seg.</th><th>Severity</th><th>Check</th><th>Issue</th>${options.includeSourceTarget ? '<th>Source</th><th>Translation</th>' : ''}${options.includeSuggestions ? '<th>Suggestion</th>' : ''}<th>Status</th>${options.includeNotes ? '<th>Note</th>' : ''}</tr></thead><tbody>
        ${included
          .map(
            (i) =>
              `<tr><td class="file">${escapeHtml(i.fileName)}</td><td class="num">${i.segmentNumber}</td><td><span class="sev ${i.severity}">${SEVERITY_LABEL[i.severity]}</span></td><td>${escapeHtml(checkLabel(i.checkId, customRules))}</td><td><strong>${escapeHtml(i.message)}</strong><div class="muted">${escapeHtml(i.detail)}</div></td>${options.includeSourceTarget ? `<td class="seg">${escapeHtml(i.source)}</td><td class="seg">${escapeHtml(i.target)}</td>` : ''}${options.includeSuggestions ? `<td class="seg">${escapeHtml(i.suggestion)}</td>` : ''}<td>${STATUS_LABEL[i.status]}</td>${options.includeNotes ? `<td>${escapeHtml(i.note)}</td>` : ''}</tr>`,
          )
          .join('')}
      </tbody></table></section>`
    : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>QA report · ${escapeHtml(run.projectName)} · Run #${run.number}</title>
<style>
${REPORT_STYLE}</style></head>
<body>
<header>
  <h1>QA report · ${escapeHtml(run.projectName)}</h1>
  <div class="meta">
    <span>Run #${run.number}</span><span>${formatDateTime(run.completedAt)}</span>
    <span>${escapeHtml(run.sourceLanguage)} → ${escapeHtml(run.targetLanguages.join(', '))}</span>
    <span>Profile: ${escapeHtml(run.profileName)}</span><span>${run.aiAssisted ? 'AI-assisted' : 'Rule-based checks only'}</span>
  </div>
  <div class="note">Generated by ${escapeHtml(APP_NAME)}. ${run.engineMeta?.unchangedAfterRun === false ? 'Some input files changed on disk during the run (saved by another program); Fidelis did not write them.' : 'The QA run opened project files read-only; they were unchanged after the run.'}</div>
</header>
${summary}${files}${list}
</body></html>`;
}

const BASE_SIZE: Record<ReportFormat, number> = { xlsx: 48_000, csv: 400, html: 26_000, pdf: 118_000 };
const PER_ISSUE: Record<ReportFormat, number> = { xlsx: 210, csv: 280, html: 520, pdf: 160 };

export function estimateReportSize(format: ReportFormat, issueCount: number): number {
  return BASE_SIZE[format] + PER_ISSUE[format] * issueCount;
}
