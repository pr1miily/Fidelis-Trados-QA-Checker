import type { TradosProject } from '../../models';
import type { TerminologyLookup } from '../../qa/engine/terminology';
import type { TmLookup } from '../../qa/engine/translationMemory';
import type { AppEvents, AppServices, DocumentService, PlatformService, ProjectService } from '../types';
import { DataFolder } from './dataFolder';
import { SavedDocumentService } from './documentService';
import { LocalDataSourceService } from './dataSourceService';
import type { LocalFileBridge } from './fileBridge';
import { LocalProjectService } from './localProjectService';
import { LocalQaEngine } from './localQaEngine';
import { LocalAiService, LocalIgnoreRuleService, LocalProfileService, LocalReportService, LocalResultsRepository, LocalSettingsService } from './localStores';
import { ProjectTemplateService } from './projectTemplateService';
import { QaDataService } from './qaDataService';
import { ReferenceFileService } from './referenceFileService';
import { TradosSettingsService } from './tradosSettingsService';
import { ProviderAiService } from '../ai/aiService';

export interface LocalServiceOptions {
  origin?: AppServices['origin'];
  /** Replaces the project service (the Trados plugin restricts it to the active project). */
  wrapProjects?: (projects: LocalProjectService, references: ReferenceFileService) => ProjectService;
  /** Replaces the document service (the Trados plugin reads open Editor documents and edits them). */
  wrapDocuments?: (saved: SavedDocumentService) => DocumentService;
  /** Checked before every QA run starts; throwing refuses the run. */
  preflight?: (project: TradosProject) => Promise<void>;
  /** Termbase search for the termbase check (inside Trados). */
  terminology?: TerminologyLookup;
  /** TM search for the TM consistency check (inside Trados). */
  tm?: TmLookup;
  events?: AppEvents;
  /** A Bilingual Excel workbook converted to SDLXLIFF by Trados with the project's file type settings (inside Trados). */
  convertWorkbook?: (project: TradosProject, workbook: Uint8Array, targetLanguage: string) => Promise<string>;
}

/**
 * Live services on real files:
 *
 *   project files ──► ReferenceFileService ──► LocalProjectService (projects, files, workbooks)
 *                                  │                        │
 *   templates ──► ProjectTemplateService / TradosSettingsService (templates, QA settings)
 *                                  │                        │
 *                                  └──► QaDataService ──► LocalQaEngine ──► results / reports
 *
 * The bridge decides where the files come from: "Reference Files" and "Settings &
 * Templates" (browser preview) or the project open in Trados Studio
 * (plugin). Every file is opened read-only; app data (history, review state,
 * profiles) is kept in the app's own storage.
 */
export function createLocalServices(platform: PlatformService, bridge: LocalFileBridge, options: LocalServiceOptions = {}): AppServices {
  const references = new ReferenceFileService(bridge);
  const settingsFolder = new DataFolder(bridge, 'settings');
  const templates = new ProjectTemplateService(settingsFolder);
  const tradosSettings = new TradosSettingsService(settingsFolder);
  const localProjects = new LocalProjectService(references, templates, tradosSettings);
  const data = new QaDataService(references, localProjects);
  const results = new LocalResultsRepository();
  // The host (Trados plug-in) holds the API key; a browser preview cannot send AI requests.
  const ai = platform.ai ? new ProviderAiService(platform.ai) : new LocalAiService();

  const engine = new LocalQaEngine({
    data,
    references,
    preflight: options.preflight,
    terminology: options.terminology,
    tm: options.tm,
    ai,
    nextRunNumber: (projectId) => results.allRuns().filter((r) => r.projectId === projectId).reduce((max, r) => Math.max(max, r.number), 0) + 1,
  });

  const settings = new LocalSettingsService(() => results.issueStore.clear());
  const savedDocuments = new SavedDocumentService(data);
  const dataSource = new LocalDataSourceService(bridge, references, settingsFolder, templates, tradosSettings);

  return {
    mode: 'live',
    origin: options.origin ?? 'files',
    dataSource,
    events: options.events,
    projects: options.wrapProjects ? options.wrapProjects(localProjects, references) : localProjects,
    engine,
    documents: options.wrapDocuments ? options.wrapDocuments(savedDocuments) : savedDocuments,
    results,
    profiles: new LocalProfileService(localProjects),
    ignoreRules: new LocalIgnoreRuleService(),
    ai,
    reports: new LocalReportService(results, platform),
    settings,
    platform,
    fingerprints: (paths) => references.fingerprint(paths),
    external: {
      input: (project, file, bilingual, workbook) => data.externalInput(project, file, bilingual, workbook),
      bilingualExcel: async (project) => (await localProjects.projectContext(project.projectFilePath)).excel,
      convertWorkbook: options.convertWorkbook,
    },
  };
}
