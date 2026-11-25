import type { ProjectFile, ProjectResource, ProjectSummary, ProjectTotals, SegmentConfirmationLevel, TradosProject } from '../../models';
import { CONFIRMATION } from '../../data/sdlxliff';
import { baseName, pathKey } from '../../data/text';
import { tokensText } from '../../qa/segmentEditing';
import { bytesToBase64 } from '../../lib/printToPdf';
import { createLocalServices } from '../local';
import type { SavedDocumentService } from '../local/documentService';
import type { LocalFileBridge } from '../local/fileBridge';
import type { LocalProjectService } from '../local/localProjectService';
import type { ReferenceFileService } from '../local/referenceFileService';
import type { AppServices, DocumentSegment, DocumentSegments, DocumentService, HostStatus, PlatformService, ProjectService } from '../types';
import { tradosBatchTasks, tradosTermbases, tradosTerminology, tradosTranslationMemories, tradosTranslationMemory } from './tasks';
import { TradosUnavailableError, type TradosHostApi, type TradosLiveSegment, type TradosProjectListEntry, type TradosProjectSnapshot, type TagInsert, type TrackedChangeDecision } from './types';

/**
 * Services inside Trados Studio: the same live services as the browser preview, fed by the plugin
 * bridge. The project list is every project Trados knows (ProjectsController.GetAllProjects);
 * the project selected in Fidelis is read from its own folder, read-only. Segments of files
 * open in the Trados Editor come from the Editor document, and edits go back into it.
 */

/** Trados ids without Fidelis's prefixes (prj_ for projects, f_ for files). */
const tradosId = (id: string) => id.replace(/^(prj|f)_/, '');

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Which project's folder the live services read; set when a project is opened in Fidelis. */
export interface ProjectSelection {
  projectId: string | null;
}

export function tradosFileBridge(host: TradosHostApi, selection: ProjectSelection): LocalFileBridge {
  return {
    kind: 'trados',
    roots: () => host.getRoots(selection.projectId),
    list: (rootId) => host.listFolder(rootId, selection.projectId),
    read: async (path) => base64ToBytes(await host.readFile(path, selection.projectId)),
    fingerprint: (paths) => host.fingerprint(paths, selection.projectId),
  };
}

function toResource(resource: TradosProjectSnapshot['resources'][number]): ProjectResource {
  return {
    kind: resource.kind,
    location: resource.location,
    name: resource.name,
    scope: resource.scope,
    enabled: resource.enabled,
    availability: resource.availability,
    usedByQa: resource.usedByQa,
    note: resource.note,
    uri: resource.uri,
    path: resource.path,
    server: resource.server ?? undefined,
  };
}

/** Adds what only Trados knows (Editor state, resources, project status) to the project read from disk. */
export function mergeSnapshot(project: TradosProject, snapshot: TradosProjectSnapshot): TradosProject {
  const warnings = [...(project.warnings ?? [])];
  const byId = new Map(snapshot.files.map((f) => [f.id.toLowerCase(), f]));
  const files = project.files.map((file) => {
    const match = byId.get(tradosId(file.id).toLowerCase());
    if (!match) return file;
    if (match.bilingualPath && pathKey(match.bilingualPath) !== pathKey(file.path)) {
      warnings.push(`${file.name}: Trados points to ${baseName(match.bilingualPath)}, Fidelis reads ${baseName(file.path)}`);
    }
    const editorState: ProjectFile['editorState'] = match.unsavedChanges ? 'unsaved' : match.openInEditor ? 'open' : undefined;
    return { ...file, editorState };
  });
  const known = new Set(files.map((f) => tradosId(f.id).toLowerCase()));
  for (const file of snapshot.files) {
    if (file.role === 'Translatable' && !known.has(file.id.toLowerCase())) {
      warnings.push(`${file.name} (${file.language}) is in the Trados project but ${file.bilingualFileExists ? 'its bilingual file could not be read' : 'its bilingual file was not found on this computer'}`);
    }
  }
  return {
    ...project,
    id: `prj_${snapshot.id}`,
    name: snapshot.name,
    sourceLanguage: snapshot.sourceLanguage || project.sourceLanguage,
    targetLanguages: snapshot.targetLanguages.length > 0 ? snapshot.targetLanguages : project.targetLanguages,
    createdAt: snapshot.createdAt ?? project.createdAt,
    createdBy: snapshot.createdBy ?? project.createdBy,
    projectType: snapshot.projectType,
    dueDate: snapshot.dueDate ?? project.dueDate,
    files,
    warnings: [...new Set(warnings)],
    source: 'trados',
    status: snapshot.status,
    resources: snapshot.resources.map(toResource),
  };
}

export function toSummary(entry: TradosProjectListEntry, totals: ProjectTotals | undefined): ProjectSummary {
  return {
    id: entry.id ? `prj_${entry.id}` : `prj_unreadable_${pathKey(entry.projectFilePath)}`,
    name: entry.name,
    projectFilePath: entry.projectFilePath,
    sourceLanguage: entry.sourceLanguage ?? '',
    targetLanguages: entry.targetLanguages ?? [],
    totals,
    // Trados' ProjectInfo.CreatedAt; Fidelis does not know when a project was last opened in Trados.
    createdAt: entry.createdAt,
    currentInTrados: entry.isCurrent,
    error: entry.error,
  };
}

/** Every project in Trados Studio; the one opened in Fidelis is read from its folder. */
export class TradosProjectService implements ProjectService {
  private entries: TradosProjectListEntry[] = [];
  private currentProjectId: string | null = null;
  /** Totals of projects read in this session (Trados lists projects without their files). */
  private readonly totals = new Map<string, ProjectTotals>();

  constructor(
    private readonly host: TradosHostApi,
    private readonly local: LocalProjectService,
    private readonly references: ReferenceFileService,
    private readonly selection: ProjectSelection,
  ) {}

  async listing(): Promise<{ entries: TradosProjectListEntry[]; currentProjectId: string | null }> {
    const result = await this.host.listProjects();
    if (result.status === 'unavailable') throw new TradosUnavailableError(result.message);
    this.entries = result.projects;
    this.currentProjectId = result.currentProjectId;
    return { entries: this.entries, currentProjectId: this.currentProjectId };
  }

  /** The project is in the Trados list (last listing). */
  isListed(projectId: string): boolean {
    return this.entries.some((e) => e.id && `prj_${e.id}`.toLowerCase() === projectId.toLowerCase());
  }

  async listRecentProjects(): Promise<ProjectSummary[]> {
    const { entries } = await this.listing();
    return entries.map((e) => toSummary(e, e.id ? this.totals.get(`prj_${e.id}`) : undefined)).sort((a, b) => a.name.localeCompare(b.name));
  }

  async openProject(projectFilePath: string): Promise<TradosProject> {
    const find = () => this.entries.find((e) => pathKey(e.projectFilePath) === pathKey(projectFilePath));
    const entry = find() ?? ((await this.listing()), find());
    if (!entry) throw new Error(`“${baseName(projectFilePath)}” is not in the Trados Studio project list.`);
    if (!entry.id) throw new Error(`Trados Studio could not read “${entry.name}”: ${entry.error ?? 'unknown error'}`);
    return this.load(entry.id);
  }

  async getProject(projectId: string): Promise<TradosProject> {
    return this.load(tradosId(projectId));
  }

  /** Reads the project as it is saved now: files saved since the last read are re-read, unchanged files come from the cache. */
  private async load(id: string): Promise<TradosProject> {
    const snapshot = await this.host.getProject(id);
    if (this.selection.projectId !== snapshot.id) {
      this.selection.projectId = snapshot.id;
      this.references.clearCache();
    }
    await this.references.inventory(true);
    const project = mergeSnapshot(await this.local.openProject(snapshot.projectFilePath), snapshot);
    this.totals.set(project.id, {
      fileCount: project.files.length,
      wordCount: project.files.reduce((sum, f) => sum + f.wordCount, 0),
      segmentCount: project.files.reduce((sum, f) => sum + f.segmentCount, 0),
    });
    return project;
  }

  async removeRecentProject(): Promise<void> {
    // The list is Trados Studio's project list.
  }
}

const segmentKey = (s: { paragraphUnitId: string; id: string }) => `${s.paragraphUnitId}\u0001${s.id}`;

export function fromLive(segment: TradosLiveSegment, savedTarget: string | undefined, inEditor: boolean): DocumentSegment {
  return {
    paragraphUnitId: segment.paragraphUnitId,
    id: segment.segmentId,
    source: tokensText(segment.source),
    target: tokensText(segment.target),
    confirmation: CONFIRMATION[segment.confirmation] ?? 'notTranslated',
    locked: segment.locked,
    savedTarget,
    modified: segment.modified,
    trados: { tokens: segment.target, sourceTokens: segment.source, signature: segment.signature, editable: segment.editable, reason: segment.notEditable ?? undefined, inEditor, changes: segment.changes, review: segment.review },
  };
}

/**
 * Segments of a file: from the document open in the Trados Editor when there is one (unsaved
 * edits included), otherwise from the bilingual file read with Trados' file type framework.
 * Edits go into the open Editor document (saved with Save), or straight into the file when it
 * is not open in the Editor (BilingualFiles.cs: verified, previous version backed up).
 */
/** Trados' own name of a status (ConfirmationLevel), e.g. Translated. */
function tradosLevel(confirmation: SegmentConfirmationLevel): string | undefined {
  return Object.keys(CONFIRMATION).find((name) => CONFIRMATION[name] === confirmation);
}

export class TradosDocumentService implements DocumentService {
  readonly canEdit = true;

  constructor(
    private readonly host: TradosHostApi,
    private readonly saved: SavedDocumentService,
  ) {}

  /** Read from the saved bilingual file and the source workbook; the dialog adds the open document's translations. */
  getExcelCell(project: TradosProject, file: ProjectFile, paragraphUnitId: string) {
    return this.saved.getExcelCell(project, file, paragraphUnitId);
  }

  async getSegments(project: TradosProject, file: ProjectFile): Promise<DocumentSegments> {
    const saved = await this.saved.getSegments(project, file);
    const savedTargets = new Map(saved.segments.map((s) => [segmentKey(s), s.savedTarget]));
    const savedTarget = (s: TradosLiveSegment) => savedTargets.get(segmentKey({ paragraphUnitId: s.paragraphUnitId, id: s.segmentId }));
    const live = await this.host.getDocumentSegments(tradosId(project.id), tradosId(file.id));
    if (!live.open) {
      const fromFile = await this.host.getFileSegments(tradosId(project.id), tradosId(file.id));
      return { origin: 'file', isDirty: false, segments: fromFile.segments.map((s) => fromLive(s, savedTarget(s), false)) };
    }
    // A document can hold several files; keep the paragraph units of this file.
    const units = new Set(saved.segments.map((s) => s.paragraphUnitId));
    const segments = live.segments.filter((s) => units.size === 0 || units.has(s.paragraphUnitId)).map((s) => fromLive(s, savedTarget(s), true));
    return { origin: 'live', isDirty: live.isDirty, segments };
  }

  async updateSegment(project: TradosProject, file: ProjectFile, segment: DocumentSegment, texts: string[], confirmation: SegmentConfirmationLevel, inserts?: TagInsert[], removes?: number[]) {
    if (!segment.trados) throw new Error('This segment cannot be edited.');
    const request = { projectId: tradosId(project.id), fileId: tradosId(file.id), paragraphUnitId: segment.paragraphUnitId, segmentId: segment.id, expected: segment.trados.signature, texts, ...(inserts?.length ? { inserts } : {}), ...(removes?.length ? { removes } : {}), confirmation: tradosLevel(confirmation) };
    if (segment.trados.inEditor) {
      const result = await this.host.updateSegment(request);
      return { segment: fromLive(result.segment, segment.savedTarget, true), isDirty: result.isDirty };
    }
    const { projectId, fileId, ...edit } = request;
    const result = await this.host.editFile({ projectId, fileId, edits: [edit] });
    // Written to the file: the saved target is now the edited one.
    const written = fromLive(result.segments[0], undefined, false);
    return { segment: { ...written, savedTarget: written.target }, isDirty: false, backup: result.backup };
  }

  async reviewChanges(project: TradosProject, file: ProjectFile, segment: DocumentSegment, decisions: TrackedChangeDecision[]) {
    if (!segment.trados) throw new Error('This segment cannot be reviewed here.');
    const request = { projectId: tradosId(project.id), fileId: tradosId(file.id), paragraphUnitId: segment.paragraphUnitId, segmentId: segment.id, expected: segment.trados.signature, decisions };
    if (segment.trados.inEditor) {
      const result = await this.host.reviewChanges(request);
      return { segment: fromLive(result.segment, segment.savedTarget, true), isDirty: result.isDirty };
    }
    const { projectId, fileId, ...edit } = request;
    const result = await this.host.editFile({ projectId, fileId, edits: [edit] });
    // Written to the file: the saved target is now the reviewed one.
    const written = fromLive(result.segments[0], undefined, false);
    return { segment: { ...written, savedTarget: written.target }, isDirty: false, backup: result.backup };
  }

  async updateSegments(project: TradosProject, file: ProjectFile, edits: { segment: DocumentSegment; texts: string[]; confirmation: SegmentConfirmationLevel }[]) {
    if (edits.some((e) => !e.segment.trados)) throw new Error('This segment cannot be edited.');
    if (edits.some((e) => e.segment.trados?.inEditor)) {
      const segments: DocumentSegment[] = [];
      let isDirty = false;
      for (const e of edits) {
        const result = await this.updateSegment(project, file, e.segment, e.texts, e.confirmation);
        segments.push(result.segment);
        isDirty = result.isDirty;
      }
      return { segments, isDirty };
    }
    const result = await this.host.editFile({
      projectId: tradosId(project.id),
      fileId: tradosId(file.id),
      edits: edits.map((e) => ({ paragraphUnitId: e.segment.paragraphUnitId, segmentId: e.segment.id, expected: e.segment.trados!.signature, texts: e.texts, confirmation: tradosLevel(e.confirmation) })),
    });
    // Written to the file: the saved target is now the edited one.
    const segments = result.segments.map((s) => {
      const written = fromLive(s, undefined, false);
      return { ...written, savedTarget: written.target };
    });
    return { segments, isDirty: false, backup: result.backup };
  }

  async setStatus(project: TradosProject, file: ProjectFile, segments: DocumentSegment[], confirmation: SegmentConfirmationLevel) {
    const projectId = tradosId(project.id);
    const fileId = tradosId(file.id);
    // No texts: Trados changes only the status.
    const edits = segments.map((s) => ({ paragraphUnitId: s.paragraphUnitId, segmentId: s.id, expected: s.trados?.signature ?? '', confirmation: tradosLevel(confirmation) }));
    if (segments.some((s) => s.trados?.inEditor)) {
      let isDirty = false;
      for (const e of edits) isDirty = (await this.host.updateSegment({ projectId, fileId, ...e })).isDirty;
      return { isDirty };
    }
    const result = await this.host.editFile({ projectId, fileId, edits });
    return { isDirty: false, backup: result.backup };
  }

  saveDocument(project: TradosProject, file: ProjectFile) {
    return this.host.saveDocument(tradosId(project.id), tradosId(file.id));
  }

  async openInEditor(project: TradosProject, file: ProjectFile, segment?: { paragraphUnitId: string; id: string }) {
    const result = await this.host.openInEditor(tradosId(project.id), tradosId(file.id), segment?.paragraphUnitId, segment?.id);
    return { positioned: result.positioned };
  }
}

export function createTradosServices(platform: PlatformService, host: TradosHostApi): AppServices {
  const selection: ProjectSelection = { projectId: null };
  let projects: TradosProjectService | null = null;
  const hostStatus = async (): Promise<HostStatus> => {
    try {
      const { currentProjectId } = await projects!.listing();
      return { state: 'ready', currentProjectId: currentProjectId ? `prj_${currentProjectId}` : null };
    } catch (error) {
      if (error instanceof TradosUnavailableError) return { state: 'unavailable', message: error.message };
      throw error;
    }
  };
  const terminology = tradosTerminology(host);
  const tm = tradosTranslationMemory(host);
  const services = createLocalServices(platform, tradosFileBridge(host, selection), {
    origin: 'trados',
    wrapProjects: (local, references) => (projects = new TradosProjectService(host, local, references, selection)),
    wrapDocuments: (saved) => new TradosDocumentService(host, saved),
    // Enforced where the run executes, not only in the UI.
    preflight: async (project) => {
      const status = await hostStatus();
      if (status.state !== 'ready') throw new Error(`QA run refused: Trados Studio is not available (${status.message ?? 'no answer'}).`);
      if (!projects!.isListed(project.id)) throw new Error(`QA run refused: “${project.name}” is no longer in the Trados Studio project list.`);
    },
    terminology,
    tm,
    events: { subscribe: (listener) => host.onEvent(listener) },
    // External workbooks: Trados' Bilingual Excel file type, with the file type settings of the project lending its configuration.
    convertWorkbook: async (project, workbook, targetLanguage) => (await host.convertExternalWorkbook({ projectId: tradosId(project.id), base64: bytesToBase64(workbook), targetLanguage })).sdlxliff,
  });
  services.hostStatus = hostStatus;
  services.batchTasks = tradosBatchTasks(host);
  // The Translation screen's TM and Termbase panels use the same read-only lookups as the QA checks.
  services.lookups = { tm, terminology };
  services.termbases = tradosTermbases(host);
  services.translationMemories = tradosTranslationMemories(host);
  return services;
}
