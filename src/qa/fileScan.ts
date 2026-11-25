import type { ProjectFile, QaRun } from '../models';

/** A registered project file's QA state, for choosing what to check again. */
export type FileScanStatus = 'notScanned' | 'changed' | 'passed' | 'findings' | 'failed';

export interface FileScan {
  status: FileScanStatus;
  /** The run the state comes from. */
  runNumber?: number;
  at?: string;
  issues?: number;
  error?: string;
}

/**
 * Each file's state from the newest completed run that covered it (a run on selected files covers only those):
 * not scanned; the scan failed (the file could not be read); changed since the scan (its SHA-256 now differs from
 * the one the run read: not the modification date); findings detected; or passed. current: the files' SHA-256 now,
 * by path; null while not known, and then no file is called changed. A run without fingerprints (before they were
 * recorded) cannot tell a change.
 */
export function fileScanStates(files: ProjectFile[], runs: QaRun[], current: Map<string, string | undefined> | null): Map<string, FileScan> {
  const newestFirst = runs.filter((r) => r.status === 'completed').sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return new Map(
    files.map((file): [string, FileScan] => {
      for (const run of newestFirst) {
        const failed = run.failedFiles?.find((f) => f.fileId === file.id);
        if (failed) return [file.id, { status: 'failed', runNumber: run.number, at: run.completedAt, error: failed.error }];
        const result = run.files.find((f) => f.fileId === file.id);
        if (!result) continue;
        const scan = { runNumber: run.number, at: run.completedAt, issues: result.issues };
        const now = current?.get(file.path);
        if (result.sha256 && now && now !== result.sha256) return [file.id, { status: 'changed', ...scan }];
        return [file.id, { status: result.issues > 0 ? 'findings' : 'passed', ...scan }];
      }
      return [file.id, { status: 'notScanned' }];
    }),
  );
}
