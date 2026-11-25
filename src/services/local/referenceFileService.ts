import { readSdlXliff, type XliffDocument } from '../../data/sdlxliff';
import { decodeText, extensionOf } from '../../data/text';
import { readTradosProject, type TradosProjectDocument } from '../../data/tradosProject';
import { readTaskReport, type TaskReport } from '../../data/tradosSettings';
import { readXlsx, type XlsxWorkbook } from '../../data/xlsx';
import { ZipArchive } from '../../data/zip';
import { DataFolder } from './dataFolder';
import type { FileFingerprint, LocalFileBridge, LocalFileEntry, LocalRoot } from './fileBridge';

/**
 * Scans "Reference Files" and reads its contents read-only: Trados projects,
 * source workbooks, bilingual files, task reports and packages.
 */

export type ReferenceFileKind = 'project' | 'workbook' | 'bilingual' | 'report' | 'package' | 'skipped';

export interface ReferenceEntry extends LocalFileEntry {
  kind: ReferenceFileKind;
  skippedReason?: string;
}

export interface ReferenceInventory {
  root: LocalRoot;
  scannedAt: string;
  entries: ReferenceEntry[];
  projects: ReferenceEntry[];
  workbooks: ReferenceEntry[];
  bilingualFiles: ReferenceEntry[];
  reports: ReferenceEntry[];
  packages: ReferenceEntry[];
  skipped: ReferenceEntry[];
}

export interface PackageInfo {
  entries: number;
  bilingualFiles: number;
  projectFile?: string;
  createdAt?: string;
}

function classify(entry: LocalFileEntry): Pick<ReferenceEntry, 'kind' | 'skippedReason'> {
  const extension = extensionOf(entry.name);
  if (entry.name.startsWith('~$')) return { kind: 'skipped', skippedReason: 'Office lock file (the workbook is open in Excel)' };
  if (extension === 'sdlproj') return { kind: 'project' };
  if (extension === 'xlsx' || extension === 'xlsm') return { kind: 'workbook' };
  if (extension === 'xls') return { kind: 'skipped', skippedReason: 'Excel 97-2003 workbooks are not supported (save as .xlsx)' };
  if (extension === 'sdlxliff') return { kind: 'bilingual' };
  if (extension === 'xml' && /(^|[\\/])Reports[\\/]/i.test(entry.relativePath)) return { kind: 'report' };
  if (extension === 'sdlppx' || extension === 'sdlrpx') return { kind: 'package' };
  return { kind: 'skipped', skippedReason: 'Not a file type used by the QA' };
}

export class ReferenceFileService {
  readonly folder: DataFolder;

  constructor(bridge: LocalFileBridge) {
    this.folder = new DataFolder(bridge, 'reference');
  }

  async inventory(force = false): Promise<ReferenceInventory> {
    const snapshot = await this.folder.scan(force);
    const entries = snapshot.entries.map((entry) => ({ ...entry, ...classify(entry) }));
    const of = (kind: ReferenceFileKind) => entries.filter((e) => e.kind === kind);
    return {
      root: snapshot.root,
      scannedAt: snapshot.scannedAt,
      entries,
      projects: of('project'),
      workbooks: of('workbook'),
      bilingualFiles: of('bilingual'),
      reports: of('report'),
      packages: of('package'),
      skipped: of('skipped'),
    };
  }

  find(path: string): Promise<LocalFileEntry | undefined> {
    return this.folder.find(path);
  }

  readWorkbook(path: string): Promise<XlsxWorkbook> {
    return this.folder.load(path, 'xlsx', (bytes) => readXlsx(bytes));
  }

  readBilingualFile(path: string): Promise<XliffDocument> {
    return this.folder.load(path, 'sdlxliff', (bytes) => readSdlXliff(decodeText(bytes)));
  }

  readProjectFile(path: string): Promise<TradosProjectDocument> {
    return this.folder.load(path, 'sdlproj', (bytes) => readTradosProject(decodeText(bytes)));
  }

  readReport(path: string): Promise<TaskReport> {
    return this.folder.load(path, 'report', (bytes, entry) => readTaskReport(decodeText(bytes), entry?.modifiedAt));
  }

  readPackage(path: string): Promise<PackageInfo> {
    return this.folder.load(path, 'package', (bytes) => {
      const zip = ZipArchive.open(bytes);
      const dates = zip.entries.map((e) => e.modifiedAt?.getTime() ?? 0).filter((t) => t > 0);
      return {
        entries: zip.entries.length,
        bilingualFiles: zip.entries.filter((e) => /\.sdlxliff$/i.test(e.name)).length,
        projectFile: zip.entries.find((e) => /\.sdlproj$/i.test(e.name))?.name,
        createdAt: dates.length > 0 ? new Date(Math.max(...dates)).toISOString() : undefined,
      };
    });
  }

  fingerprint(paths: string[]): Promise<FileFingerprint[]> {
    return this.folder.fingerprint(paths);
  }

  /** The next read of this file reads it again (after Fidelis wrote it). */
  forget(path: string): void {
    this.folder.forget(path);
  }

  clearCache(): void {
    this.folder.clearCache();
  }
}
