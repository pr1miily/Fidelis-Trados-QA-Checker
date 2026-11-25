import type { ExcelColumnRole, SourceRowColumn, SourceRowRef } from '../models';
import type { BilingualExcelSettings, ConfiguredColumn } from '../data/tradosSettings';

/*
 * The workbook columns Translation and QA Results can show beside a segment. They come from the selected project's
 * Bilingual Excel file type settings (any column a setting names) and from the rows the QA run read (columns found by
 * their header); never from fixed column positions.
 */

export const COLUMN_ROLE_LABELS: Record<ExcelColumnRole, string> = {
  source: 'Source',
  target: 'Translation',
  taskId: 'Task ID',
  category: 'Category',
  note: 'Note',
  lengthLimit: 'Length limit',
  comment: 'Comment',
  newComment: 'New comments',
  other: 'Column',
};

/** A setting Fidelis does not know, named as Trados names it: "ContextColumn" → "Context column". */
export function settingLabel(setting: string): string {
  const words = setting.replace(/\d+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a column is, in words: its role, or for a setting of another kind, the setting's name. */
export function columnLabel(column: { role: ExcelColumnRole; setting?: string }): string {
  return column.role === 'other' && column.setting ? settingLabel(column.setting) : COLUMN_ROLE_LABELS[column.role];
}

/** The project's column settings in one line: "Source D · Translation E · Comment C · New comments G · Length limit F". */
export function describeColumns(columns: ConfiguredColumn[]): string {
  return columns.map((c) => `${columnLabel(c)} ${c.letter}`).join(' · ');
}

/** An optional column of the findings table. */
export interface TableColumnOption {
  /** Remembered across projects: the Trados setting, or how the column was found. */
  key: string;
  label: string;
  role: ExcelColumnRole;
  letter?: string;
  header?: string;
  setting?: string;
  /** trados: Trados comments on the segment; settings: named by the project's settings; header: found by its header; run: a length limit of a run made before columns were recorded. */
  origin: 'trados' | 'settings' | 'header' | 'run';
}

export const TRADOS_COMMENTS: TableColumnOption = { key: 'comments', label: 'Trados comments', role: 'comment', origin: 'trados' };

/**
 * The optional columns: Trados comments, then every column the project's settings name (source and translation are
 * always shown), then columns the run's rows have that the settings do not name. A run made before columns were
 * recorded still offers its length limits.
 */
export function tableColumnOptions(settings: BilingualExcelSettings | null | undefined, refs: (SourceRowRef | undefined)[]): TableColumnOption[] {
  const options: TableColumnOption[] = [TRADOS_COMMENTS];
  const letters = new Set<string>();
  for (const c of settings?.columns ?? []) {
    if (c.role === 'source' || c.role === 'target' || letters.has(c.letter)) continue;
    letters.add(c.letter);
    options.push({ key: c.setting, label: columnLabel(c), role: c.role, letter: c.letter, setting: c.setting, origin: 'settings' });
  }
  const found = new Map<string, SourceRowColumn>();
  let legacyLimit = false;
  for (const ref of refs) {
    if (!ref) continue;
    if (!ref.columns && ref.lengthLimit !== undefined) legacyLimit = true;
    for (const c of ref.columns ?? []) if (!letters.has(c.letter) && !found.has(c.letter)) found.set(c.letter, c);
  }
  for (const c of [...found.values()].sort((a, b) => a.letter.length - b.letter.length || a.letter.localeCompare(b.letter))) {
    // A setting of another project (this project's settings do not name it): kept with its setting, shown by its header.
    options.push({ key: c.setting ?? `header:${c.role}:${c.letter}`, label: c.header || columnLabel(c), role: c.role, letter: c.letter, header: c.header, setting: c.setting, origin: c.setting ? 'settings' : 'header' });
  }
  if (legacyLimit && !options.some((o) => o.role === 'lengthLimit')) options.push({ key: 'lengthLimit', label: 'Length limit', role: 'lengthLimit', origin: 'run' });
  return options;
}

/** A row's value in an optional column (the letter, or for a run's legacy length limit, the limit). Undefined: the row has no such cell. */
export function cellValue(option: TableColumnOption, ref: SourceRowRef | undefined): string | undefined {
  if (!ref) return undefined;
  if (option.origin === 'run') return ref.lengthLimit !== undefined ? String(ref.lengthLimit) : undefined;
  return ref.columns?.find((c) => c.letter === option.letter)?.value;
}
