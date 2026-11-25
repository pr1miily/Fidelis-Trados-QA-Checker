import { useEffect, useState } from 'react';
import { localStore } from '../../services/local/store';
import { sanitizeProfile, type SyncProfile } from '../../qa/termExchange';

/*
 * Saved synchronization profiles: settings only (mapping, mode, rules, export preferences), kept with Fidelis's other
 * preferences in this profile of the browser engine. Never credentials or terminology (sanitizeProfile drops them).
 */

const KEY = 'termbaseProfiles';
const EVENT = 'martell:termbase-profiles';

export function loadProfiles(): SyncProfile[] {
  const raw = localStore.read<unknown[]>(KEY, []);
  return (Array.isArray(raw) ? raw : [])
    .map((p, i) => sanitizeProfile(p, typeof (p as { id?: unknown })?.id === 'string' ? (p as { id: string }).id : `profile-${i}`))
    .filter((p): p is SyncProfile => p !== null);
}

export function saveProfiles(profiles: SyncProfile[]): void {
  localStore.write(KEY, profiles);
  window.dispatchEvent(new Event(EVENT));
}

/** The saved profiles, the same in every part of the Termbases screen. */
export function useProfiles(): [SyncProfile[], (profiles: SyncProfile[]) => void] {
  const [profiles, setProfiles] = useState(loadProfiles);
  useEffect(() => {
    const reload = () => setProfiles(loadProfiles());
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, []);
  return [profiles, saveProfiles];
}

/** The profile set as default for the termbase, else for the project. */
export function defaultProfile(profiles: SyncProfile[], projectId: string, termbase: string): SyncProfile | undefined {
  return profiles.find((p) => p.defaultFor?.termbases.includes(termbase)) ?? profiles.find((p) => p.defaultFor?.projects.includes(projectId));
}
