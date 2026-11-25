import { useCallback, useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { makeId } from '../lib/ids';
import type { QaRun } from '../models';
import type { FileScan } from '../qa/fileScan';
import type { ProjectHistory } from '../qa/history';
import { DEFAULT_GATES, assessReadiness, checkDecision, type Approval, type DeliveryReadiness, type Gate, type GateConfig, type Readiness, type ReadinessStatus } from '../qa/readiness';
import { localStore } from '../services/local/store';
import { useAppStore } from './appStore';
import { useRiskAssessment } from './riskStore';

/*
 * Delivery readiness, kept on this computer: the quality gate configurations (every saved version, per project, with a
 * default for all projects), the approval decisions (append-only: never edited or removed) and the readiness
 * assessments (a new one when the status or the evidence changes). A decision is recorded only against the storage as
 * it is at that moment: one recorded meanwhile (another window, the sidebar pane) is never overwritten.
 */

const GATES = 'qualityGates';
const APPROVALS = 'readinessApprovals';
const ASSESSMENTS = 'readinessAssessments';

export interface ReadinessRecord {
  id: string;
  projectId: string;
  at: string;
  configVersion: number;
  status: ReadinessStatus;
  files: { target: string; status: ReadinessStatus }[];
  evidence: string;
}

interface ReadinessState {
  configs: Record<string, GateConfig[]>;
  approvals: Approval[];
  assessments: ReadinessRecord[];
  /** Saves a new version of the gates of a project, or of the default ('default'). */
  saveGates(scope: string, gates: Gate[], savedBy: string, note?: string): GateConfig;
  /** Records a decision; refused (with the reason) if it does not hold against the storage now. */
  decide(next: Omit<Approval, 'id' | 'at'>, current: Readiness): { ok: true; approval: Approval } | { ok: false; error: string };
  keep(record: ReadinessRecord): void;
  reload(): void;
}

const read = () => ({ configs: localStore.read<Record<string, GateConfig[]>>(GATES, {}), approvals: localStore.read<Approval[]>(APPROVALS, []), assessments: localStore.read<ReadinessRecord[]>(ASSESSMENTS, []) });

export const useReadinessStore = create<ReadinessState>()((set) => ({
  ...read(),
  saveGates: (scope, gates, savedBy, note) => {
    const configs = localStore.read<Record<string, GateConfig[]>>(GATES, {});
    // One numbering for all scopes: a version never names two configurations.
    const version = Math.max(1, ...Object.values(configs).flat().map((c) => c.version)) + 1;
    const config: GateConfig = { version, savedAt: new Date().toISOString(), savedBy: savedBy.trim() || undefined, note: note?.trim() || undefined, gates };
    const next = { ...configs, [scope]: [...(configs[scope] ?? []), config] };
    localStore.write(GATES, next);
    set({ configs: next });
    return config;
  },
  decide: (draft, current) => {
    // The storage as it is now, not as this window last read it.
    const approvals = localStore.read<Approval[]>(APPROVALS, []);
    const approval: Approval = { ...draft, id: makeId('approval'), at: new Date().toISOString() };
    const check = checkDecision(approvals, approval, current);
    if (!check.ok) {
      set({ approvals });
      return check;
    }
    const next = [...approvals, approval];
    localStore.write(APPROVALS, next);
    set({ approvals: next });
    return { ok: true, approval };
  },
  keep: (record) => {
    const assessments = localStore.read<ReadinessRecord[]>(ASSESSMENTS, []);
    const last = assessments.filter((r) => r.projectId === record.projectId).pop();
    if (last && last.evidence === record.evidence && last.status === record.status && last.configVersion === record.configVersion) return;
    const next = [...assessments, record].slice(-500);
    localStore.write(ASSESSMENTS, next);
    set({ assessments: next });
  },
  reload: () => set(read()),
}));

// Another window (the sidebar pane, a second view) changed the records: read them again.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key && (e.key.includes('readiness') || e.key.includes(GATES))) useReadinessStore.getState().reload();
  });

/** The gates in force for a project: its own latest version, else the default's, else the built-in defaults (version 1). */
export function gatesFor(configs: Record<string, GateConfig[]>, projectId: string): { config: GateConfig; scope: 'project' | 'default' | 'builtIn' } {
  const own = configs[projectId]?.at(-1);
  if (own) return { config: own, scope: 'project' };
  const shared = configs.default?.at(-1);
  if (shared) return { config: shared, scope: 'default' };
  return { config: { version: 1, savedAt: '', gates: DEFAULT_GATES }, scope: 'builtIn' };
}

/** What the screen shows of a file beside its readiness: its state now, language pair and latest successful scan. */
export interface ReadinessFileInfo {
  state?: FileScan;
  source?: string;
  target?: string;
  lastScan?: { run: QaRun };
}

/** The readiness of a project's delivery and files now, kept as an assessment record when it changed. */
export function useReadiness(history: ProjectHistory | null, projectId: string | null): {
  readiness: DeliveryReadiness | null;
  scope: 'project' | 'default' | 'builtIn';
  config: GateConfig | null;
  isOpen: boolean;
  /** The files are being read (SHA-256): their state is not known yet. */
  checking: boolean;
  checkedAt: string | null;
  files: Map<string, ReadinessFileInfo>;
  /** Reads the files and the decisions recorded again, and assesses again. */
  refresh: () => void;
} {
  const project = useAppStore((s) => s.project);
  const isOpen = Boolean(project && projectId === project.id);
  const { assessment: risk, fileStates, checkedAt, refresh: refreshFiles } = useRiskAssessment(history, projectId);
  const reload = useReadinessStore((s) => s.reload);
  const configs = useReadinessStore((s) => s.configs);
  const approvals = useReadinessStore((s) => s.approvals);
  const keep = useReadinessStore((s) => s.keep);
  const { config, scope } = projectId ? gatesFor(configs, projectId) : { config: null, scope: 'builtIn' as const };
  const readiness = useMemo(() => {
    if (!history || !projectId || !config) return null;
    return assessReadiness({
      history,
      projectId,
      projectFiles: isOpen ? project!.files.map((f) => ({ id: f.id, name: f.name, targetLanguage: f.targetLanguage })) : undefined,
      fileStates: isOpen ? fileStates : null,
      resources: isOpen ? project!.resources : undefined,
      risk,
      config,
      approvals,
    });
  }, [history, projectId, config, isOpen, project, fileStates, risk, approvals]);
  useEffect(() => {
    if (!readiness || !projectId || !history?.runs.length) return;
    keep({ id: makeId('ready'), projectId, at: readiness.at, configVersion: readiness.configVersion, status: readiness.delivery.status, files: readiness.files.map((f) => ({ target: f.target, status: f.status })), evidence: readiness.delivery.evidence });
  }, [readiness, projectId, keep, history]);
  const files = useMemo(() => {
    const out = new Map<string, ReadinessFileInfo>();
    if (!readiness || !history) return out;
    const keyOf = (fileId: string) => history.runs.map((r) => history.keyOf(r.id, fileId)).filter((k): k is string => Boolean(k)).pop() ?? fileId;
    const opened = new Map(isOpen ? project!.files.map((f) => [keyOf(f.id), f] as const) : []);
    for (const { target: key } of readiness.files) {
      const info: ReadinessFileInfo = {};
      for (let i = history.runs.length - 1; i >= 0 && !info.lastScan; i--) {
        const s = history.scan(history.runs[i].id, key);
        if (s) info.lastScan = { run: history.runs[i] };
      }
      const f = opened.get(key);
      info.state = f ? fileStates?.get(f.id) : undefined;
      info.source = info.lastScan?.run.sourceLanguage ?? project?.sourceLanguage;
      info.target = f?.targetLanguage ?? (info.lastScan ? history.scan(info.lastScan.run.id, key)?.file.targetLanguage : undefined);
      out.set(key, info);
    }
    return out;
  }, [readiness, history, isOpen, project, fileStates]);
  const refresh = useCallback(() => {
    reload();
    refreshFiles();
  }, [reload, refreshFiles]);
  return { readiness, scope, config, isOpen, checking: isOpen && fileStates === null && (project?.files.length ?? 0) > 0, checkedAt, files, refresh };
}
