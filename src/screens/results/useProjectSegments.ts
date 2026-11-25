import { useEffect, useMemo, useState } from 'react';
import type { ProjectFile, TradosProject } from '../../models';
import { services } from '../../services';
import type { DocumentSegment } from '../../services/types';
import { useAppStore } from '../../state/appStore';

// Segments read per file while the app is open: a file is read again only after it changed (fileRevisions), so
// moving between segments, changing filters, or leaving Translation and coming back reads nothing.
const read = new Map<string, { projectId: string; revision: number; segments: DocumentSegment[] }>();
const readKey = (project: TradosProject, file: ProjectFile) => `${project.id}\u0001${file.id}`;

export interface ProjectSegments {
  /** Null until every file was read once (afterwards a re-read of a changed file keeps the last segments meanwhile). */
  files: { file: ProjectFile; segments: DocumentSegment[] }[] | null;
  total: number;
  loaded: number;
  failed: { file: ProjectFile; error: string }[];
}

/** The segments of some project files (Same Source, Files without QA findings); nothing is read for no files. */
export function useProjectSegments(project: TradosProject | null, files: ProjectFile[]): ProjectSegments {
  const fileRevisions = useAppStore((s) => s.fileRevisions);
  // Bumped when the reads finish: the result is worked out again once, not after every file.
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [failed, setFailed] = useState<{ file: ProjectFile; error: string }[]>([]);

  useEffect(() => {
    if (!project || files.length === 0) return;
    for (const [key, entry] of read) if (entry.projectId !== project.id) read.delete(key);
    const stale = files.filter((f) => read.get(readKey(project, f))?.revision !== (fileRevisions[f.id] ?? 0));
    setLoaded(files.length - stale.length);
    if (stale.length === 0) return;
    let current = true;
    void (async () => {
      const errors: { file: ProjectFile; error: string }[] = [];
      // One file at a time: inside Trados each read goes through the plug-in (the open Editor document or the file).
      for (const file of stale) {
        const revision = fileRevisions[file.id] ?? 0;
        try {
          const { segments } = await services.documents.getSegments(project, file);
          read.set(readKey(project, file), { projectId: project.id, revision, segments });
        } catch (error) {
          errors.push({ file, error: error instanceof Error ? error.message : String(error) });
        }
        if (!current) return;
        setLoaded((n) => n + 1);
      }
      setFailed(errors);
      setVersion((v) => v + 1);
    })();
    return () => {
      current = false;
    };
  }, [project, files, fileRevisions]);

  const result = useMemo(() => {
    if (!project || files.length === 0) return [];
    // A file that could not be read counts as done, so its error shows instead of an endless wait.
    if (files.some((f) => !read.has(readKey(project, f)) && !failed.some((x) => x.file.id === f.id))) return null;
    return files.flatMap((file) => {
      const entry = read.get(readKey(project, file));
      return entry ? [{ file, segments: entry.segments }] : [];
    });
    // version: a read finished (the read map is outside React).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, files, failed, version]);

  return { files: result, total: files.length, loaded, failed: failed.filter((x) => files.some((f) => f.id === x.file.id)) };
}
