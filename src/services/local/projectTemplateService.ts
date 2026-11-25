import { decodeText, extensionOf, stripExtension } from '../../data/text';
import { readTradosProject, type TradosProjectDocument } from '../../data/tradosProject';
import type { DataFolder } from './dataFolder';

/**
 * Trados Studio project templates (.sdltpl) found in "Settings & Templates".
 * The folder layout carries meaning: TEP / MTPE / PRF workflows, and "_old"
 * folders holding superseded versions.
 */

export interface ProjectTemplate {
  /** Template GUID; projects reference it as ProjectTemplateGuid. */
  id: string;
  name: string;
  path: string;
  relativePath: string;
  workflow: string;
  version?: number;
  archived: boolean;
  sizeBytes: number;
  modifiedAt: string;
  document: TradosProjectDocument;
}

export interface TemplateLoadError {
  path: string;
  error: string;
}

const WORKFLOWS: Record<string, string> = { tep: 'TEP', mtpe: 'MTPE', prf: 'Proofreading' };

export function workflowFromPath(relativePath: string): string {
  const first = relativePath.split(/[\\/]/)[0] ?? '';
  return relativePath.includes('\\') || relativePath.includes('/') ? (WORKFLOWS[first.toLowerCase()] ?? first) : 'General';
}

export class ProjectTemplateService {
  private loaded: Promise<{ templates: ProjectTemplate[]; errors: TemplateLoadError[] }> | null = null;

  constructor(private readonly folder: DataFolder) {}

  private load() {
    this.loaded ??= (async () => {
      const snapshot = await this.folder.scan();
      const files = snapshot.entries.filter((e) => extensionOf(e.name) === 'sdltpl');
      const templates: ProjectTemplate[] = [];
      const errors: TemplateLoadError[] = [];
      await Promise.all(
        files.map(async (entry) => {
          try {
            const document = await this.folder.load(entry.path, 'sdltpl', (bytes) => readTradosProject(decodeText(bytes)));
            const name = stripExtension(entry.name);
            const version = /_v(\d+)$/i.exec(name)?.[1];
            templates.push({
              id: document.guid,
              name,
              path: entry.path,
              relativePath: entry.relativePath,
              workflow: workflowFromPath(entry.relativePath),
              version: version ? Number(version) : undefined,
              archived: entry.relativePath.split(/[\\/]/).some((part) => /^_?old$|^archive/i.test(part)),
              sizeBytes: entry.sizeBytes,
              modifiedAt: entry.modifiedAt,
              document,
            });
          } catch (error) {
            errors.push({ path: entry.path, error: error instanceof Error ? error.message : String(error) });
          }
        }),
      );
      templates.sort((a, b) => Number(a.archived) - Number(b.archived) || a.workflow.localeCompare(b.workflow) || a.name.localeCompare(b.name));
      return { templates, errors };
    })();
    this.loaded.catch(() => {
      this.loaded = null;
    });
    return this.loaded;
  }

  async list(): Promise<ProjectTemplate[]> {
    return (await this.load()).templates;
  }

  async errors(): Promise<TemplateLoadError[]> {
    return (await this.load()).errors;
  }

  async findById(id: string | undefined): Promise<ProjectTemplate | undefined> {
    if (!id) return undefined;
    const lower = id.toLowerCase();
    return (await this.list()).find((t) => t.id.toLowerCase() === lower);
  }

  clearCache(): void {
    this.loaded = null;
  }
}
