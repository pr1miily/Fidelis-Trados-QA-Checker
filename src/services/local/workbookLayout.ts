import type { SourceWorkbookInfo, WorksheetInfo } from '../../models';
import type { BilingualExcelSettings } from '../../data/tradosSettings';
import { columnIndex, columnLetters, type XlsxRow, type XlsxSheet, type XlsxWorkbook } from '../../data/xlsx';
import type { LocalFileEntry } from './fileBridge';

/**
 * Where things are in a bilingual workbook: the header row and the columns for
 * source, translation, task id, category, review note and length limit.
 * Column letters from the Trados file type settings win over header guesses.
 */
export interface WorkbookLayout {
  sheet: XlsxSheet;
  headerRow?: number;
  headers: Map<number, string>;
  sourceColumn?: number;
  targetColumn?: number;
  taskIdColumn?: number;
  categoryColumn?: number;
  noteColumn?: number;
  lengthLimitColumn?: number;
  sourceLanguage?: string;
  targetLanguage?: string;
  dataRows: XlsxRow[];
}

const HEADER_PATTERNS = {
  taskId: /^(task|item|string|key)\s*id$/i,
  category: /^category$/i,
  // "Review Note", "Translation Note", "Comments", "Context"...
  note: /\bnotes?$|^comments?$|^context$/i,
  // "Source Text(en-US)", "Source", "Translation(fr-FR)", "Target Text (fr-FR)" (but not "Translation Note").
  source: /^source(\s*text)?\s*(\(|$)/i,
  target: /^(translation|target(\s*text)?)\s*(\(|$)/i,
  lengthLimit: /length\s*limit|max(imum)?\s*(length|char)|char(acter)?s?\s*limit/i,
};

function findColumn(headers: Map<number, string>, pattern: RegExp): number | undefined {
  for (const [column, text] of headers) if (pattern.test(text.trim())) return column;
  return undefined;
}

function languageIn(header: string | undefined): string | undefined {
  return header ? /\(([a-z]{2,3}(?:-[A-Za-z0-9]{2,8})+)\)/.exec(header)?.[1] : undefined;
}

export function analyzeSheet(sheet: XlsxSheet, excel?: BilingualExcelSettings): WorkbookLayout {
  let headerRow: XlsxRow | undefined;
  for (const row of sheet.rows.slice(0, 5)) {
    const values = [...row.cells.values()];
    const known = values.filter((v) => Object.values(HEADER_PATTERNS).some((p) => p.test(v.trim()))).length;
    if (known >= 2) {
      headerRow = row;
      break;
    }
  }
  const headers = headerRow?.cells ?? new Map<number, string>();
  const sourceColumn = (excel?.sourceColumn ? columnIndex(excel.sourceColumn) : undefined) ?? findColumn(headers, HEADER_PATTERNS.source);
  const targetColumn = (excel?.targetColumn ? columnIndex(excel.targetColumn) : undefined) ?? findColumn(headers, HEADER_PATTERNS.target);
  const firstData = (headerRow?.index ?? 0) + 1;
  return {
    sheet,
    headerRow: headerRow?.index,
    headers,
    sourceColumn,
    targetColumn,
    taskIdColumn: findColumn(headers, HEADER_PATTERNS.taskId),
    categoryColumn: findColumn(headers, HEADER_PATTERNS.category),
    noteColumn: (excel?.commentColumns[0] ? columnIndex(excel.commentColumns[0]) : undefined) ?? findColumn(headers, HEADER_PATTERNS.note),
    // The project's LengthLimitationColumn first; otherwise a column whose header says so.
    lengthLimitColumn: (excel?.lengthLimitColumn ? columnIndex(excel.lengthLimitColumn) : undefined) ?? findColumn(headers, HEADER_PATTERNS.lengthLimit),
    sourceLanguage: languageIn(sourceColumn ? headers.get(sourceColumn) : undefined),
    targetLanguage: languageIn(targetColumn ? headers.get(targetColumn) : undefined),
    dataRows: sheet.rows.filter((r) => r.index >= firstData && Boolean(sourceColumn && r.cells.get(sourceColumn)?.trim())),
  };
}

/** Layout of the first sheet that has source text. */
export function analyzeWorkbook(workbook: XlsxWorkbook, excel?: BilingualExcelSettings): WorkbookLayout | null {
  const layouts = workbook.sheets.filter((s) => s.state === 'visible').map((s) => analyzeSheet(s, excel));
  return layouts.find((l) => l.dataRows.length > 0) ?? layouts[0] ?? null;
}

export function worksheetInfo(sheet: XlsxSheet, excel?: BilingualExcelSettings): WorksheetInfo {
  const layout = analyzeSheet(sheet, excel);
  const headers: string[] = [];
  for (let column = 1; column <= sheet.columnCount; column++) headers.push(layout.headers.get(column) ?? '');
  return {
    name: sheet.name,
    dimension: sheet.dimension,
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    hiddenRows: sheet.hiddenRowCount,
    dataRows: layout.dataRows.length,
    headers: headers.some(Boolean) ? headers : [],
    hidden: sheet.state !== 'visible',
  };
}

export function workbookInfo(entry: LocalFileEntry, workbook: XlsxWorkbook, excel?: BilingualExcelSettings): SourceWorkbookInfo {
  const layout = analyzeWorkbook(workbook, excel);
  const filled = layout?.targetColumn ? layout.dataRows.filter((r) => r.cells.get(layout.targetColumn!)?.trim()).length : 0;
  return {
    name: entry.name,
    path: entry.path,
    sizeBytes: entry.sizeBytes,
    lastModified: entry.modifiedAt,
    sheets: workbook.sheets.map((s) => worksheetInfo(s, excel)),
    application: workbook.properties.application ? `${workbook.properties.application}${workbook.properties.appVersion ? ` ${workbook.properties.appVersion}` : ''}` : undefined,
    createdBy: workbook.properties.creator,
    lastModifiedBy: workbook.properties.lastModifiedBy,
    createdAt: workbook.properties.created,
    modifiedAt: workbook.properties.modified,
    sourceColumn: layout?.sourceColumn ? columnLetters(layout.sourceColumn) : undefined,
    targetColumn: layout?.targetColumn ? columnLetters(layout.targetColumn) : undefined,
    filledTargetCells: filled,
  };
}
