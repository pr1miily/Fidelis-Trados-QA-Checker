import { attr, child, descendants, elements, parseXml, textContent, type XmlElement } from './xml';
import { ZipArchive } from './zip';

/** Read-only view of an .xlsx workbook: sheets, cell text and document properties. */

export interface XlsxRow {
  /** 1-based row number as shown in Excel. */
  index: number;
  hidden: boolean;
  /** Cell text by 1-based column number. */
  cells: Map<number, string>;
}

export interface XlsxSheet {
  name: string;
  state: 'visible' | 'hidden' | 'veryHidden';
  /** Relationship id of the sheet in the workbook (r:id, e.g. "rId1"), as Trados records it ("Sheet status"). */
  relationId?: string;
  /** Used range as stored by Excel, e.g. "A1:F25". */
  dimension?: string;
  rows: XlsxRow[];
  /** Last row / column that contains a value. */
  rowCount: number;
  columnCount: number;
  hiddenRowCount: number;
  mergedCellCount: number;
}

export interface XlsxProperties {
  application?: string;
  appVersion?: string;
  creator?: string;
  lastModifiedBy?: string;
  created?: string;
  modified?: string;
  title?: string;
}

export interface XlsxWorkbook {
  sheets: XlsxSheet[];
  properties: XlsxProperties;
  sharedStringCount: number;
}

export function columnIndex(letters: string): number {
  let index = 0;
  for (const ch of letters.toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index;
}

export function columnLetters(index: number): string {
  let letters = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** "D12" -> { column: 4, row: 12 } */
export function parseCellRef(ref: string): { column: number; row: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  return match ? { column: columnIndex(match[1]), row: Number(match[2]) } : null;
}

/** OOXML escapes control characters as _xHHHH_. */
function unescapeOoxml(text: string): string {
  return text.includes('_x') ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) : text;
}

/** Text of a shared/inline string item: plain <t> or rich-text runs, without phonetic hints. */
function stringItemText(item: XmlElement): string {
  let text = '';
  for (const node of elements(item)) {
    const name = node.name.replace(/^.*:/, '');
    if (name === 't') text += textContent(node);
    else if (name === 'r') text += textContent(child(node, 't'));
  }
  return unescapeOoxml(text);
}

function resolveTarget(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment !== '.') parts.push(segment);
  }
  return parts.join('/');
}

async function readXml(zip: ZipArchive, name: string): Promise<XmlElement | undefined> {
  const text = await zip.readText(name);
  return text ? parseXml(text) : undefined;
}

function readSheet(name: string, state: XlsxSheet['state'], root: XmlElement, sharedStrings: string[]): XlsxSheet {
  const rows: XlsxRow[] = [];
  let rowCount = 0;
  let columnCount = 0;
  let hiddenRowCount = 0;
  let implicitRow = 0;
  for (const rowElement of elements(child(root, 'sheetData'), 'row')) {
    const index = Number(attr(rowElement, 'r')) || implicitRow + 1;
    implicitRow = index;
    const hidden = attr(rowElement, 'hidden') === '1' || attr(rowElement, 'hidden') === 'true';
    if (hidden) hiddenRowCount++;
    const cells = new Map<number, string>();
    let implicitColumn = 0;
    for (const cell of elements(rowElement, 'c')) {
      const ref = attr(cell, 'r');
      const column = (ref && parseCellRef(ref)?.column) || implicitColumn + 1;
      implicitColumn = column;
      const type = attr(cell, 't');
      const raw = textContent(child(cell, 'v'));
      let value: string;
      if (type === 's') value = sharedStrings[Number(raw)] ?? '';
      else if (type === 'inlineStr') value = stringItemText(child(cell, 'is') ?? cell);
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
      else value = unescapeOoxml(raw);
      if (value === '') continue;
      cells.set(column, value);
      columnCount = Math.max(columnCount, column);
    }
    if (cells.size > 0) rowCount = Math.max(rowCount, index);
    rows.push({ index, hidden, cells });
  }
  return {
    name,
    state,
    dimension: attr(child(root, 'dimension'), 'ref'),
    rows,
    rowCount,
    columnCount,
    hiddenRowCount,
    mergedCellCount: elements(child(root, 'mergeCells'), 'mergeCell').length,
  };
}

/** Parses an .xlsx file. The bytes are only read; nothing is written back. */
export async function readXlsx(bytes: Uint8Array): Promise<XlsxWorkbook> {
  const zip = ZipArchive.open(bytes);
  const workbook = await readXml(zip, 'xl/workbook.xml');
  if (!workbook) throw new Error('Not an Excel workbook (xl/workbook.xml is missing)');

  const relations = new Map<string, string>();
  const rels = await readXml(zip, 'xl/_rels/workbook.xml.rels');
  let sharedStringsPath = 'xl/sharedStrings.xml';
  for (const rel of elements(rels, 'Relationship')) {
    const target = resolveTarget('xl/workbook.xml', attr(rel, 'Target') ?? '');
    relations.set(attr(rel, 'Id') ?? '', target);
    if ((attr(rel, 'Type') ?? '').endsWith('/sharedStrings')) sharedStringsPath = target;
  }

  const sstRoot = await readXml(zip, sharedStringsPath);
  const sharedStrings = elements(sstRoot, 'si').map(stringItemText);

  const sheets: XlsxSheet[] = [];
  for (const sheet of elements(child(workbook, 'sheets'), 'sheet')) {
    const relationId = attr(sheet, 'id');
    const target = relations.get(relationId ?? '');
    const root = target ? await readXml(zip, target) : null;
    if (!root) continue;
    const state = (attr(sheet, 'state') as XlsxSheet['state'] | undefined) ?? 'visible';
    sheets.push({ ...readSheet(attr(sheet, 'name') ?? `Sheet${sheets.length + 1}`, state, root, sharedStrings), relationId });
  }

  const core = await readXml(zip, 'docProps/core.xml');
  const app = await readXml(zip, 'docProps/app.xml');
  const coreText = (name: string) => textContent(descendants(core, name)[0]).trim() || undefined;
  return {
    sheets,
    sharedStringCount: sharedStrings.length,
    properties: {
      application: textContent(child(app, 'Application')).trim() || undefined,
      appVersion: textContent(child(app, 'AppVersion')).trim() || undefined,
      creator: coreText('creator'),
      lastModifiedBy: coreText('lastModifiedBy'),
      created: coreText('created'),
      modified: coreText('modified'),
      title: coreText('title'),
    },
  };
}
