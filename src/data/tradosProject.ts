import { attr, child, descendants, elements, parseXml, path, textContent, type XmlElement } from './xml';

/**
 * Read-only reader for Trados Studio project files (.sdlproj) and project
 * templates (.sdltpl). Both share the same structure: language directions,
 * translation providers, termbases and nested settings bundles.
 */

export interface SettingsGroup {
  id: string;
  settings: Map<string, XmlElement>;
}

export type SettingsBundle = Map<string, SettingsGroup>;

export interface TranslationProvider {
  uri: string;
  kind: 'tm' | 'mt' | 'other';
  name: string;
  server?: string;
  enabled: boolean;
}

export interface LanguageDirection {
  sourceLanguage: string;
  targetLanguage: string;
  settingsBundleGuid?: string;
  providers: TranslationProvider[];
}

export interface StatsCount {
  words: number;
  characters: number;
  segments: number;
  placeables: number;
  tags: number;
}

export interface FileVersion {
  versionNumber: number;
  fileName: string;
  /** Relative to the project folder, e.g. "km-KH\\file.xlsx.sdlxliff". */
  physicalPath: string;
  size: number;
  createdAt?: string;
  createdBy?: string;
  comment?: string;
}

export interface LanguageFile {
  guid: string;
  languageCode: string;
  settingsBundleGuid?: string;
  versions: FileVersion[];
  analysis?: { status?: string; total: StatsCount; new: StatsCount; exact: StatsCount; inContextExact: StatsCount; perfect: StatsCount; repetitions: StatsCount; locked: StatsCount; fuzzy: StatsCount[] };
  confirmation?: Record<string, StatsCount>;
}

export interface ProjectFileEntry {
  guid: string;
  name: string;
  role: string;
  filterDefinitionId?: string;
  languageFiles: LanguageFile[];
}

export interface ProjectTask {
  kind: 'automatic' | 'manual';
  name: string;
  status: string;
  createdAt?: string;
  completedAt?: string;
  createdBy?: string;
  assignedTo?: string;
}

export interface TradosProjectDocument {
  kind: 'project' | 'template';
  guid: string;
  templateGuid?: string;
  settingsBundleGuid?: string;
  owner?: string;
  /**
   * When the project was created: <GeneralProjectInfo CreatedAt>, the value of the SDK's ProjectInfo.CreatedAt (the
   * CreatedAt of the GeneralProjectInfoSettings group is copied from the project template).
   */
  createdAt?: string;
  languageDirections: LanguageDirection[];
  termbases: string[];
  termbaseServer?: string;
  bundles: Map<string, SettingsBundle>;
  files: ProjectFileEntry[];
  tasks: ProjectTask[];
  analysisBands: number[];
}

const TASK_NAMES: Record<string, string> = {
  'Sdl.ProjectApi.AutomaticTasks.Analysis': 'Analyze Files',
  'Sdl.ProjectApi.AutomaticTasks.Conversion': 'Convert to Translatable Format',
  'Sdl.ProjectApi.AutomaticTasks.PerfectMatch': 'Apply PerfectMatch',
  'Sdl.ProjectApi.AutomaticTasks.Scan': 'Scan Files',
  'Sdl.ProjectApi.AutomaticTasks.Split': 'Copy to Target Languages',
  'Sdl.ProjectApi.AutomaticTasks.Translate': 'Pre-translate Files',
  'Sdl.ProjectApi.AutomaticTasks.WordCount': 'Word Count',
  'Sdl.ProjectApi.AutomaticTasks.Verification': 'Verify Files',
  'Sdl.ProjectApi.AutomaticTasks.Finalize': 'Finalize',
  'Sdl.ProjectApi.AutomaticTasks.TranslationCount': 'Translation Count',
  'Sdl.ProjectApi.AutomaticTasks.UpdateMasterTm': 'Update Main Translation Memories',
  'Sdl.ProjectApi.AutomaticTasks.UpdateProjectTm': 'Update Project Translation Memories',
  'Sdl.ProjectApi.AutomaticTasks.GenerateTargetTranslation': 'Generate Target Translations',
};

/** Batch tasks ("Prepare without project TM", "Finalize") by their complex task template id. */
const BATCH_NAMES: Record<string, string> = {
  'Sdl.ProjectApi.AutomaticTask.Prepare.NoProjectTM': 'Prepare without project TM',
  'Sdl.ProjectApi.AutomaticTask.Prepare': 'Prepare',
  'Sdl.ProjectApi.AutomaticTask.Finalize': 'Finalize',
  'Sdl.ProjectApi.AutomaticTask.AnalyzeAndTranslate': 'Analyze and Pre-translate',
};

function count(element: XmlElement | undefined): StatsCount {
  const n = (name: string) => Number(attr(element, name) ?? 0) || 0;
  return { words: n('Words'), characters: n('Characters'), segments: n('Segments'), placeables: n('Placeables'), tags: n('Tags') };
}

/** Recognizes the translation provider URIs Trados stores in the cascade. */
export function describeProvider(uri: string, enabled = true): TranslationProvider {
  const query = (() => {
    try {
      const index = uri.indexOf('?');
      return new URLSearchParams(index >= 0 ? uri.slice(index + 1) : '');
    } catch {
      return new URLSearchParams();
    }
  })();
  if (/^sdltm\./i.test(uri)) {
    const tmName = query.get('tmName');
    const server = /^sdltm\.(https?:\/\/[^/?]+)/i.exec(uri)?.[1];
    const fileName = /([^\\/]+)\.sdltm$/i.exec(decodeURIComponent(uri))?.[1];
    return { uri, kind: 'tm', name: tmName ?? fileName ?? uri, server, enabled };
  }
  const scheme = /^([a-z0-9.+-]+):/i.exec(uri)?.[1] ?? 'provider';
  const client = query.get('client_name');
  const isMt = /mt|engine|translat|deepl|google|listprovider/i.test(scheme) || query.has('selectedengine');
  return { uri, kind: isMt ? 'mt' : 'other', name: client ? `${scheme} (${client})` : scheme, enabled };
}

function readBundles(root: XmlElement): Map<string, SettingsBundle> {
  const bundles = new Map<string, SettingsBundle>();
  for (const outer of elements(child(root, 'SettingsBundles'), 'SettingsBundle')) {
    const guid = attr(outer, 'Guid');
    if (!guid) continue;
    const bundle: SettingsBundle = new Map();
    for (const group of descendants(outer, 'SettingsGroup')) {
      const id = attr(group, 'Id');
      if (!id) continue;
      const settings = new Map<string, XmlElement>();
      for (const setting of elements(group, 'Setting')) {
        const settingId = attr(setting, 'Id');
        if (settingId) settings.set(settingId, setting);
      }
      bundle.set(id, { id, settings });
    }
    bundles.set(guid, bundle);
  }
  return bundles;
}

function readLanguageFile(element: XmlElement): LanguageFile {
  const versions = elements(child(element, 'FileVersions'), 'FileVersion').map((v) => ({
    versionNumber: Number(attr(v, 'VersionNumber') ?? 0),
    fileName: attr(v, 'FileName') ?? '',
    physicalPath: attr(v, 'PhysicalPath') ?? '',
    size: Number(attr(v, 'Size') ?? 0),
    createdAt: attr(v, 'CreatedAt'),
    createdBy: attr(v, 'CreatedBy'),
    comment: attr(v, 'Comment') || undefined,
  }));
  const analysis = child(element, 'AnalysisStatistics');
  const confirmation = child(element, 'ConfirmationStatistics');
  return {
    guid: attr(element, 'Guid') ?? '',
    languageCode: attr(element, 'LanguageCode') ?? '',
    settingsBundleGuid: attr(element, 'SettingsBundleGuid'),
    versions: versions.sort((a, b) => a.versionNumber - b.versionNumber),
    analysis: analysis
      ? {
          status: attr(analysis, 'AnalysisStatus'),
          total: count(child(analysis, 'Total')),
          new: count(child(analysis, 'New')),
          exact: count(child(analysis, 'Exact')),
          inContextExact: count(child(analysis, 'InContextExact')),
          perfect: count(child(analysis, 'Perfect')),
          repetitions: count(child(analysis, 'Repetitions')),
          locked: count(child(analysis, 'Locked')),
          fuzzy: elements(child(analysis, 'Fuzzy'), 'CountData').map(count),
        }
      : undefined,
    confirmation: confirmation ? Object.fromEntries(elements(confirmation).map((e) => [e.name, count(e)])) : undefined,
  };
}

function readTasks(root: XmlElement): ProjectTask[] {
  const tasks: ProjectTask[] = [];
  const container = child(root, 'Tasks');
  for (const task of elements(container, 'AutomaticTask')) {
    const ids = descendants(task, 'TaskTemplateId').map((t) => textContent(t).trim());
    const complex = attr(task, 'ComplexTaskTemplateId');
    const name =
      ids.length === 1
        ? (TASK_NAMES[ids[0]] ?? ids[0].replace(/^.*\./, ''))
        : complex
          ? (BATCH_NAMES[complex] ?? complex.replace(/^.*\.AutomaticTask\./, '').replace(/\./g, ' '))
          : 'Batch task';
    tasks.push({ kind: 'automatic', name, status: attr(task, 'Status') ?? '', createdAt: attr(task, 'CreatedAt'), completedAt: attr(task, 'CompletedAt'), createdBy: attr(task, 'CreatedBy') });
  }
  for (const task of elements(container, 'ManualTask')) {
    tasks.push({ kind: 'manual', name: attr(task, 'Name') ?? 'Manual task', status: attr(task, 'Status') ?? '', createdAt: attr(task, 'CreatedAt'), createdBy: attr(task, 'CreatedBy'), assignedTo: attr(task, 'AssignedTo') });
  }
  return tasks;
}

export function readTradosProject(xml: string): TradosProjectDocument {
  const root = parseXml(xml);
  const kind = root.name === 'ProjectTemplate' ? 'template' : 'project';
  if (root.name !== 'Project' && root.name !== 'ProjectTemplate') throw new Error(`Not a Trados project or template (root element <${root.name}>)`);

  const languageDirections = elements(child(root, 'LanguageDirections'), 'LanguageDirection').map((direction) => ({
    sourceLanguage: attr(direction, 'SourceLanguageCode') ?? '',
    targetLanguage: attr(direction, 'TargetLanguageCode') ?? '',
    settingsBundleGuid: attr(direction, 'SettingsBundleGuid'),
    providers: descendants(direction, 'MainTranslationProviderItem').map((p) => describeProvider(attr(p, 'Uri') ?? '', attr(p, 'Enabled') !== 'false')),
  }));

  const termbaseConfig = child(root, 'TermbaseConfiguration');
  const files = elements(child(root, 'ProjectFiles'), 'ProjectFile').map((file) => ({
    guid: attr(file, 'Guid') ?? '',
    name: attr(file, 'Name') ?? '',
    role: attr(file, 'Role') ?? '',
    filterDefinitionId: attr(file, 'FilterDefinitionId'),
    languageFiles: elements(child(file, 'LanguageFiles'), 'LanguageFile').map(readLanguageFile),
  }));

  return {
    kind,
    guid: attr(root, 'Guid') ?? '',
    templateGuid: attr(root, 'ProjectTemplateGuid'),
    settingsBundleGuid: attr(root, 'SettingsBundleGuid'),
    owner: attr(root, 'Owner'),
    createdAt: attr(child(root, 'GeneralProjectInfo'), 'CreatedAt'),
    languageDirections,
    // Each <Termbases> element is one termbase entry.
    termbases: elements(termbaseConfig, 'Termbases')
      .filter((t) => textContent(child(t, 'Enabled')).trim() !== 'false')
      .map((t) => textContent(child(t, 'Name')).trim())
      .filter(Boolean),
    termbaseServer: textContent(path(termbaseConfig, 'TermbaseServer', 'ServerConnectionUri')).trim() || undefined,
    bundles: readBundles(root),
    files,
    tasks: readTasks(root),
    analysisBands: descendants(root, 'AnalysisBand').map((b) => Number(attr(b, 'MinimumMatchValue') ?? 0)),
  };
}

// ------------------------------------------------------------ settings access

/** Settings group from the project/template bundle, overridden by the language direction bundle when given. */
export function settingsGroup(document: TradosProjectDocument, groupId: string, targetLanguage?: string): SettingsGroup | undefined {
  const projectGroup = document.settingsBundleGuid ? document.bundles.get(document.settingsBundleGuid)?.get(groupId) : undefined;
  const direction = targetLanguage ? document.languageDirections.find((d) => d.targetLanguage === targetLanguage) : undefined;
  const directionGroup = direction?.settingsBundleGuid ? document.bundles.get(direction.settingsBundleGuid)?.get(groupId) : undefined;
  if (!projectGroup && !directionGroup) return undefined;
  return { id: groupId, settings: new Map([...(projectGroup?.settings ?? []), ...(directionGroup?.settings ?? [])]) };
}

export function settingText(group: SettingsGroup | undefined, id: string): string | undefined {
  const setting = group?.settings.get(id);
  return setting ? textContent(setting).trim() : undefined;
}

export function settingBool(group: SettingsGroup | undefined, id: string): boolean | undefined {
  const text = settingText(group, id);
  return text === undefined ? undefined : text.toLowerCase() === 'true';
}

export function settingNumber(group: SettingsGroup | undefined, id: string): number | undefined {
  const text = settingText(group, id);
  const value = text === undefined || text === '' ? NaN : Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/** A setting whose value is a serialized object (e.g. a RegExRule), as an element. */
export function settingObject(group: SettingsGroup | undefined, id: string): XmlElement | undefined {
  return elements(group?.settings.get(id))[0];
}

/**
 * General project information (customer, due date) from the project bundle. Its CreatedAt is not here: the bundle's is
 * the template's; the project's is TradosProjectDocument.createdAt.
 */
export function generalInfo(document: TradosProjectDocument): { createdBy?: string; customerId?: string; description?: string; dueDate?: string } {
  const group = settingsGroup(document, 'GeneralProjectInfoSettings');
  const date = (id: string) => {
    const value = settingText(group, id);
    return value && !value.startsWith('9999') ? value : undefined;
  };
  return {
    createdBy: settingText(group, 'CreatedBy') || undefined,
    customerId: settingText(group, 'CustomerId') || undefined,
    description: settingText(group, 'Description') || undefined,
    dueDate: date('DueDate'),
  };
}
