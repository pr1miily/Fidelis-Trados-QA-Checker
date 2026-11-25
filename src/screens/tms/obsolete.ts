import { useEffect, useState } from 'react';
import { localStore } from '../../services/local/store';
import type { TmEntry } from '../../services/trados/types';

/*
 * Entries the user confirmed obsolete: a mark kept by Fidelis on this computer (the TM itself is not changed), so they
 * can be found and reviewed for deletion later. Only the TM, the entry's number and the day are kept, no text.
 */

const KEY = 'tmObsoleteMarks';
const EVENT = 'fidelis:tm-obsolete';

export interface ObsoleteMark {
  tm: string;
  tmName: string;
  id: number;
  guid: string;
  at: string;
}

export const obsoleteKey = (entry: Pick<TmEntry, 'tm' | 'id' | 'guid'>) => `${entry.tm}\u0000${entry.id}\u0000${entry.guid}`;

export function obsoleteMarks(): ObsoleteMark[] {
  const list = localStore.read<ObsoleteMark[]>(KEY, []);
  return Array.isArray(list) ? list : [];
}

function save(list: ObsoleteMark[]) {
  localStore.write(KEY, list);
  window.dispatchEvent(new Event(EVENT));
}

export function markObsolete(entry: TmEntry, on: boolean) {
  const rest = obsoleteMarks().filter((m) => obsoleteKey(m) !== obsoleteKey(entry));
  save(on ? [{ tm: entry.tm, tmName: entry.tmName, id: entry.id, guid: entry.guid, at: new Date().toISOString() }, ...rest] : rest);
}

/** Marks of entries deleted: dropped. */
export function forgetObsolete(keys: string[]) {
  const gone = new Set(keys);
  const list = obsoleteMarks();
  if (list.some((m) => gone.has(obsoleteKey(m)))) save(list.filter((m) => !gone.has(obsoleteKey(m))));
}

/** The marks, the same on every part of the screen. */
export function useObsoleteMarks(): Set<string> {
  const [marks, setMarks] = useState(() => new Set(obsoleteMarks().map(obsoleteKey)));
  useEffect(() => {
    const reload = () => setMarks(new Set(obsoleteMarks().map(obsoleteKey)));
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, []);
  return marks;
}
