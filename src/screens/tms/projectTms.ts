import { useCallback, useEffect, useRef, useState } from 'react';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { ProjectTm, TmLanguagePair } from '../../services/trados/types';

/*
 * The project's TMs per language pair, read once per project and shared by the Translation Memories screen and the
 * Translation context; read again on Refresh, or when the project (its resource assignments) is read again.
 */

const lists = new Map<string, Promise<TmLanguagePair[]>>();

export function loadProjectTms(project: TradosProject, again = false): Promise<TmLanguagePair[]> {
  if (!services.translationMemories) return Promise.resolve([]);
  let list = lists.get(project.id);
  if (!list || again) {
    const read = services.translationMemories.list(project);
    lists.set(project.id, read);
    // A failed read is not kept: the next one asks Trados again.
    read.catch(() => lists.get(project.id) === read && lists.delete(project.id));
    list = read;
  }
  return list;
}

/** A TM can be searched: opened for the pair, and the user may view its entries. */
export const searchable = (tm: ProjectTm) => !tm.error && !tm.notSearchable;

export const samePair = (pair: { source: string; target: string }, source: string, target: string) =>
  pair.source.toLowerCase() === source.toLowerCase() && pair.target.toLowerCase() === target.toLowerCase();

export function useProjectTms(project: TradosProject | null) {
  const [pairs, setPairs] = useState<TmLanguagePair[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seen = useRef<TradosProject | null>(null);

  const read = useCallback(
    async (again: boolean) => {
      if (!project) return;
      setLoading(true);
      setError(null);
      try {
        setPairs(await loadProjectTms(project, again));
      } catch (e) {
        // A list read before stays, with the error.
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [project],
  );

  // The list read before for the project shows at once; the project read again (its TM assignments may have changed
  // in Trados) lists them again.
  useEffect(() => {
    const again = seen.current !== null && seen.current.id === project?.id && seen.current !== project;
    if (seen.current?.id !== project?.id) setPairs(null);
    seen.current = project;
    void read(again);
  }, [project, read]);

  return { pairs, error, loading, reload: () => read(true) };
}
