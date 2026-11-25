import type { ProjectSummary, TradosProject } from '../../models';
import type { ProjectService } from '../types';
import { buildProject, PROJECT_SPECS, synthesizeSpec, type ProjectSpec } from './data/projectCatalog';
import { latency, storage } from './storage';

interface RecentEntry {
  id: string;
  projectFilePath: string;
  lastOpenedAt: string;
}

const RECENT_KEY = 'recentProjects';

/** MOCK ONLY. Serves the fictional project catalog; no .sdlproj is parsed. */
export class MockProjectService implements ProjectService {
  private recent: RecentEntry[];
  private readonly synthesized = new Map<string, ProjectSpec>();

  constructor(private readonly seedTime: number) {
    this.recent = storage.read<RecentEntry[]>(RECENT_KEY, []);
    for (const entry of this.recent) {
      if (!PROJECT_SPECS.some((s) => s.id === entry.id)) {
        const spec = synthesizeSpec(entry.projectFilePath);
        this.synthesized.set(spec.id, spec);
      }
    }
  }

  /** Initial recent list for a fresh install. */
  static seedRecent(seedTime: number): void {
    const entries: RecentEntry[] = PROJECT_SPECS.map((spec) => ({
      id: spec.id,
      projectFilePath: `${spec.folder}\\${spec.name}.sdlproj`,
      lastOpenedAt: new Date(seedTime - spec.openedHoursAgo * 3_600_000).toISOString(),
    }));
    storage.write(RECENT_KEY, entries);
  }

  private specFor(projectId: string): ProjectSpec | undefined {
    return PROJECT_SPECS.find((s) => s.id === projectId) ?? this.synthesized.get(projectId);
  }

  /** Synchronous lookup used by the mock results store to regenerate findings. */
  resolveProject(projectId: string, projectFilePath: string): TradosProject {
    let spec = this.specFor(projectId);
    if (!spec) {
      spec = synthesizeSpec(projectFilePath);
      this.synthesized.set(spec.id, spec);
    }
    return buildProject(spec, this.seedTime);
  }

  async listRecentProjects(): Promise<ProjectSummary[]> {
    await latency(40, 90);
    return this.recent
      .map((entry): ProjectSummary | null => {
        const spec = this.specFor(entry.id);
        if (!spec) return null;
        const project = buildProject(spec, this.seedTime);
        return {
          id: project.id,
          name: project.name,
          projectFilePath: project.projectFilePath,
          sourceLanguage: project.sourceLanguage,
          targetLanguages: project.targetLanguages,
          customer: project.customer,
          totals: {
            fileCount: project.files.length,
            wordCount: project.files.reduce((sum, f) => sum + f.wordCount, 0),
            segmentCount: project.files.reduce((sum, f) => sum + f.segmentCount, 0),
          },
          lastOpenedAt: entry.lastOpenedAt,
          createdAt: project.createdAt,
        };
      })
      .filter((p): p is ProjectSummary => p !== null)
      .sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''));
  }

  async openProject(projectFilePath: string): Promise<TradosProject> {
    await latency(250, 500);
    const normalized = projectFilePath.trim().toLowerCase();
    let spec = PROJECT_SPECS.find((s) => `${s.folder}\\${s.name}.sdlproj`.toLowerCase() === normalized);
    if (!spec) {
      spec = synthesizeSpec(projectFilePath.trim());
      this.synthesized.set(spec.id, spec);
    }
    const project = buildProject(spec, this.seedTime);
    this.recent = [
      { id: project.id, projectFilePath: project.projectFilePath, lastOpenedAt: new Date().toISOString() },
      ...this.recent.filter((r) => r.id !== project.id),
    ].slice(0, 20);
    storage.write(RECENT_KEY, this.recent);
    return project;
  }

  async getProject(projectId: string): Promise<TradosProject> {
    await latency(80, 160);
    const spec = this.specFor(projectId);
    if (!spec) throw new Error(`Project ${projectId} was not found.`);
    return buildProject(spec, this.seedTime);
  }

  async removeRecentProject(projectId: string): Promise<void> {
    await latency(30, 60);
    this.recent = this.recent.filter((r) => r.id !== projectId);
    storage.write(RECENT_KEY, this.recent);
  }
}
