import type { ProjectFile, QaCorrection, QaRun } from '../models';
import { pathKey } from '../data/text';
import { segmentEditKey } from './recheck';

/** Whether a corrected file has a target generated after its last correction. */
export type TargetState = 'generated' | 'outdated' | 'missing' | 'none';

export interface CorrectedFile {
  fileId: string;
  fileName: string;
  segments: number;
  /** Of which corrected with Fix with AI. */
  byAi: number;
  lastAt: string;
  target: TargetState;
}

export interface CorrectionSummary {
  files: CorrectedFile[];
  segments: number;
  findingsResolved: number;
  /** Corrected files with a target generated after their last correction. */
  regenerated: number;
  batchAt?: string;
}

const correctionKey = (c: Pick<QaCorrection, 'fileId' | 'paragraphUnitId' | 'segmentId'>) => segmentEditKey(c.fileId, c.paragraphUnitId, c.segmentId);

/** One entry per segment: a segment corrected again keeps one entry with the latest time (and stays reviewed). */
export function addCorrections(list: QaCorrection[] | undefined, added: QaCorrection[]): QaCorrection[] {
  const byKey = new Map((list ?? []).map((c) => [correctionKey(c), c]));
  for (const c of added) {
    const reviewedAt = c.reviewedAt ?? byKey.get(correctionKey(c))?.reviewedAt;
    byKey.set(correctionKey(c), reviewedAt ? { ...c, reviewedAt } : c);
  }
  return [...byKey.values()];
}

/** Undo of a correction. A segment the user had reviewed (a saved edit) keeps its entry as that edit, which the undo restores. */
export function removeCorrection(list: QaCorrection[] | undefined, segment: Pick<QaCorrection, 'fileId' | 'paragraphUnitId' | 'segmentId'>): QaCorrection[] {
  const key = correctionKey(segment);
  return (list ?? []).flatMap((c) => (correctionKey(c) !== key ? [c] : c.reviewedAt ? [{ ...c, by: 'edit' as const }] : []));
}

/** Generate Target Translations writes the target next to the bilingual file, without ".sdlxliff". */
const targetPath = (bilingualPath: string) => bilingualPath.replace(/\.sdlxliff$/i, '');

/** The segments corrected through Fidelis after a QA run, per file, with the state of each file's target. */
export function summarizeCorrections(run: QaRun | undefined, files: ProjectFile[]): CorrectionSummary {
  const corrections = run?.corrections ?? [];
  const created = new Set((run?.batch?.targetsCreated ?? []).map(pathKey));
  const missing = new Set((run?.batch?.targetsMissing ?? []).map(pathKey));
  const byFile = new Map<string, CorrectedFile>();
  for (const c of corrections) {
    const entry = byFile.get(c.fileId) ?? { fileId: c.fileId, fileName: c.fileName, segments: 0, byAi: 0, lastAt: c.at, target: 'none' as TargetState };
    entry.segments++;
    if (c.by === 'ai') entry.byAi++;
    if (c.at > entry.lastAt) entry.lastAt = c.at;
    byFile.set(c.fileId, entry);
  }
  for (const entry of byFile.values()) {
    const file = files.find((f) => f.id === entry.fileId);
    const target = file ? pathKey(targetPath(file.path)) : undefined;
    if (!run?.batch || !target) entry.target = 'none';
    else if (run.batch.finishedAt < entry.lastAt) entry.target = 'outdated';
    else if (created.has(target)) entry.target = 'generated';
    else if (missing.has(target)) entry.target = 'missing';
    else entry.target = 'none';
  }
  const list = [...byFile.values()].sort((a, b) => a.fileName.localeCompare(b.fileName));
  return {
    files: list,
    segments: corrections.length,
    findingsResolved: run?.findingsResolved ?? 0,
    regenerated: list.filter((f) => f.target === 'generated').length,
    batchAt: run?.batch?.finishedAt,
  };
}
