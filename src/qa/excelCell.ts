import type { ExcelCell, ExcelCellText } from '../services/types';

/**
 * The cell's translation with each segment's current translation (from the open Trados document, unsaved edits
 * included, or the file): the text between the segments (spaces, line breaks) is the saved paragraph's. A target
 * paragraph that does not have every segment yet (not translated) takes that text from the source paragraph.
 */
export function cellTranslation(cell: Pick<ExcelCell, 'source' | 'target'>, current: Map<string, string>): ExcelCellText {
  const complete = cell.source.segments.every((s) => cell.target.segments.some((t) => t.id === s.id));
  const frame = complete ? cell.target : cell.source;
  const saved = new Map(cell.target.segments.map((s) => [s.id, cell.target.text.slice(s.start, s.end)]));
  let text = '';
  let at = 0;
  const segments: ExcelCellText['segments'] = [];
  for (const s of frame.segments) {
    text += frame.text.slice(at, s.start);
    const value = current.get(s.id) ?? saved.get(s.id) ?? '';
    segments.push({ id: s.id, start: text.length, end: text.length + value.length });
    text += value;
    at = s.end;
  }
  return { text: text + frame.text.slice(at), segments };
}

/** The cell's text cut into the parts between segments and the segments themselves, in order. */
export function cellParts(cell: ExcelCellText): { text: string; segmentId?: string }[] {
  const parts: { text: string; segmentId?: string }[] = [];
  let at = 0;
  for (const s of cell.segments) {
    if (s.start > at) parts.push({ text: cell.text.slice(at, s.start) });
    parts.push({ text: cell.text.slice(s.start, s.end), segmentId: s.id });
    at = s.end;
  }
  if (at < cell.text.length) parts.push({ text: cell.text.slice(at) });
  return parts;
}
