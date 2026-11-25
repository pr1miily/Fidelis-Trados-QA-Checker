import type { IsoDateString, Severity } from './common';
import type { ProjectFile, TradosProject } from './project';
import type { QaFileInput } from '../qa/engine/types';
import type { IgnoreRule, QaCategoryId, QaConfiguration } from './qaConfig';
import type { QaIssue, QaRun } from './qaResult';
import type { AiAuthMethod } from './ai';

export type StageStatus = 'pending' | 'running' | 'done' | 'skipped';

export interface QaStage {
  id: string;
  label: string;
  status: StageStatus;
  /** Extra info, e.g. "14 issues" when done or the reason when skipped. */
  detail?: string;
  categoryId?: QaCategoryId;
}

export interface QaLogEntry {
  at: IsoDateString;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export type QaRunPhase = 'running' | 'completed' | 'cancelled' | 'failed';

export interface QaIssuePreview {
  id: string;
  fileName: string;
  segmentNumber: number;
  severity: Severity;
  categoryId: QaCategoryId;
  message: string;
}

/** Progress snapshot pushed by the engine while a run is in progress. */
export interface QaProgress {
  runId: string;
  runNumber: number;
  phase: QaRunPhase;
  stages: QaStage[];
  /** 0..100 */
  percent: number;
  currentStageId?: string;
  currentFile?: string;
  /** Place of the current file among the run's files, from 1 (unset when it is not one of them: the project file). */
  currentFileNumber?: number;
  currentCheck?: string;
  /** Files / segments processed in the current step. */
  filesProcessed: number;
  filesTotal: number;
  segmentsProcessed: number;
  segmentsTotal: number;
  issuesFound: number;
  issuesBySeverity: Record<Severity, number>;
  elapsedMs: number;
  estimatedRemainingMs?: number;
  log: QaLogEntry[];
  recentIssues: QaIssuePreview[];
}

export interface QaRunRequest {
  project: TradosProject;
  profile: { id: string; name: string };
  configuration: QaConfiguration;
  ignoreRules: IgnoreRule[];
  /** via: who processes the AI requests ("OpenAI · ChatGPT plan · <model>"), shown in the run; reason: why AI is off. */
  ai: { enabled: boolean; model?: string; method?: AiAuthMethod; via?: string; reason?: string };
  /**
   * External files: read from the bytes the user added (not from the project folder), fingerprinted from them, and
   * numbered in their own history. The project only lends its configuration and resources.
   */
  source?: { load(file: ProjectFile): Promise<QaFileInput>; fingerprint(paths: string[]): Promise<{ path: string; sha256?: string; sizeBytes?: number }[]>; runNumber: number };
}

export type QaRunOutcome =
  | { status: 'completed'; run: QaRun; issues: QaIssue[] }
  | { status: 'cancelled' }
  | { status: 'failed'; error: string };

export interface QaRunHandle {
  runId: string;
  cancel(): void;
  done: Promise<QaRunOutcome>;
}
