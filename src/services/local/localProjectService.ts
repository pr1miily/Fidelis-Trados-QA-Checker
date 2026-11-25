import type {
  ConfirmationStatistics,
  ProjectAsset,
  ProjectFile,
  ProjectSummary,
  QaProfile,
  SegmentConfirmationLevel,
  SourceWorkbookInfo,
  TradosProject,
} from '../../models';
import type { SegmentText } from '../../data/sdlxliff';
import { baseName, dirName, joinPath, pathKey, stripExtension } from '../../data/text';
import { generalInfo, type TradosProjectDocument } from '../../data/tradosProject';
import type { BilingualExcelSettings } from '../../data/tradosSettings';
import { hashString } from '../../lib/ids';
import { countWords } from '../../qa/engine/text';
import type { ProjectService } from '../types';
import type { ProjectTemplate, ProjectTemplateService } from './projectTemplateService';
import type { ReferenceEntry, ReferenceFileService, ReferenceInventory } from './referenceFileService';
import { localStore } from './store';
import type { TradosSettingsService } from './tradosSettingsService';
import { analyzeWorkbook, workbookInfo } from './workbookLayout';

/**
 * Projects found in "Reference Files": every Trados project (.sdlproj) plus,
 * per folder, workbooks that do not belong to a project. Everything is read
 * from disk on open; nothing is written next to the files.
 */

const RECENT_KEY = 'lastOpened';
const LEVELS: SegmentConfirmationLevel[] = ['notTranslated', 'draft', 'translated', 'translationRejected', 'translationApproved', 'signOffRejected', 'signedOff'];

function emptyConfirmation(): ConfirmationStatistics {
  return Object.fromEntries(LEVELS.map((l) => [l, 0])) as ConfirmationStatistics;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

/** Segment text with inline tags replaced by spaces (for word counts). */
const withoutTags = (text: SegmentText) => text.tags.reduceRight((t, tag) => `${t.slice(0, tag.start)} ${t.slice(tag.end)}`, text.text);

const projectIdFor = (document: TradosProjectDocument) => `prj_${document.guid}`;
const workbookGroupId = (folder: string) => `wbk_${hashString(pathKey(folder)).toString(36)}`;
const isWorkbookName = (name: string) => /\.xls[xm]$/i.test(name);

/** Files read at once when a project is opened. */
const READS_AT_ONCE = 6;

/** Runs the reads, several at once. A read that fails is left to its caller, which reads it again and reports it. */
async function readAhead(reads: (() => Promise<unknown>)[]): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < reads.length) await reads[next++]().catch(() => undefined);
  };
  await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, reads.length) }, worker));
}

/** Client name from translation provider URIs (client_name=Acme, orgPath=/ACME/...). */
function clientFromProviders(documents: (TradosProjectDocument | undefined)[]): string | undefined {
  for (const document of documents) {
    for (const provider of document?.languageDirections.flatMap((d) => d.providers) ?? []) {
      try {
        const query = new URLSearchParams(provider.uri.slice(provider.uri.indexOf('?') + 1));
        const client = query.get('client_name');
        if (client) return client.trim();
      } catch {
        // not a URI with a query
      }
    }
  }
  for (const document of documents) {
    for (const provider of document?.languageDirections.flatMap((d) => d.providers) ?? []) {
      const org = /orgPath=%2F([^%&]+)/i.exec(provider.uri)?.[1];
      if (org) return decodeURIComponent(org);
    }
  }
  return undefined;
}

export interface WorkbookGroup {
  id: string;
  folder: string;
  name: string;
  workbooks: ReferenceEntry[];
}

export class LocalProjectService implements ProjectService {
  private readonly paths = new Map<string, string>();
  private lastOpened: Record<string, string> = localStore.read<Record<string, string>>(RECENT_KEY, {});

  constructor(
    private readonly references: ReferenceFileService,
    private readonly templates: ProjectTemplateService,
    private readonly settings: TradosSettingsService,
  ) {}

  // ------------------------------------------------------------ discovery

  /** Workbooks that no project references, grouped by folder. */
  async workbookGroups(inventory?: ReferenceInventory): Promise<WorkbookGroup[]> {
    const inv = inventory ?? (await this.references.inventory());
    const referenced = new Set<string>();
    for (const project of inv.projects) {
      try {
        const document = await this.references.readProjectFile(project.path);
        const folder = dirName(project.path);
        for (const version of document.files.flatMap((f) => f.languageFiles.flatMap((l) => l.versions))) referenced.add(pathKey(joinPath(folder, version.physicalPath)));
      } catch {
        // Unreadable project: its workbooks are offered on their own.
      }
    }
    const groups = new Map<string, WorkbookGroup>();
    for (const workbook of inv.workbooks) {
      if (referenced.has(pathKey(workbook.path))) continue;
      const folder = dirName(workbook.path);
      const id = workbookGroupId(folder);
      const relative = dirName(workbook.relativePath);
      const group = groups.get(id) ?? { id, folder, name: relative ? `${relative.replace(/[\\/]/g, ' / ')} (workbooks)` : 'Reference Files (workbooks)', workbooks: [] };
      group.workbooks.push(workbook);
      groups.set(id, group);
    }
    for (const group of groups.values()) this.paths.set(group.id, group.folder);
    return [...groups.values()];
  }

  async listRecentProjects(): Promise<ProjectSummary[]> {
    const inventory = await this.references.inventory();
    const summaries: ProjectSummary[] = [];
    for (const entry of inventory.projects) {
      try {
        const document = await this.references.readProjectFile(entry.path);
        const id = projectIdFor(document);
        this.paths.set(id, entry.path);
        const sourceLanguage = document.languageDirections[0]?.sourceLanguage ?? '';
        const targetFiles = document.files
          .filter((f) => f.role === 'Translatable')
          .flatMap((f) => f.languageFiles.filter((l) => l.languageCode.toLowerCase() !== sourceLanguage.toLowerCase()));
        summaries.push({
          id,
          name: stripExtension(entry.name),
          projectFilePath: entry.path,
          sourceLanguage,
          targetLanguages: unique(document.languageDirections.map((d) => d.targetLanguage)),
          customer: generalInfo(document).customerId ?? clientFromProviders([document]),
          totals: {
            fileCount: targetFiles.length,
            wordCount: targetFiles.reduce((sum, l) => sum + (l.analysis?.total.words ?? 0), 0),
            segmentCount: targetFiles.reduce((sum, l) => sum + (l.analysis?.total.segments ?? 0), 0),
          },
          lastOpenedAt: this.lastOpened[id] ?? entry.modifiedAt,
          neverOpened: !this.lastOpened[id],
          createdAt: document.createdAt,
        });
      } catch {
        // Listed as unreadable in Settings → Local data.
      }
    }
    for (const group of await this.workbookGroups(inventory)) {
      summaries.push({
        id: group.id,
        name: group.name,
        projectFilePath: group.folder,
        sourceLanguage: '',
        targetLanguages: [],
        totals: { fileCount: group.workbooks.length, wordCount: 0, segmentCount: 0 },
        lastOpenedAt: this.lastOpened[group.id] ?? group.workbooks.map((w) => w.modifiedAt).sort().at(-1) ?? new Date().toISOString(),
        neverOpened: !this.lastOpened[group.id],
      });
    }
    return summaries.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') || a.name.localeCompare(b.name));
  }

  // ---------------------------------------------------------------- open

  async openProject(projectFilePath: string): Promise<TradosProject> {
    const project = await this.load(projectFilePath.trim());
    this.lastOpened = { ...this.lastOpened, [project.id]: new Date().toISOString() };
    localStore.write(RECENT_KEY, this.lastOpened);
    return project;
  }

  async getProject(projectId: string): Promise<TradosProject> {
    let path = this.paths.get(projectId);
    if (!path) {
      await this.listRecentProjects();
      path = this.paths.get(projectId);
    }
    if (!path) throw new Error(`Project ${projectId} was not found in Reference Files.`);
    return this.load(path);
  }

  async removeRecentProject(projectId: string): Promise<void> {
    // Projects come from the folder; only the "last opened" time is forgotten.
    const next = { ...this.lastOpened };
    delete next[projectId];
    this.lastOpened = next;
    localStore.write(RECENT_KEY, this.lastOpened);
  }

  private async load(path: string): Promise<TradosProject> {
    if (/\.sdlproj$/i.test(path)) return this.loadTradosProject(path);
    const group = (await this.workbookGroups()).find((g) => pathKey(g.folder) === pathKey(path));
    if (group) return this.loadWorkbookGroup(group);
    throw new Error(`“${baseName(path)}” is not a Trados project (.sdlproj) or a folder of workbooks in Reference Files.`);
  }

  /** Project, its template and the Bilingual Excel settings used to read its workbooks. */
  async projectContext(projectFilePath: string): Promise<{ document?: TradosProjectDocument; template?: ProjectTemplate; excel?: BilingualExcelSettings }> {
    if (!/\.sdlproj$/i.test(projectFilePath)) return { excel: await this.settings.defaultBilingualExcel() };
    const document = await this.references.readProjectFile(projectFilePath);
    const template = await this.templates.findById(document.templateGuid);
    const target = document.languageDirections[0]?.targetLanguage;
    const excel = this.settings.bilingualExcel(document, target) ?? (template ? this.settings.bilingualExcel(template.document, target) : undefined) ?? (await this.settings.defaultBilingualExcel());
    return { document, template, excel };
  }

  private async readWorkbookInfo(path: string, excel: BilingualExcelSettings | undefined, warnings: string[]): Promise<SourceWorkbookInfo | undefined> {
    const entry = await this.references.find(path);
    if (!entry) {
      warnings.push(`Source workbook not found: ${baseName(path)}`);
      return undefined;
    }
    try {
      return workbookInfo(entry, await this.references.readWorkbook(path), excel);
    } catch (error) {
      warnings.push(`Could not read workbook ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  private async loadTradosProject(path: string): Promise<TradosProject> {
    const { document, template, excel } = await this.projectContext(path);
    if (!document) throw new Error('The project file could not be read.');
    const inventory = await this.references.inventory();
    const folder = dirName(path);
    const id = projectIdFor(document);
    this.paths.set(id, path);
    const sourceLanguage = document.languageDirections[0]?.sourceLanguage ?? '';
    const warnings: string[] = [];
    const files: ProjectFile[] = [];
    const translatable = document.files.filter((f) => f.role === 'Translatable');
    const inFolder = (e: ReferenceEntry) => pathKey(e.path).startsWith(`${pathKey(folder)}\\`);

    // Reading is nearly all of opening a project the first time, and each read waits on the disk or the drive: the
    // same files the steps below use, several at once. They find them read; a failure is reported by them, in order.
    await readAhead([
      ...translatable.flatMap((projectFile) => {
        const sourceFile = projectFile.languageFiles.find((l) => l.languageCode.toLowerCase() === sourceLanguage.toLowerCase());
        const original = sourceFile?.versions.find((v) => isWorkbookName(v.fileName));
        return [
          ...(original ? [() => this.references.readWorkbook(joinPath(folder, original.physicalPath))] : []),
          ...projectFile.languageFiles
            .filter((l) => l !== sourceFile)
            .flatMap((l) => {
              const latest = l.versions.filter((v) => /\.sdlxliff$/i.test(v.fileName)).at(-1);
              return latest ? [() => this.references.readBilingualFile(joinPath(folder, latest.physicalPath))] : [];
            }),
        ];
      }),
      ...inventory.reports.filter(inFolder).map((report) => () => this.references.readReport(report.path)),
      ...inventory.packages.filter(inFolder).map((pkg) => () => this.references.readPackage(pkg.path)),
    ]);

    for (const projectFile of translatable) {
      const sourceFile = projectFile.languageFiles.find((l) => l.languageCode.toLowerCase() === sourceLanguage.toLowerCase());
      const original = sourceFile?.versions.find((v) => isWorkbookName(v.fileName));
      const workbook = original ? await this.readWorkbookInfo(joinPath(folder, original.physicalPath), excel, warnings) : undefined;

      for (const languageFile of projectFile.languageFiles) {
        if (languageFile === sourceFile) continue;
        // Finished projects also record the generated target file (e.g. the translated .xlsx) as a
        // later version: QA reads the latest bilingual version, the native file is listed for reference.
        const latest = languageFile.versions.filter((v) => /\.sdlxliff$/i.test(v.fileName)).at(-1);
        const generated = languageFile.versions.filter((v) => isWorkbookName(v.fileName)).at(-1);
        if (!latest) {
          warnings.push(`${baseName(languageFile.versions.at(-1)?.fileName ?? projectFile.name)} (${languageFile.languageCode}) has no bilingual file version`);
          continue;
        }
        const bilingualPath = joinPath(folder, latest.physicalPath);
        const fileEntry = await this.references.find(bilingualPath);
        if (!fileEntry) {
          warnings.push(`Bilingual file not found: ${latest.physicalPath}`);
          continue;
        }
        const targetWorkbook = generated && generated.versionNumber > latest.versionNumber ? await this.readWorkbookInfo(joinPath(folder, generated.physicalPath), excel, warnings) : undefined;
        try {
          const xliff = await this.references.readBilingualFile(bilingualPath);
          const confirmation = emptyConfirmation();
          let locked = 0;
          let counted = 0;
          for (const segment of xliff.segments) {
            confirmation[segment.confirmation]++;
            if (segment.locked) locked++;
            counted += countWords(withoutTags(segment.source));
          }
          if (xliff.segments.length === 0) warnings.push(`${baseName(latest.fileName)} contains no translatable segments`);
          const analysed = languageFile.analysis?.status === 'Complete' ? languageFile.analysis.total.words : undefined;
          files.push({
            id: `f_${languageFile.guid}`,
            name: baseName(latest.fileName),
            path: bilingualPath,
            targetLanguage: languageFile.languageCode,
            wordCount: analysed ?? counted,
            wordCountSource: analysed !== undefined ? 'trados' : 'counted',
            segmentCount: xliff.segments.length,
            lockedSegments: locked,
            confirmation,
            lastModified: fileEntry.modifiedAt,
            sizeBytes: fileEntry.sizeBytes,
            fileType: projectFile.filterDefinitionId ?? xliff.fileTypeId,
            readMode: 'bilingual',
            sourceWorkbook: workbook,
            targetWorkbook,
          });
        } catch (error) {
          warnings.push(`Could not read ${latest.fileName}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }

    const assets: ProjectAsset[] = [];
    for (const report of inventory.reports.filter(inFolder)) {
      try {
        const info = await this.references.readReport(report.path);
        const words = info.totals ? ` · ${info.totals.total.words.toLocaleString('en-US')} words` : '';
        assets.push({ name: report.name, path: report.path, kind: 'report', sizeBytes: report.sizeBytes, createdAt: info.runAt ?? report.modifiedAt, detail: `${info.task} · ${info.files} file${info.files === 1 ? '' : 's'}${words}${info.language ? ` · ${info.language}` : ''}` });
      } catch {
        assets.push({ name: report.name, path: report.path, kind: 'report', sizeBytes: report.sizeBytes, createdAt: report.modifiedAt, detail: 'Report could not be read' });
      }
    }
    for (const pkg of inventory.packages.filter(inFolder)) {
      try {
        const info = await this.references.readPackage(pkg.path);
        assets.push({ name: pkg.name, path: pkg.path, kind: 'package', sizeBytes: pkg.sizeBytes, createdAt: info.createdAt ?? pkg.modifiedAt, detail: `Project package · ${info.bilingualFiles} bilingual files` });
      } catch {
        assets.push({ name: pkg.name, path: pkg.path, kind: 'package', sizeBytes: pkg.sizeBytes, createdAt: pkg.modifiedAt, detail: 'Package could not be read' });
      }
    }

    const info = generalInfo(document);
    const providers = document.languageDirections.flatMap((d) => d.providers).filter((p) => p.enabled);
    return {
      id,
      name: stripExtension(baseName(path)),
      projectFilePath: path,
      sourceLanguage,
      targetLanguages: unique(document.languageDirections.map((d) => d.targetLanguage)),
      customer: info.customerId ?? clientFromProviders([document, template?.document]),
      createdAt: document.createdAt,
      createdBy: document.owner,
      dueDate: info.dueDate,
      translationMemories: unique(providers.filter((p) => p.kind === 'tm').map((p) => (p.server ? `${p.name} (${p.server.replace(/^https?:\/\//, '')})` : p.name))),
      machineTranslation: unique(providers.filter((p) => p.kind === 'mt').map((p) => p.name)),
      termbases: document.termbases,
      files,
      template: template
        ? { id: template.id, name: template.name, path: template.path, workflow: template.workflow, found: true }
        : document.templateGuid
          ? { id: document.templateGuid, name: 'Not found in Settings & Templates', found: false }
          : undefined,
      qaProfileId: tradosProfileId(document),
      tasks: document.tasks.map((t) => ({ name: t.name, status: t.status, completedAt: t.completedAt, assignedTo: t.assignedTo })),
      assets: assets.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
      warnings,
    };
  }

  private async loadWorkbookGroup(group: WorkbookGroup): Promise<TradosProject> {
    const excel = await this.settings.defaultBilingualExcel();
    const warnings: string[] = [];
    const files: ProjectFile[] = [];
    let sourceLanguage = '';
    for (const entry of group.workbooks) {
      try {
        const workbook = await this.references.readWorkbook(entry.path);
        const layout = analyzeWorkbook(workbook, excel);
        if (!layout?.sourceColumn || layout.dataRows.length === 0) {
          warnings.push(`${entry.name}: no source text column found`);
          continue;
        }
        const pair = /#([a-z]{2,3}(?:-[A-Za-z0-9]{2,8})+)_([a-z]{2,3}(?:-[A-Za-z0-9]{2,8})+)#/.exec(entry.name);
        sourceLanguage ||= layout.sourceLanguage ?? pair?.[1] ?? '';
        const targetLanguage = layout.targetLanguage ?? pair?.[2] ?? 'und';
        const confirmation = emptyConfirmation();
        let words = 0;
        for (const row of layout.dataRows) {
          const translated = Boolean(layout.targetColumn && row.cells.get(layout.targetColumn)?.trim());
          confirmation[translated ? 'draft' : 'notTranslated']++;
          words += countWords(row.cells.get(layout.sourceColumn) ?? '');
        }
        files.push({
          id: `f_${hashString(pathKey(entry.path)).toString(36)}`,
          name: entry.name,
          path: entry.path,
          targetLanguage,
          wordCount: words,
          wordCountSource: 'counted',
          segmentCount: layout.dataRows.length,
          lockedSegments: 0,
          confirmation,
          lastModified: entry.modifiedAt,
          sizeBytes: entry.sizeBytes,
          fileType: 'Excel workbook (read directly)',
          readMode: 'workbook',
          sourceWorkbook: workbookInfo(entry, workbook, excel),
        });
      } catch (error) {
        warnings.push(`Could not read ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const oldest = group.workbooks.map((w) => w.createdAt ?? w.modifiedAt).sort()[0];
    return {
      id: group.id,
      name: group.name,
      projectFilePath: group.folder,
      sourceLanguage,
      targetLanguages: unique(files.map((f) => f.targetLanguage)),
      createdAt: oldest ?? new Date().toISOString(),
      translationMemories: [],
      termbases: [],
      files,
      warnings,
    };
  }

  // ------------------------------------------------------------- profiles

  /** One read-only QA profile per Trados project, built from its own QA settings. */
  async tradosProfiles(): Promise<QaProfile[]> {
    const inventory = await this.references.inventory();
    const profiles: QaProfile[] = [];
    for (const entry of inventory.projects) {
      try {
        const { document, template } = await this.projectContext(entry.path);
        if (!document) continue;
        const name = stripExtension(entry.name);
        const { mapping, origin } = this.settings.qaMapping(document, template, `trados-${document.guid.slice(0, 8)}`);
        const highlights = mapping.summary.highlights.length > 0 ? `: ${mapping.summary.highlights.join(', ')}` : '';
        const description =
          origin === 'project'
            ? `QA settings stored in ${entry.name}${template ? ` (from template ${template.name})` : ''}${highlights}.`
            : origin === 'template'
              ? `${entry.name} has no QA settings of its own; they come from template ${template?.name}${highlights}.`
              : `${entry.name}${template ? ` and template ${template.name}` : ''} contain no Trados QA Checker settings, so Fidelis's default checks apply.`;
        profiles.push({
          id: tradosProfileId(document),
          name: `${name} · Trados QA settings`,
          description,
          builtIn: true,
          createdAt: document.createdAt ?? entry.modifiedAt,
          updatedAt: entry.modifiedAt,
          configuration: mapping.configuration,
        });
      } catch {
        // Unreadable project: no profile.
      }
    }
    return profiles;
  }
}

export function tradosProfileId(document: TradosProjectDocument): string {
  return `trados-${document.guid}`;
}
