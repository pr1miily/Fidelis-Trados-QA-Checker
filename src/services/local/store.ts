/**
 * App-side persistence for the live services (run history, review state,
 * profiles, preferences). Kept in the browser profile, never next to the
 * project files, and separate from the mock services' demo data.
 */

const PREFIX = 'martell.local.v1.';

export const localStore = {
  read<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  /** Writes a value; false when it could not be stored (quota exceeded, storage unavailable). */
  tryWrite(key: string, value: unknown): boolean {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  write(key: string, value: unknown): void {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Quota exceeded or storage unavailable: data stays in memory for this session.
    }
  },
  clearAll(): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(PREFIX)) keys.push(key);
      }
      keys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // ignore
    }
  },
};

const DB_NAME = 'martell-local';
const STORE = 'issues';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Drops the entries used longest ago (a Map keeps its order: first is oldest) until the weights fit the limit. The newest
 * entry always stays, however heavy.
 */
export function trimToWeight<T>(memory: Map<string, T>, weigh: (value: T) => number, limit: number): void {
  let total = 0;
  for (const value of memory.values()) total += weigh(value);
  for (const [key, value] of memory) {
    if (total <= limit || memory.size === 1) return;
    memory.delete(key);
    total -= weigh(value);
  }
}

/**
 * Key/value store in IndexedDB (findings of a run can be several MB); falls back to memory. What is read stays in memory
 * up to a limit, the weight of the values (`weigh`), the ones used longest ago leaving first; without IndexedDB, memory
 * is the only copy and everything stays.
 */
export class BlobStore<T> {
  private readonly memory = new Map<string, T>();
  private db: Promise<IDBDatabase | null> | null = null;

  constructor(
    private readonly weigh: (value: T) => number = () => 1,
    private readonly limit = Infinity,
  ) {}

  private async remember(key: string, value: T): Promise<void> {
    this.memory.delete(key);
    this.memory.set(key, value);
    if (await this.database()) trimToWeight(this.memory, this.weigh, this.limit);
  }

  private database(): Promise<IDBDatabase | null> {
    this.db ??= typeof indexedDB === 'undefined' ? Promise.resolve(null) : openDb();
    return this.db;
  }

  private async request<R>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<R>): Promise<R | undefined> {
    const db = await this.database();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const request = run(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  async get(key: string): Promise<T | undefined> {
    if (this.memory.has(key)) {
      const known = this.memory.get(key) as T;
      await this.remember(key, known);
      return known;
    }
    const value = (await this.request('readonly', (s) => s.get(key))) as T | undefined;
    if (value !== undefined) await this.remember(key, value);
    return value;
  }

  async set(key: string, value: T): Promise<void> {
    await this.remember(key, value);
    await this.request('readwrite', (s) => s.put(value, key));
  }

  async delete(key: string): Promise<void> {
    this.memory.delete(key);
    await this.request('readwrite', (s) => s.delete(key));
  }

  async clear(): Promise<void> {
    this.memory.clear();
    await this.request('readwrite', (s) => s.clear());
  }
}
