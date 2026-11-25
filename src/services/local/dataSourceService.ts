import type { DataFolderInfo, DataSourceOverview, ProjectTemplateSummary } from '../../models';
import { stripExtension } from '../../data/text';
import type { DataSourceService } from '../types';
import type { DataFolder } from './dataFolder';
import type { LocalFileBridge } from './fileBridge';
import type { ProjectTemplateService } from './projectTemplateService';
import type { ReferenceFileService } from './referenceFileService';
import type { TradosSettingsService } from './tradosSettingsService';

/** What was found in the two data folders, for Settings → Local data. */
export class LocalDataSourceService implements DataSourceService {
  constructor(
    private readonly bridge: LocalFileBridge,
    private readonly references: ReferenceFileService,
    private readonly settingsFolder: DataFolder,
    private readonly templates: ProjectTemplateService,
    private readonly settings: TradosSettingsService,
  ) {}

  async getOverview(): Promise<DataSourceOverview> {
    const inventory = await this.references.inventory();
    const settingsSnapshot = await this.settingsFolder.scan();
    const folder = (root: typeof inventory.root, entries: { sizeBytes: number }[]): DataFolderInfo => ({
      id: root.id,
      label: root.label,
      path: root.path,
      exists: root.exists,
      fileCount: entries.length,
      totalBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
    });

    // Which projects were created from which template.
    const usage = new Map<string, string[]>();
    for (const project of inventory.projects) {
      try {
        const document = await this.references.readProjectFile(project.path);
        if (document.templateGuid) usage.set(document.templateGuid.toLowerCase(), [...(usage.get(document.templateGuid.toLowerCase()) ?? []), stripExtension(project.name)]);
      } catch {
        // reported as unreadable below
      }
    }

    const templates: ProjectTemplateSummary[] = (await this.templates.list()).map((template) => {
      const providers = template.document.languageDirections.flatMap((d) => d.providers);
      return {
        id: template.id,
        name: template.name,
        path: template.path,
        workflow: template.workflow,
        version: template.version,
        archived: template.archived,
        sourceLanguage: template.document.languageDirections[0]?.sourceLanguage ?? '',
        targetLanguages: [...new Set(template.document.languageDirections.map((d) => d.targetLanguage))],
        translationMemories: [...new Set(providers.filter((p) => p.kind === 'tm').map((p) => p.name))],
        machineTranslation: [...new Set(providers.filter((p) => p.kind === 'mt').map((p) => p.name))],
        termbases: template.document.termbases,
        qa: this.settings.summarizeTemplate(template),
        usedBy: usage.get(template.id.toLowerCase()) ?? [],
        sizeBytes: template.sizeBytes,
        modifiedAt: template.modifiedAt,
      };
    });

    const unreadableTemplates = await this.templates.errors();
    return {
      access: this.bridge.kind,
      scannedAt: inventory.scannedAt,
      folders: [folder(inventory.root, inventory.entries), folder(settingsSnapshot.root, settingsSnapshot.entries)],
      reference: {
        projects: inventory.projects.length,
        workbooks: inventory.workbooks.length,
        bilingualFiles: inventory.bilingualFiles.length,
        reports: inventory.reports.length,
        packages: inventory.packages.length,
        skipped: [
          ...inventory.skipped.map((e) => ({ name: e.relativePath, reason: e.skippedReason ?? 'Not used' })),
          ...unreadableTemplates.map((e) => ({ name: e.path, reason: `Template could not be read: ${e.error}` })),
        ],
      },
      templates,
      fileTypeSettings: (await this.settings.fileTypeSettings()).map((r) => this.settings.toSummary(r)),
    };
  }

  async rescan(): Promise<DataSourceOverview> {
    this.references.clearCache();
    this.settingsFolder.clearCache();
    this.templates.clearCache();
    this.settings.clearCache();
    return this.getOverview();
  }
}
