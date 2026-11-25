import type { FileTypeSettingsSummary, TradosQaSettingsSummary } from '../../models';
import { decodeText, extensionOf, stripExtension } from '../../data/text';
import { settingsGroup, type TradosProjectDocument } from '../../data/tradosProject';
import { BILINGUAL_EXCEL_GROUP, readBilingualExcelSettings, readFileTypeSettings, type BilingualExcelSettings } from '../../data/tradosSettings';
import { configurationFromTrados, type TradosQaGroups, type TradosQaMapping } from '../../qa/tradosQaSettings';
import type { DataFolder } from './dataFolder';
import type { ProjectTemplate } from './projectTemplateService';
import { workflowFromPath } from './projectTemplateService';

/**
 * Trados settings: file type settings exports (.sdlftsettings) and the QA /
 * file type settings stored inside projects and templates, converted into
 * what the QA engine understands.
 */

export interface FileTypeSettingsRecord {
  name: string;
  path: string;
  workflow: string;
  sizeBytes: number;
  modifiedAt: string;
  settings: BilingualExcelSettings;
}

export type QaSettingsOrigin = 'project' | 'template' | 'defaults';

export class TradosSettingsService {
  private fileTypes: Promise<FileTypeSettingsRecord[]> | null = null;

  constructor(private readonly folder: DataFolder) {}

  fileTypeSettings(): Promise<FileTypeSettingsRecord[]> {
    this.fileTypes ??= (async () => {
      const snapshot = await this.folder.scan();
      const records: FileTypeSettingsRecord[] = [];
      for (const entry of snapshot.entries.filter((e) => extensionOf(e.name) === 'sdlftsettings')) {
        try {
          const parsed = await this.folder.load(entry.path, 'sdlftsettings', (bytes) => readFileTypeSettings(decodeText(bytes)));
          if (!parsed.bilingualExcel) continue;
          const label = /\(([^)]+)\)/.exec(entry.name)?.[1];
          records.push({
            name: stripExtension(entry.name),
            path: entry.path,
            workflow: label ? label.replace(/\s*projects?$/i, '') : workflowFromPath(entry.relativePath),
            sizeBytes: entry.sizeBytes,
            modifiedAt: entry.modifiedAt,
            settings: parsed.bilingualExcel,
          });
        } catch {
          // Unreadable export: not listed.
        }
      }
      return records.sort((a, b) => a.name.localeCompare(b.name));
    })();
    this.fileTypes.catch(() => {
      this.fileTypes = null;
    });
    return this.fileTypes;
  }

  /** Bilingual Excel settings (columns, embedded content rules) stored in a project or template. */
  bilingualExcel(document: TradosProjectDocument, targetLanguage?: string): BilingualExcelSettings | undefined {
    const group = settingsGroup(document, BILINGUAL_EXCEL_GROUP, targetLanguage);
    return group ? readBilingualExcelSettings(group) : undefined;
  }

  /** Settings for workbooks that are not part of a Trados project: the TEP file type export, else the first one. */
  async defaultBilingualExcel(): Promise<BilingualExcelSettings | undefined> {
    const records = await this.fileTypeSettings();
    return (records.find((r) => /tep/i.test(r.workflow)) ?? records[0])?.settings;
  }

  qaGroups(document: TradosProjectDocument, targetLanguage?: string): TradosQaGroups {
    return {
      qa: settingsGroup(document, 'QAVerificationSettings', targetLanguage),
      tagVerifier: settingsGroup(document, 'SettingsTagVerifier', targetLanguage),
      termVerifier: settingsGroup(document, 'SettingsTermVerifier', targetLanguage),
    };
  }

  /**
   * QA configuration for a project: its own QA settings, else those of the
   * template it was created from, else Fidelis's defaults.
   */
  qaMapping(project: TradosProjectDocument, template: ProjectTemplate | undefined, idPrefix: string): { mapping: TradosQaMapping; origin: QaSettingsOrigin } {
    const target = project.languageDirections[0]?.targetLanguage;
    const own = this.qaGroups(project, target);
    if (own.qa || own.tagVerifier) return { mapping: configurationFromTrados(own, idPrefix), origin: 'project' };
    if (template) {
      const inherited = this.qaGroups(template.document, target);
      if (inherited.qa || inherited.tagVerifier) return { mapping: configurationFromTrados(inherited, idPrefix), origin: 'template' };
    }
    return { mapping: configurationFromTrados({}, idPrefix), origin: 'defaults' };
  }

  summarizeTemplate(template: ProjectTemplate): TradosQaSettingsSummary {
    const groups = this.qaGroups(template.document, template.document.languageDirections[0]?.targetLanguage);
    return configurationFromTrados(groups, 'template').summary;
  }

  toSummary(record: FileTypeSettingsRecord): FileTypeSettingsSummary {
    return {
      name: record.name,
      path: record.path,
      fileType: record.settings.fileTypeName ? `${record.settings.fileTypeName} (${record.settings.fileTypeId})` : record.settings.fileTypeId,
      workflow: record.workflow,
      sourceColumn: record.settings.sourceColumn,
      targetColumn: record.settings.targetColumn,
      commentColumns: record.settings.commentColumns,
      embeddedRules: record.settings.rules.map((r) => ({ kind: r.kind, pattern: r.endPattern ? `${r.startPattern}  …  ${r.endPattern}` : r.startPattern })),
    };
  }

  clearCache(): void {
    this.fileTypes = null;
  }
}
