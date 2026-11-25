import { useSyncExternalStore } from 'react';
import type { TermbaseEntryBatch, TermbaseIndex, TradosTermbase, TradosTermbaseEntry, TradosTermbaseField } from '../../services/trados/types';
import { lastChange, statusesOf } from '../../qa/termbaseEntries';

/** Entries one request reads at most (the plug-in's limit). */
export const ENTRY_REQUEST = 200;

type Fetch = (ids: number[]) => Promise<TermbaseEntryBatch>;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const indexKey = (language: string, text: string) => `${language}\u0000${text}`;

/**
 * The entries of one termbase read so far, and the indexes (numbers in a language's order: every entry, or a search)
 * that list them. Kept for the session apart from the screen, so a page read once shows again at once after any other
 * section or screen. Entries are read on demand (the page shown) and in the background, a batch at a time, the pages
 * being looked at first. An entry is read again only after it changed (forget) or on Refresh (clear).
 */
export class EntryStore {
  readonly entries = new Map<number, TradosTermbaseEntry>();
  /** Entries that could not be read now, with the reason: skipped until Retry (resume). */
  readonly failed = new Map<number, string>();
  /** The numbers of every entry, from the last complete listing: what the background loading reads. */
  all: number[] | null = null;
  /** Read first in the background: the page shown and the ones after it, or the list a filter needs. */
  priority: number[] = [];
  running = false;
  paused = false;
  /** Its termbase is not the one open in the Termbases screen: nothing more is read until it is again. */
  suspended = false;
  /** Why the background loading stopped (every entry of a batch failed: the server is away). */
  error: string | null = null;
  version = 0;
  private readonly indexes = new Map<string, TermbaseIndex>();
  private readonly inflight = new Set<number>();
  private readonly listeners = new Set<() => void>();
  /** Entries of `all` before this place are read (or failed): the next batch is looked for after it. */
  private cursor = 0;

  constructor(
    public fetch: Fetch,
    readonly batch: number,
    /** A pause between background batches, so a server is not asked without a break. */
    readonly pauseMs = 0,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  index(language: string, text: string): TermbaseIndex | undefined {
    return this.indexes.get(indexKey(language, text));
  }

  setIndex(language: string, text: string, index: TermbaseIndex) {
    this.indexes.set(indexKey(language, text), index);
    if (!text) {
      this.all = index.ids;
      this.cursor = 0;
    }
    this.changed();
    this.load();
  }

  /** Entries of the list not read yet (unreadable ones aside). */
  pending(ids: number[]): number {
    return ids.reduce((n, id) => n + (this.entries.has(id) || this.failed.has(id) ? 0 : 1), 0);
  }

  /** Read now (the page shown): entries not read and not being read, up to 200 a request. */
  async read(ids: number[]): Promise<void> {
    const wanted = ids.filter((id) => !this.entries.has(id) && !this.inflight.has(id));
    for (let i = 0; i < wanted.length; i += ENTRY_REQUEST) await this.request(wanted.slice(i, i + ENTRY_REQUEST));
  }

  private async request(ids: number[]): Promise<TermbaseEntryBatch> {
    for (const id of ids) this.inflight.add(id);
    try {
      const batch = await this.fetch(ids);
      for (const entry of batch.entries) {
        this.entries.set(entry.id, entry);
        this.failed.delete(entry.id);
      }
      for (const failure of batch.failed) this.failed.set(failure.id, failure.message);
      if (batch.missing.length > 0) this.unlist(batch.missing);
      return batch;
    } finally {
      for (const id of ids) this.inflight.delete(id);
      this.changed();
    }
  }

  /** The entry as read back after a change in Fidelis. */
  put(entry: TradosTermbaseEntry) {
    this.entries.set(entry.id, entry);
    this.failed.delete(entry.id);
    this.changed();
  }

  /** Deleted: out of the cache and every index. */
  remove(id: number) {
    this.unlist([id]);
    this.changed();
  }

  private unlist(ids: number[]) {
    const gone = new Set(ids);
    for (const id of ids) {
      this.entries.delete(id);
      this.failed.delete(id);
    }
    for (const [key, index] of this.indexes) {
      const kept = index.ids.flatMap((id, i) => (gone.has(id) ? [] : [[id, index.terms[i]] as const]));
      if (kept.length === index.ids.length) continue;
      const removed = index.ids.length - kept.length;
      const next = { ...index, ids: kept.map((k) => k[0]), terms: kept.map((k) => k[1]), expected: index.expected == null ? null : Math.max(0, index.expected - removed) };
      this.indexes.set(key, next);
      if (index.ids === this.all) this.all = next.ids;
    }
    if (this.all?.some((id) => gone.has(id))) this.all = this.all.filter((id) => !gone.has(id));
    this.cursor = 0;
  }

  /** Changed elsewhere (a synchronization, an entry added): these entries are read again when shown, the indexes listed again. */
  forget(ids: number[]) {
    for (const id of ids) {
      this.entries.delete(id);
      this.failed.delete(id);
    }
    this.indexes.clear();
    this.cursor = 0;
    this.changed();
  }

  /** Refresh: everything is read again. */
  clear() {
    this.entries.clear();
    this.failed.clear();
    this.indexes.clear();
    this.all = null;
    this.error = null;
    this.cursor = 0;
    this.changed();
  }

  pause() {
    this.paused = true;
    this.changed();
  }

  /** Continue the background loading; entries that failed are tried again. */
  resume() {
    this.paused = false;
    this.error = null;
    this.failed.clear();
    this.cursor = 0;
    this.changed();
    this.load();
  }

  /** Background loading: a batch at a time, the priority list first, until every listed entry is read. */
  load() {
    // Nothing to read: no change to announce (the screen calls this after every change; announcing one would loop).
    if (this.running || this.paused || this.suspended || this.error || this.next().length === 0) return;
    this.running = true;
    this.changed();
    void (async () => {
      try {
        while (!this.paused && !this.suspended) {
          const next = this.next();
          if (next.length === 0) break;
          const batch = await this.request(next);
          if (batch.entries.length === 0 && batch.failed.length > 0) {
            // Nothing of a whole batch could be read: the server is away, so the rest is not asked for.
            this.error = batch.failed[0].message;
            break;
          }
          if (this.pauseMs > 0) await new Promise((resolve) => setTimeout(resolve, this.pauseMs));
        }
      } catch (error) {
        this.error = messageOf(error);
      } finally {
        this.running = false;
        this.changed();
      }
    })();
  }

  private waiting(id: number) {
    return !this.entries.has(id) && !this.failed.has(id) && !this.inflight.has(id);
  }

  private next(): number[] {
    const picked = new Set<number>();
    for (const id of this.priority) {
      if (picked.size >= this.batch) return [...picked];
      if (this.waiting(id)) picked.add(id);
    }
    const all = this.all ?? [];
    while (this.cursor < all.length && (this.entries.has(all[this.cursor]) || this.failed.has(all[this.cursor]))) this.cursor++;
    for (let i = this.cursor; i < all.length && picked.size < this.batch; i++) if (this.waiting(all[i])) picked.add(all[i]);
    return [...picked];
  }
}

const stores = new Map<string, EntryStore>();

/** A termbase as the cache knows it: the project, its name and where it is (its file, or the server). */
export const storeKey = (projectId: string, termbase: TradosTermbase) => `${projectId}\u0000${termbase.name}\u0000${termbase.path ?? 'server'}`;

/** The termbase's cache, kept for the session. Local termbases are read 100 entries a batch; servers 20, with a pause. */
export function entryStore(key: string, fetch: Fetch, local: boolean): EntryStore {
  let store = stores.get(key);
  if (!store) stores.set(key, (store = local ? new EntryStore(fetch, 100) : new EntryStore(fetch, 20, 150)));
  else store.fetch = fetch;
  return store;
}

export const existingStore = (key: string) => stores.get(key);

/** The store, re-rendering on each change. */
export function useEntryStore(store: EntryStore): EntryStore {
  useSyncExternalStore(store.subscribe, store.snapshot);
  return store;
}

export type EntrySort = { key: 'term' | 'id' | 'changed'; direction: 'asc' | 'desc' };

/**
 * The numbers a list shows, in order: the index filtered by a status and sorted. The index's own order (by term) and
 * entry numbers cover every listed entry at once. A status filter and the last change need each entry read: pending
 * counts the entries not read yet, which a filter leaves out and the last change puts after the others, in index order.
 */
export function listOf(index: TermbaseIndex, entries: Map<number, TradosTermbaseEntry>, options: { status?: string; statusDef?: TradosTermbaseField; sort: EntrySort }): { ids: number[]; pending: number } {
  const { status, statusDef, sort } = options;
  const direction = sort.direction === 'asc' ? 1 : -1;
  let ids = index.ids;
  let pending = 0;
  if (status && statusDef) {
    const kept: number[] = [];
    for (const id of ids) {
      const entry = entries.get(id);
      if (!entry) pending++;
      else if (statusesOf(entry, statusDef).includes(status)) kept.push(id);
    }
    ids = kept;
  }
  if (sort.key === 'changed') {
    const time = (id: number) => lastChange(entries.get(id)!) ?? '';
    const read = ids.filter((id) => entries.has(id)).sort((a, b) => time(a).localeCompare(time(b)) * direction);
    const unread = ids.filter((id) => !entries.has(id));
    return { ids: [...read, ...unread], pending: pending + unread.length };
  }
  if (sort.key === 'id') return { ids: [...ids].sort((a, b) => (a - b) * direction), pending };
  return { ids: direction === 1 ? ids : [...ids].reverse(), pending };
}

/** Page buttons, from 0: the first, the last and two either side of the current one, with gaps (null) between. */
export function pageNumbers(current: number, count: number): (number | null)[] {
  const pages: (number | null)[] = [];
  for (let page = 0; page < count; page++) {
    if (page === 0 || page === count - 1 || Math.abs(page - current) <= 2) pages.push(page);
    else if (pages.at(-1) !== null) pages.push(null);
  }
  return pages;
}
