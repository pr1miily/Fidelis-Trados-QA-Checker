import { pathKey } from '../../data/text';
import type { DataFolderId, FileFingerprint, LocalFileBridge, LocalFileEntry, LocalRoot } from './fileBridge';

export interface FolderSnapshot {
  root: LocalRoot;
  entries: LocalFileEntry[];
  scannedAt: string;
}

/**
 * One local data folder: a cached recursive listing plus cached, parsed file
 * contents. A cached parse is reused only while the file's size and
 * modification time are unchanged. Everything here only reads.
 */
export class DataFolder {
  private snapshot: Promise<FolderSnapshot> | null = null;
  private readonly parsed = new Map<string, { stamp: string; value: Promise<unknown> }>();

  constructor(
    readonly bridge: LocalFileBridge,
    readonly id: DataFolderId,
  ) {}

  scan(force = false): Promise<FolderSnapshot> {
    if (force || !this.snapshot) {
      this.snapshot = (async () => {
        const roots = await this.bridge.roots();
        const root = roots.find((r) => r.id === this.id) ?? { id: this.id, label: this.id, path: '', exists: false };
        const entries = root.exists ? await this.bridge.list(this.id) : [];
        return { root, entries, scannedAt: new Date().toISOString() };
      })();
      // A failed scan should be retried next time.
      this.snapshot.catch(() => {
        this.snapshot = null;
      });
    }
    return this.snapshot;
  }

  async find(path: string): Promise<LocalFileEntry | undefined> {
    const key = pathKey(path);
    return (await this.scan()).entries.find((e) => pathKey(e.path) === key);
  }

  /** Reads and parses a file once per version (size + modification time). */
  async load<T>(path: string, kind: string, parse: (bytes: Uint8Array, entry: LocalFileEntry | undefined) => T | Promise<T>): Promise<T> {
    const entry = await this.find(path);
    const stamp = entry ? `${entry.sizeBytes}:${entry.modifiedAt}` : 'unlisted';
    const key = `${kind}\u0001${pathKey(path)}`;
    const cached = this.parsed.get(key);
    if (cached && cached.stamp === stamp && stamp !== 'unlisted') return cached.value as Promise<T>;
    const value = this.bridge.read(path).then((bytes) => parse(bytes, entry));
    this.parsed.set(key, { stamp, value });
    value.catch(() => this.parsed.delete(key));
    return value;
  }

  /**
   * Drops the cached parse of a file Fidelis has just written; the next load reads it again. (The listing
   * that stamps cached parses is only refreshed by a rescan, so it would not notice the write.)
   */
  forget(path: string): void {
    const suffix = `\u0001${pathKey(path)}`;
    for (const key of [...this.parsed.keys()]) if (key.endsWith(suffix)) this.parsed.delete(key);
  }

  fingerprint(paths: string[]): Promise<FileFingerprint[]> {
    return this.bridge.fingerprint(paths);
  }

  clearCache(): void {
    this.parsed.clear();
    this.snapshot = null;
  }
}
