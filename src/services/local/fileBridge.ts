/**
 * Client for the read-only local file bridge (scripts/localData.cjs): HTTP endpoints served by the
 * Vite dev server for the browser preview (`npm run dev`). Inside Trados the plug-in reads the files.
 *
 * The bridge can list, read and hash files inside "Reference Files" and
 * "Settings & Templates". It has no operation that writes.
 */

export type DataFolderId = 'reference' | 'settings';

export interface LocalRoot {
  id: DataFolderId;
  label: string;
  path: string;
  exists: boolean;
}

export interface LocalFileEntry {
  path: string;
  relativePath: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  createdAt?: string;
}

export interface FileFingerprint {
  path: string;
  sizeBytes?: number;
  modifiedAt?: string;
  sha256?: string;
  error?: string;
}

export interface LocalFileBridge {
  readonly kind: 'dev-server' | 'trados';
  roots(): Promise<LocalRoot[]>;
  list(rootId: DataFolderId): Promise<LocalFileEntry[]>;
  read(path: string): Promise<Uint8Array>;
  fingerprint(paths: string[]): Promise<FileFingerprint[]>;
}

const BASE = '/__martell/local';

async function failure(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: string };
    return new Error(body.error ?? `Request failed (${response.status})`);
  } catch {
    return new Error(`Request failed (${response.status})`);
  }
}

export function devServerBridge(baseUrl = ''): LocalFileBridge {
  const json = async <T,>(url: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(`${baseUrl}${BASE}${url}`, { cache: 'no-store', ...init });
    if (!response.ok) throw await failure(response);
    return (await response.json()) as T;
  };
  return {
    kind: 'dev-server',
    roots: () => json<LocalRoot[]>('/roots'),
    list: (rootId) => json<LocalFileEntry[]>(`/list?root=${encodeURIComponent(rootId)}`),
    async read(path) {
      const response = await fetch(`${baseUrl}${BASE}/file?path=${encodeURIComponent(path)}`, { cache: 'no-store' });
      if (!response.ok) throw await failure(response);
      return new Uint8Array(await response.arrayBuffer());
    },
    fingerprint: (paths) => json<FileFingerprint[]>('/fingerprint', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) }),
  };
}

/**
 * The bridge for this host, or null when local files cannot be read (Trados
 * plugin host, static build).
 */
export function createLocalFileBridge(): LocalFileBridge | null {
  if (typeof window === 'undefined') return null;
  if (import.meta.env.DEV && !window.chrome?.webview) return devServerBridge();
  return null;
}
