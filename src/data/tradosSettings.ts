import { attr, child, descendants, elements, parseXml, textContent, type XmlElement } from './xml';
import type { SettingsGroup } from './tradosProject';
import { settingBool, settingText } from './tradosProject';
import type { ExcelColumnRole } from '../models';

/**
 * Readers for Trados settings that are not project files: file type settings
 * exports (.sdlftsettings) and task reports (Reports/*.xml).
 */

export interface EmbeddedContentRule {
  index: number;
  kind: 'placeholder' | 'tagPair';
  startPattern: string;
  endPattern?: string;
  segmentationHint?: string;
  translatable?: boolean;
}

/** A column the Bilingual Excel file type settings name: the setting, its column letter and what it is for. */
export interface ConfiguredColumn {
  setting: string;
  letter: string;
  role: ExcelColumnRole;
}

export interface BilingualExcelSettings {
  fileTypeId: string;
  fileTypeName?: string;
  sourceColumn?: string;
  targetColumn?: string;
  commentColumns: string[];
  newCommentColumn?: string;
  /** LengthLimitationColumn: the column holding each row's character limit. */
  lengthLimitColumn?: string;
  /** Every column the settings name, in their order (settings Fidelis does not know as `other`): nothing is assumed. */
  columns: ConfiguredColumn[];
  excludeFirstLine?: boolean;
  embeddedContentEnabled: boolean;
  rules: EmbeddedContentRule[];
}

export const BILINGUAL_EXCEL_GROUP = 'Bilingual Excel v 1.0.0.0';

/** Reads the Bilingual Excel file type settings group (from .sdlftsettings, .sdltpl or .sdlproj). */
export function readBilingualExcelSettings(group: SettingsGroup): BilingualExcelSettings {
  const rules: EmbeddedContentRule[] = [];
  for (const id of group.settings.keys()) {
    const match = /^MatchRuleList(\d+)$/.exec(id);
    if (!match || settingBool(group, id) !== true) continue;
    const prefix = `MatchRuleList${match[1]}`;
    const startPattern = settingText(group, `${prefix}StartTagRegex`);
    if (!startPattern) continue;
    rules.push({
      index: Number(match[1]),
      kind: settingText(group, `${prefix}TagType`) === 'TagPair' ? 'tagPair' : 'placeholder',
      startPattern,
      endPattern: settingText(group, `${prefix}EndTagRegex`) || undefined,
      segmentationHint: settingText(group, `${prefix}SegmentationHint`) || undefined,
      translatable: settingBool(group, `${prefix}ContentTranslatable`),
    });
  }
  rules.sort((a, b) => a.index - b.index);

  const commentColumns: string[] = [];
  for (const id of group.settings.keys()) {
    if (/^CommentInformationColumns\d+$/.test(id)) commentColumns.push(settingText(group, id) ?? '');
  }
  const profile = descendants(group.settings.get('FileTypeConfiguration_ProfileData'), 'FileTypeName')[0];
  // Any setting about a column whose value is a column letter: new settings of the file type are listed too.
  const columns: ConfiguredColumn[] = [];
  for (const id of group.settings.keys()) {
    const letter = settingText(group, id)?.trim().toUpperCase();
    if (!/column/i.test(id) || !letter || !/^[A-Z]{1,3}$/.test(letter)) continue;
    columns.push({ setting: id, letter, role: columnRole(id) });
  }
  return {
    fileTypeId: settingText(group, 'FileTypeConfiguration_ComponentBuilderId') || group.id,
    fileTypeName: profile ? textContent(profile).trim() : undefined,
    sourceColumn: settingText(group, 'SourceColumn') || undefined,
    targetColumn: settingText(group, 'TargetColumn') || undefined,
    commentColumns: commentColumns.filter(Boolean),
    newCommentColumn: settingText(group, 'TargetColumnForStoringNewComments') || undefined,
    lengthLimitColumn: settingText(group, 'LengthLimitationColumn')?.trim().toUpperCase() || undefined,
    columns,
    excludeFirstLine: settingBool(group, 'ExcludeFirstLine'),
    embeddedContentEnabled: settingBool(group, 'MatchRuleList') ?? rules.length > 0,
    rules,
  };
}

function columnRole(setting: string): ExcelColumnRole {
  if (setting === 'SourceColumn') return 'source';
  if (setting === 'TargetColumn') return 'target';
  if (/^CommentInformationColumns\d*$/.test(setting)) return 'comment';
  if (setting === 'TargetColumnForStoringNewComments') return 'newComment';
  if (setting === 'LengthLimitationColumn') return 'lengthLimit';
  return 'other';
}

function groupFromElement(element: XmlElement): SettingsGroup {
  const settings = new Map<string, XmlElement>();
  for (const setting of elements(element, 'Setting')) {
    const id = attr(setting, 'Id');
    if (id) settings.set(id, setting);
  }
  return { id: attr(element, 'Id') ?? '', settings };
}

export interface FileTypeSettingsFile {
  groups: SettingsGroup[];
  bilingualExcel?: BilingualExcelSettings;
}

/** Parses a .sdlftsettings export. */
export function readFileTypeSettings(xml: string): FileTypeSettingsFile {
  const root = parseXml(xml);
  const groups = descendants(root, 'SettingsGroup').map(groupFromElement);
  if (root.name === 'SettingsGroup') groups.unshift(groupFromElement(root));
  const excel = groups.find((g) => g.id === BILINGUAL_EXCEL_GROUP);
  return { groups, bilingualExcel: excel ? readBilingualExcelSettings(excel) : undefined };
}

/** Compiles a Trados (.NET) pattern for JavaScript; null when it cannot be expressed. */
export function compileTradosPattern(pattern: string, flags = 'g'): RegExp | null {
  for (const candidate of [`${flags}u`, flags]) {
    try {
      return new RegExp(pattern, candidate);
    } catch {
      // try the next flag set
    }
  }
  return null;
}

// ------------------------------------------------------------- task reports

export interface ReportCounts {
  segments: number;
  words: number;
  characters: number;
}

export interface TaskReport {
  task: string;
  runAt?: string;
  projectName?: string;
  language?: string;
  translationMemories: string[];
  files: number;
  totals?: { total: ReportCounts; new: ReportCounts; exact: ReportCounts; fuzzy: ReportCounts; repeated: ReportCounts; perfect: ReportCounts; inContextExact: ReportCounts; locked: ReportCounts };
}

const TASK_LABELS: Record<string, string> = {
  analyse: 'Analyze Files',
  translate: 'Pre-translate Files',
  wordcount: 'Word Count',
  translationcount: 'Translation Count',
  verify: 'Verify Files',
  update: 'Update Translation Memories',
  updateMainTm: 'Update Main Translation Memories',
  updateProjectTm: 'Update Project Translation Memories',
};

/**
 * Report dates are written in the Windows locale of the PC that ran the task:
 * "09/15/2026 4:17:59 pm" (month first) or "15/09/2026 4:52:25 pm" (day first).
 * A part above 12 settles the order; otherwise the reading closest to `hint`
 * (e.g. the report file's timestamp) wins, then month-first.
 */
export function parseReportDate(value: string | undefined, hint?: string): string | undefined {
  const match = value && /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})\s*(am|pm)?/i.exec(value.trim());
  if (!match) return undefined;
  const [a, b, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  let hour = Number(match[4]);
  if (match[7]) hour = (hour % 12) + (match[7].toLowerCase() === 'pm' ? 12 : 0);
  const build = (month: number, day: number) => {
    const date = new Date(year, month - 1, day, hour, Number(match[5]), Number(match[6]));
    return date.getMonth() === month - 1 ? date : null;
  };
  const monthFirst = a <= 12 ? build(a, b) : null;
  const dayFirst = b <= 12 ? build(b, a) : null;
  let chosen = monthFirst ?? dayFirst;
  if (monthFirst && dayFirst && hint) {
    const reference = new Date(hint).getTime();
    if (Math.abs(dayFirst.getTime() - reference) < Math.abs(monthFirst.getTime() - reference)) chosen = dayFirst;
  }
  return chosen ? chosen.toISOString() : undefined;
}

function reportCounts(element: XmlElement | undefined): ReportCounts {
  return { segments: Number(attr(element, 'segments') ?? 0), words: Number(attr(element, 'words') ?? 0), characters: Number(attr(element, 'characters') ?? 0) };
}

function addCounts(a: ReportCounts, b: ReportCounts): ReportCounts {
  return { segments: a.segments + b.segments, words: a.words + b.words, characters: a.characters + b.characters };
}

/** Parses a Trados task report (Analyze Files, Pre-translate Files...). `dateHint`: the report file's timestamp. */
export function readTaskReport(xml: string, dateHint?: string): TaskReport {
  const root = parseXml(xml);
  const info = child(root, 'taskInfo');
  const name = attr(root, 'name') ?? '';
  const files = elements(root, 'file');
  const zero: ReportCounts = { segments: 0, words: 0, characters: 0 };
  let totals: TaskReport['totals'];
  const sections = files.map((f) => elements(f)[0]).filter((s): s is XmlElement => Boolean(s));
  if (sections.length > 0 && sections.some((s) => child(s, 'total'))) {
    totals = { total: zero, new: zero, exact: zero, fuzzy: zero, repeated: zero, perfect: zero, inContextExact: zero, locked: zero };
    for (const section of sections) {
      totals.total = addCounts(totals.total, reportCounts(child(section, 'total')));
      totals.new = addCounts(totals.new, reportCounts(child(section, 'new')));
      totals.exact = addCounts(totals.exact, reportCounts(child(section, 'exact')));
      totals.perfect = addCounts(totals.perfect, reportCounts(child(section, 'perfect')));
      totals.inContextExact = addCounts(totals.inContextExact, reportCounts(child(section, 'inContextExact')));
      totals.locked = addCounts(totals.locked, reportCounts(child(section, 'locked')));
      totals.repeated = addCounts(addCounts(totals.repeated, reportCounts(child(section, 'repeated'))), reportCounts(child(section, 'crossFileRepeated')));
      for (const fuzzy of elements(section, 'fuzzy')) totals.fuzzy = addCounts(totals.fuzzy, reportCounts(fuzzy));
    }
  }
  return {
    task: TASK_LABELS[name] ?? name,
    runAt: parseReportDate(attr(info, 'runAt'), dateHint),
    projectName: attr(child(info, 'project'), 'name'),
    language: attr(child(info, 'language'), 'name'),
    translationMemories: elements(info, 'tm').map((tm) => attr(tm, 'name') ?? '').filter(Boolean),
    files: files.length,
    totals,
  };
}
