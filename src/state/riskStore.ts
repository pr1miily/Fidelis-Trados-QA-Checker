import { useCallback, useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { makeId } from '../lib/ids';
import { customCheckId } from '../qa/checkCatalog';
import { checkLabel } from '../qa/configuration';
import { fileScanStates, type FileScan } from '../qa/fileScan';
import type { ProjectHistory } from '../qa/history';
import { assessRisk, recordOf, sameRecord, type RiskAssessment, type RiskRecord } from '../qa/risk';
import { services } from '../services';
import { localStore } from '../services/local/store';
import { useAppStore } from './appStore';
import { useActiveProfile } from './selectors';

/*
 * Risk assessments kept on this computer (local storage), so predictions can be compared with the QA results that
 * followed, with the user's feedback and the preventive actions taken. A new record is kept only when the runs, the
 * rules version, the profile or a level changed. The assessment itself is computed again from the QA history.
 */

const KEY = 'riskAssessments';
const MAX = 200;

interface RiskState {
  records: RiskRecord[];
  keep(record: RiskRecord): void;
  feedback(recordId: string, entity: string, verdict: 'useful' | 'falseAlarm' | null, note?: string): void;
  action(recordId: string, key: string, done: boolean): void;
}

const persist = (records: RiskRecord[]) => {
  localStore.write(KEY, records);
  return { records };
};

export const useRiskStore = create<RiskState>()((set, get) => ({
  records: localStore.read<RiskRecord[]>(KEY, []),
  keep: (record) => {
    // Two views may assess the same project at once: the record is kept once.
    const last = get().records.filter((r) => r.projectId === record.projectId).pop();
    if (!sameRecord(last, record)) set(persist([...get().records, record].slice(-MAX)));
  },
  feedback: (recordId, entity, verdict, note) =>
    set(
      persist(
        get().records.map((r) => {
          if (r.id !== recordId) return r;
          const feedback = { ...r.feedback };
          if (verdict) feedback[entity] = { verdict, note: note?.trim() || undefined, at: new Date().toISOString() };
          else delete feedback[entity];
          return { ...r, feedback };
        }),
      ),
    ),
  action: (recordId, key, done) =>
    set(
      persist(
        get().records.map((r) => {
          if (r.id !== recordId) return r;
          const actions = { ...r.actions };
          if (done) actions[key] = new Date().toISOString();
          else delete actions[key];
          return { ...r, actions };
        }),
      ),
    ),
}));

/**
 * The risk assessment of a project's history: for the project open, with its files now (changed, not scanned), its
 * TMs and termbases and the checks on in the QA profile. Kept as a record when it differs from the last one.
 */
export function useRiskAssessment(
  history: ProjectHistory | null,
  projectId: string | null,
): { assessment: RiskAssessment | null; record: RiskRecord | null; records: RiskRecord[]; fileStates: Map<string, FileScan> | null; checkedAt: string | null; refresh: () => void } {
  const project = useAppStore((s) => s.project);
  const runs = useAppStore((s) => s.runs);
  const checks = useAppStore((s) => s.config.checks);
  const customRules = useAppStore((s) => s.config.customRules);
  const profileName = useActiveProfile()?.name ?? 'Custom';
  const isOpen = Boolean(project && projectId === project.id);
  // The files' SHA-256 now (inside Trados), to tell which changed since their last scan.
  const [hashes, setHashes] = useState<Map<string, string | undefined> | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  // Bumped to read the files again (Reassess).
  const [tick, setTick] = useState(0);
  const projectRuns = useMemo(() => runs.filter((r) => r.projectId === project?.id), [runs, project?.id]);
  useEffect(() => {
    setHashes(null);
    if (!isOpen || !project || !services.fingerprints || project.files.length === 0) return;
    let alive = true;
    services.fingerprints(project.files.map((f) => f.path)).then(
      (list) => {
        if (!alive) return;
        setHashes(new Map(list.map((f) => [f.path, f.sha256])));
        setCheckedAt(new Date().toISOString());
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [isOpen, project, projectRuns.length, tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const assessment = useMemo(() => {
    if (!history || !projectId) return null;
    const enabled = new Set([...Object.entries(checks).filter(([, c]) => c.enabled).map(([id]) => id), ...customRules.filter((r) => r.enabled).map((r) => customCheckId(r.id))]);
    return assessRisk({
      history,
      projectFiles: isOpen ? project!.files.map((f) => ({ id: f.id, name: f.name, targetLanguage: f.targetLanguage })) : undefined,
      fileStates: isOpen ? fileScanStates(project!.files, projectRuns, hashes) : undefined,
      resources: isOpen ? project!.resources : undefined,
      enabledChecks: isOpen ? enabled : undefined,
      checkName: (id) => checkLabel(id, customRules),
    });
  }, [history, projectId, isOpen, project, projectRuns, hashes, checks, customRules]);

  const all = useRiskStore((s) => s.records);
  const keep = useRiskStore((s) => s.keep);
  const records = useMemo(() => all.filter((r) => r.projectId === projectId), [all, projectId]);
  const last = records[records.length - 1];
  // Kept once the files' state is known (inside Trados), so a record does not miss the changed files.
  const settled = !isOpen || !services.fingerprints || hashes !== null || (project?.files.length ?? 0) === 0;
  useEffect(() => {
    if (!assessment || !projectId || !settled || !history?.runs.length) return;
    const next = recordOf(assessment, projectId, profileName, makeId('risk'));
    if (!sameRecord(last, next)) keep(next);
  }, [assessment, projectId, settled, profileName, last, keep, history]);
  // The files' state against their last scan, once known (null while the fingerprints are read, or for a project not open).
  const fileStates = useMemo(() => (isOpen && project && settled ? fileScanStates(project.files, projectRuns, hashes) : null), [isOpen, project, settled, projectRuns, hashes]);
  return { assessment, record: last ?? null, records, fileStates, checkedAt, refresh };
}
