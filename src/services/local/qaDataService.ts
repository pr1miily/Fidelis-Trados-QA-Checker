import type { ProjectFile, SourceRowColumn, SourceRowRef, TradosProject } from '../../models';
import { cellContext, cellSheetRelation, readSdlXliff, type ParagraphText, type SegmentText, type XliffDocument, type XliffSegment } from '../../data/sdlxliff';
import { compileTradosPattern, type BilingualExcelSettings } from '../../data/tradosSettings';
import { columnIndex, columnLetters, parseCellRef, readXlsx, type XlsxSheet, type XlsxWorkbook } from '../../data/xlsx';
import { ENTITY_TAG_PATTERN, PLACEHOLDER_PATTERN, TAG_PATTERN } from '../../lib/segmentText';
import { isPlaceholderText, markKeywordLists } from '../../qa/engine/text';
import type { EngineTag, EngineText, QaFileInput, QaSegment } from '../../qa/engine/types';
import type { ExcelCellColumn, ExcelCellResult } from '../types';
import type { LocalProjectService } from './localProjectService';
import type { ReferenceFileService } from './referenceFileService';
import { analyzeSheet, analyzeWorkbook, type WorkbookLayout } from './workbookLayout';

/**
 * Builds the QA engine's input from the files on disk (read-only):
 * - bilingual files: segments from the target .sdlxliff, joined to their row
 *   in the source workbook through the Excel cell recorded by Trados;
 * - workbooks outside a project: one segment per row (source and translation columns).
 */

function toEngineText(text: SegmentText): EngineText {
  return {
    text: text.text,
    tags: text.tags.map((tag) => ({
      key: tag.id,
      kind: tag.kind,
      text: tag.text,
      start: tag.start,
      end: tag.end,
      formatting: tag.formatting,
      placeholder: tag.kind === 'standalone' && isPlaceholderText(tag.text),
      ...(tag.cloned ? { cloned: true } : {}),
    })),
  };
}

export function describeMatch(segment: Pick<XliffSegment, 'origin' | 'originSystem' | 'percent'>): string | undefined {
  const system = segment.originSystem ? ` · ${segment.originSystem}` : '';
  switch (segment.origin) {
    case undefined:
    case 'not-translated':
      return undefined;
    case 'mt':
    case 'nmt':
    case 'adaptive-mt':
      return `MT${system}`;
    case 'tm':
      if ((segment.percent ?? 0) >= 101) return `Context match${system}`;
      if ((segment.percent ?? 0) >= 100) return `Exact match 100%${system}`;
      return `Fuzzy ${segment.percent ?? '?'}%${system}`;
    case 'document-match':
      return 'PerfectMatch';
    case 'auto-propagated':
      return 'Auto-propagated';
    case 'interactive':
      return 'Edited in Trados';
    case 'source':
      return 'Copied from source';
    default:
      return segment.origin;
  }
}

const rowIndexes = new WeakMap<XlsxSheet, Map<number, XlsxSheet['rows'][number]>>();

/** A cell's value as stored (not trimmed). */
function sheetCell(sheet: XlsxSheet, row: number, column: number): string | undefined {
  let rows = rowIndexes.get(sheet);
  if (!rows) {
    rows = new Map(sheet.rows.map((r) => [r.index, r]));
    rowIndexes.set(sheet, rows);
  }
  return rows.get(row)?.cells.get(column);
}

function cellText(layout: WorkbookLayout | null, row: number, column: number | undefined): string | undefined {
  if (!layout || !column) return undefined;
  return sheetCell(layout.sheet, row, column)?.trim() || undefined;
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

function without(text: string, ranges: { start: number; end: number }[], separator = ''): string {
  let out = '';
  let at = 0;
  for (const r of [...ranges].sort((x, y) => x.start - y.start)) {
    if (r.start < at) continue;
    out += text.slice(at, r.start) + separator;
    at = r.end;
  }
  return out + text.slice(at);
}

/** A cell's paragraph as plain text: formatting tags (bold, font) are not in the workbook's cell text. */
const withoutFormatting = (paragraph: ParagraphText) => without(paragraph.text, paragraph.tags.filter((t) => t.formatting));

/**
 * The words of a cell, markup aside, to compare the workbook's cell with the paragraph Trados made of it: Trados
 * shows embedded markup as tags it may split and renumber at segment boundaries (`<p1>A </p2><p1>B` for
 * `<p1>A B</p1>`). Tags of the paragraph, markup found with the project's embedded content rules and any markup,
 * variable or character reference left are removed; spaces are collapsed.
 */
function wordsOf(text: string, ranges: { start: number; end: number }[]): string {
  // A tag may stand for a line break: it leaves a space, as the workbook's line break does.
  return without(text, ranges, ' ')
    .replace(TAG_PATTERN, ' ')
    .replace(PLACEHOLDER_PATTERN, ' ')
    .replace(ENTITY_TAG_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The worksheet of a cell: the one Trados recorded (its relationship id), otherwise the only sheet whose cell at
 * this address holds the segment's source, otherwise the workbook's only sheet. Null when none of these is certain.
 */
function resolveSheet(workbook: XlsxWorkbook, relation: string | undefined, row: number, column: number, source: string): XlsxSheet | null {
  const recorded = relation ? workbook.sheets.find((s) => s.relationId === relation) : undefined;
  if (recorded) return recorded;
  const holding = workbook.sheets.filter((s) => sameText(sheetCell(s, row, column) ?? '', source));
  if (holding.length === 1) return holding[0];
  return workbook.sheets.length === 1 ? workbook.sheets[0] : null;
}

/**
 * The columns of the row QA knows the role of: source and translation, then every column the project's Bilingual
 * Excel settings name (comments, new comments, length limit, any other), then columns found by their header (task id,
 * category, notes, a length limit the settings do not name). One entry per column; a setting wins over a header.
 */
function columnsOf(layout: WorkbookLayout, row: number, sourceColumn: number, targetColumn: number | undefined, excel: BilingualExcelSettings | undefined): ExcelCellColumn[] {
  const columns: ExcelCellColumn[] = [];
  const add = (role: ExcelCellColumn['role'], column: number | undefined, withValue: boolean, setting?: string) => {
    if (!column || columns.some((c) => c.letter === columnLetters(column))) return;
    columns.push({ role, letter: columnLetters(column), header: layout.headers.get(column)?.trim() || undefined, ...(setting ? { setting } : {}), value: withValue ? cellText(layout, row, column) : undefined });
  };
  add('source', sourceColumn, false, excel?.sourceColumn ? 'SourceColumn' : undefined);
  add('target', targetColumn, false, excel?.targetColumn ? 'TargetColumn' : undefined);
  for (const c of excel?.columns ?? []) if (c.role !== 'source' && c.role !== 'target') add(c.role, columnIndex(c.letter), true, c.setting);
  add('taskId', layout.taskIdColumn, true);
  add('category', layout.categoryColumn, true);
  add('note', layout.noteColumn, true);
  add('lengthLimit', layout.lengthLimitColumn, true);
  return columns;
}

function settingsOf(excel: BilingualExcelSettings | undefined) {
  return excel ? { fileType: excel.fileTypeName, sourceColumn: excel.sourceColumn, targetColumn: excel.targetColumn, commentColumns: excel.commentColumns, columns: excel.columns ?? [] } : undefined;
}

const unavailable = (reason: string): ExcelCellResult => ({ available: false, reason });
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function rowReference(layout: WorkbookLayout | null, workbook: string, row: number, sourceCell?: string, targetCell?: string, excel?: BilingualExcelSettings): SourceRowRef {
  const limit = Number(cellText(layout, row, layout?.lengthLimitColumn));
  // The row's cells in the project's configured columns and those found by their header (source and translation aside).
  const columns = layout?.sourceColumn
    ? columnsOf(layout, row, layout.sourceColumn, layout.targetColumn, excel)
        .filter((c) => c.role !== 'source' && c.role !== 'target')
        .map((c): SourceRowColumn => ({ ...c, value: c.value ?? '' }))
    : [];
  return {
    workbook,
    sheet: layout?.sheet.name,
    row,
    sourceCell,
    targetCell,
    taskId: cellText(layout, row, layout?.taskIdColumn),
    category: cellText(layout, row, layout?.categoryColumn),
    reviewNote: cellText(layout, row, layout?.noteColumn),
    lengthLimit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
    ...(columns.length ? { columns } : {}),
  };
}

/** Tags in plain cell text, found with the embedded content rules of the Bilingual Excel file type. */
function tagsFromRules(text: string, excel: BilingualExcelSettings | undefined): EngineTag[] {
  const found: EngineTag[] = [];
  for (const rule of excel?.embeddedContentEnabled ? excel.rules : []) {
    const patterns: [RegExp | null, EngineTag['kind']][] = [[compileTradosPattern(rule.startPattern), rule.kind === 'tagPair' ? 'start' : 'standalone']];
    if (rule.kind === 'tagPair' && rule.endPattern) patterns.push([compileTradosPattern(rule.endPattern), 'end']);
    for (const [pattern, kind] of patterns) {
      if (!pattern) continue;
      for (const match of text.matchAll(pattern)) {
        const value = match[0];
        // Skip rules that match whitespace or the whole cell (keys, line breaks).
        if (!value.trim() || value.length === text.length) continue;
        found.push({ key: value, kind, text: value, start: match.index, end: match.index + value.length, formatting: false, placeholder: kind === 'standalone' && isPlaceholderText(value) });
      }
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const tags: EngineTag[] = [];
  for (const tag of found) if (!tags.some((t) => tag.start < t.end && tag.end > t.start)) tags.push(tag);
  return tags;
}

export class QaDataService {
  constructor(
    private readonly references: ReferenceFileService,
    private readonly projects: LocalProjectService,
  ) {}

  async loadFile(project: TradosProject, file: ProjectFile): Promise<QaFileInput> {
    const { excel } = await this.projects.projectContext(project.projectFilePath);
    return file.readMode === 'workbook' ? this.fromWorkbook(project, file, excel) : this.fromBilingualFile(project, file, excel);
  }

  /**
   * The Excel cell of a paragraph unit, read-only: the cell Trados recorded for it in the bilingual file (Bilingual
   * Excel file type) on the sheet it recorded, with the whole paragraph, the workbook's header row and the project's
   * column settings. Unavailable, with the reason, when the cell cannot be told for certain.
   */
  async excelCell(project: TradosProject, file: ProjectFile, paragraphUnitId: string): Promise<ExcelCellResult> {
    const { excel } = await this.projects.projectContext(project.projectFilePath);
    if (file.readMode === 'workbook') return this.workbookCell(file, paragraphUnitId, excel);
    const xliff = await this.references.readBilingualFile(file.path);
    const paragraph = xliff.paragraphs.get(paragraphUnitId);
    if (!paragraph) return unavailable('This segment is not in the saved bilingual file. Save the document in Trados and try again.');
    const recorded = cellContext(xliff, paragraph);
    const address = recorded.sourceCell ? parseCellRef(recorded.sourceCell) : null;
    if (!recorded.sourceCell || !address) return unavailable('Trados recorded no Excel cell for this segment: the file was not read with the Bilingual Excel file type.');
    if (!file.sourceWorkbook) {
      // The cell as Trados recorded it in the bilingual file: its whole source and translation, without the workbook.
      return {
        available: true,
        cell: {
          row: address.row,
          sourceCell: recorded.sourceCell,
          targetCell: recorded.targetCell,
          source: { text: paragraph.source.text, segments: paragraph.source.segments },
          target: { text: paragraph.target.text, segments: paragraph.target.segments },
          workbookChanged: false,
          columns: [],
          settings: settingsOf(excel),
        },
      };
    }
    let workbook: XlsxWorkbook;
    try {
      workbook = await this.references.readWorkbook(file.sourceWorkbook.path);
    } catch (error) {
      return unavailable(`The source workbook ${file.sourceWorkbook.name} could not be read: ${errorText(error)}`);
    }
    const source = withoutFormatting(paragraph.source);
    const sheet = resolveSheet(workbook, cellSheetRelation(xliff, paragraph.contextIds), address.row, address.column, source);
    if (!sheet) return unavailable(`The worksheet of cell ${recorded.sourceCell} cannot be told for certain in ${file.sourceWorkbook.name}.`);
    const layout = analyzeSheet(sheet, excel);
    const stored = sheetCell(sheet, address.row, address.column) ?? '';
    const changed = wordsOf(stored, tagsFromRules(stored, excel)) !== wordsOf(paragraph.source.text, paragraph.source.tags);
    const target = recorded.targetCell ? parseCellRef(recorded.targetCell) : null;
    return {
      available: true,
      cell: {
        workbook: file.sourceWorkbook.name,
        sheet: sheet.name,
        row: address.row,
        sourceCell: recorded.sourceCell,
        targetCell: recorded.targetCell,
        source: { text: paragraph.source.text, segments: paragraph.source.segments },
        target: { text: paragraph.target.text, segments: paragraph.target.segments },
        workbookSource: stored,
        workbookChanged: changed,
        columns: columnsOf(layout, address.row, address.column, target?.column, excel),
        settings: settingsOf(excel),
      },
    };
  }

  /** A workbook checked directly (outside a project): the row's source and translation cells, one segment each. */
  private async workbookCell(file: ProjectFile, paragraphUnitId: string, excel: BilingualExcelSettings | undefined): Promise<ExcelCellResult> {
    const at = paragraphUnitId.lastIndexOf('!');
    const row = Number(paragraphUnitId.slice(at + 1));
    let workbook: XlsxWorkbook;
    try {
      workbook = await this.references.readWorkbook(file.path);
    } catch (error) {
      return unavailable(`The workbook could not be read: ${errorText(error)}`);
    }
    const sheet = workbook.sheets.find((s) => s.name === paragraphUnitId.slice(0, at));
    const layout = sheet ? analyzeSheet(sheet, excel) : null;
    if (!sheet || !layout?.sourceColumn || !Number.isInteger(row) || row < 1) return unavailable('This row is no longer in the workbook. Run QA again.');
    const sourceCell = `${columnLetters(layout.sourceColumn)}${row}`;
    const source = sheetCell(sheet, row, layout.sourceColumn) ?? '';
    const target = layout.targetColumn ? (sheetCell(sheet, row, layout.targetColumn) ?? '') : '';
    return {
      available: true,
      cell: {
        workbook: file.name,
        sheet: sheet.name,
        row,
        sourceCell,
        targetCell: layout.targetColumn ? `${columnLetters(layout.targetColumn)}${row}` : undefined,
        source: { text: source, segments: [{ id: sourceCell, start: 0, end: source.length }] },
        target: { text: target, segments: [{ id: sourceCell, start: 0, end: target.length }] },
        workbookSource: source,
        workbookChanged: false,
        columns: columnsOf(layout, row, layout.sourceColumn, layout.targetColumn, excel),
        settings: settingsOf(excel),
      },
    };
  }

  /**
   * An external bilingual file (not in the project) from its text, read as a project file is; a workbook Trados
   * converted, from its bytes, for its rows (length limits, notes). The project lends its Bilingual Excel settings.
   */
  async externalInput(project: TradosProject, file: ProjectFile, bilingual: string, workbook?: Uint8Array): Promise<QaFileInput> {
    const { excel } = await this.projects.projectContext(project.projectFilePath);
    return this.bilingualInput(project, file, excel, readSdlXliff(bilingual), workbook ? await readXlsx(workbook) : null, file.name, [file.path], []);
  }

  private async fromBilingualFile(project: TradosProject, file: ProjectFile, excel: BilingualExcelSettings | undefined): Promise<QaFileInput> {
    const notes: string[] = [];
    const inputPaths = [file.path];
    const xliff: XliffDocument = await this.references.readBilingualFile(file.path);
    let workbook: XlsxWorkbook | null = null;
    if (file.sourceWorkbook) {
      try {
        workbook = await this.references.readWorkbook(file.sourceWorkbook.path);
        inputPaths.push(file.sourceWorkbook.path);
      } catch (error) {
        notes.push(`Source workbook not read: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return this.bilingualInput(project, file, excel, xliff, workbook, file.sourceWorkbook?.name, inputPaths, notes);
  }

  private bilingualInput(
    project: TradosProject,
    file: ProjectFile,
    excel: BilingualExcelSettings | undefined,
    xliff: XliffDocument,
    workbook: XlsxWorkbook | null,
    workbookName: string | undefined,
    inputPaths: string[],
    notes: string[],
  ): QaFileInput {
    const layout: WorkbookLayout | null = workbook ? analyzeWorkbook(workbook, excel) : null;
    // A workbook with several sheets: each cell's row is read on the sheet Trados recorded for it.
    const layouts = new Map<XlsxSheet, WorkbookLayout>();
    const layoutOf = (relation: string | undefined) => {
      const sheet = relation ? workbook?.sheets.find((s) => s.relationId === relation) : undefined;
      if (!sheet || sheet === layout?.sheet) return layout;
      if (!layouts.has(sheet)) layouts.set(sheet, analyzeSheet(sheet, excel));
      return layouts.get(sheet)!;
    };
    const segments: QaSegment[] = xliff.segments.map((segment, index) => {
      const cells = cellContext(xliff, segment);
      const row = cells.sourceCell ? parseCellRef(cells.sourceCell)?.row : undefined;
      const comments = [...new Set(segment.commentIds.flatMap((id) => xliff.comments.get(id)?.map((c) => c.text) ?? []).filter(Boolean))];
      return {
        fileId: file.id,
        fileName: file.name,
        number: Number.parseInt(segment.id, 10) || index + 1,
        id: segment.id,
        paragraphUnitId: segment.paragraphUnitId,
        source: toEngineText(segment.source),
        target: toEngineText(segment.target),
        status: segment.confirmation,
        locked: segment.locked,
        origin: segment.origin,
        percent: segment.percent,
        matchInfo: describeMatch(segment),
        comments,
        sourceRef: row && workbookName ? rowReference(layoutOf(cellSheetRelation(xliff, segment.contextIds)), workbookName, row, cells.sourceCell, cells.targetCell, excel) : undefined,
      };
    });
    markKeywordLists(segments);
    return { fileId: file.id, fileName: file.name, filePath: file.path, sourceLanguage: project.sourceLanguage, targetLanguage: file.targetLanguage, mode: 'bilingual', segments, inputPaths, notes };
  }

  private async fromWorkbook(project: TradosProject, file: ProjectFile, excel: BilingualExcelSettings | undefined): Promise<QaFileInput> {
    const layout = analyzeWorkbook(await this.references.readWorkbook(file.path), excel);
    const notes: string[] = [];
    if (!layout?.sourceColumn) return { fileId: file.id, fileName: file.name, filePath: file.path, sourceLanguage: project.sourceLanguage, targetLanguage: file.targetLanguage, mode: 'workbook', segments: [], inputPaths: [file.path], notes: ['No source column found'] };
    if (!layout.targetColumn) notes.push('No translation column found: all rows are treated as untranslated.');
    const segments: QaSegment[] = layout.dataRows.map((row) => {
      const source = row.cells.get(layout.sourceColumn!) ?? '';
      const target = layout.targetColumn ? (row.cells.get(layout.targetColumn) ?? '') : '';
      const sourceCell = `${columnLetters(layout.sourceColumn!)}${row.index}`;
      const targetCell = layout.targetColumn ? `${columnLetters(layout.targetColumn)}${row.index}` : undefined;
      const note = cellText(layout, row.index, layout.noteColumn);
      return {
        fileId: file.id,
        fileName: file.name,
        number: row.index,
        id: sourceCell,
        paragraphUnitId: `${layout.sheet.name}!${row.index}`,
        source: { text: source, tags: tagsFromRules(source, excel) },
        target: { text: target, tags: tagsFromRules(target, excel) },
        status: target.trim() ? 'draft' : 'notTranslated',
        locked: false,
        comments: note ? [note] : [],
        sourceRef: rowReference(layout, file.name, row.index, sourceCell, targetCell, excel),
      };
    });
    return { fileId: file.id, fileName: file.name, filePath: file.path, sourceLanguage: project.sourceLanguage, targetLanguage: file.targetLanguage, mode: 'workbook', segments, inputPaths: [file.path], notes };
  }
}
