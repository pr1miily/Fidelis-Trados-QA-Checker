import { useContext, useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import type { QaIssue, QaRun, Severity } from '../models';
import { ScreenHiddenContext } from '../components/Modal';
import { services } from '../services';
import { buildHistory, type HistoryClass, type ProjectHistory } from '../qa/history';
import { useAppStore } from './appStore';

/*
 * QA History of the open project: every run kept, with its findings as stored, read once and then again only when the
 * project's runs change (a new run, a run removed) or the open run's findings are fixed or added by a re-check. Also
 * the History screen's choices, so they stay while moving between screens.
 */

export type HistoryTab = 'findings' | 'files' | 'runs';

interface HistoryState {
  key: string | null;
  history: ProjectHistory | null;
  progress: { done: number; total: number } | null;
  error: string | null;
  /** The run looked at (null: the latest) and the one it is compared with (null: the previous scan of each file). */
  currentRunId: string | null;
  previousRunId: string | null;
  tab: HistoryTab;
  classes: HistoryClass[];
  severities: Severity[];
  search: string;
  /** The finding shown in the details. */
  selected: string | null;
  update(patch: Partial<Pick<HistoryState, 'currentRunId' | 'previousRunId' | 'tab' | 'classes' | 'severities' | 'search' | 'selected'>>): void;
}

export const useHistoryStore = create<HistoryState>()((set) => ({
  key: null,
  history: null,
  progress: null,
  error: null,
  currentRunId: null,
  previousRunId: null,
  tab: 'findings',
  classes: [],
  severities: [],
  search: '',
  selected: null,
  update: (patch) => set(patch),
}));

let loading: string | null = null;

/** The open project's QA history (null while it is read). */
export function useProjectHistory(): { history: ProjectHistory | null; progress: { done: number; total: number } | null; error: string | null } {
  // History and Analytics stay open on other screens (AppShell): what changed while they are hidden is read when shown.
  const hidden = useContext(ScreenHiddenContext);
  const project = useAppStore((s) => s.project);
  const runs = useAppStore((s) => s.runs);
  const currentRunId = useAppStore((s) => s.currentRunId);
  const issues = useAppStore((s) => s.issues);
  const projectRuns = useMemo(() => runs.filter((r) => r.projectId === project?.id && r.status === 'completed'), [runs, project?.id]);
  // Review statuses do not change the history: only the open run's fixed and added findings do.
  const fixed = useMemo(() => issues.filter((i) => i.fixedAt).length, [issues]);
  const key = project ? `${project.id}|${projectRuns.map((r) => r.id).join(',')}|${currentRunId}:${issues.length}:${fixed}` : null;
  const stored = useHistoryStore((s) => s.key);
  const history = useHistoryStore((s) => s.history);
  const progress = useHistoryStore((s) => s.progress);
  const error = useHistoryStore((s) => s.error);

  useEffect(() => {
    if (hidden || !key || !project || key === useHistoryStore.getState().key || loading === key) return;
    loading = key;
    const projectId = project.id;
    void (async () => {
      try {
        useHistoryStore.setState({ progress: { done: 0, total: projectRuns.length }, error: null });
        const app = useAppStore.getState();
        const entries = [];
        for (const run of projectRuns) {
          if (loading !== key) return;
          let found: QaIssue[];
          if (run.id === app.currentRunId && app.issues.every((i) => i.runId === run.id)) found = app.issues;
          else {
            found = await services.results.getIssues(run.id);
          }
          entries.push({ run, issues: found });
          useHistoryStore.setState({ progress: { done: entries.length, total: projectRuns.length } });
        }
        if (loading !== key) return;
        const sameProject = useHistoryStore.getState().history?.runs[0]?.projectId === projectId;
        useHistoryStore.setState({
          key,
          history: buildHistory(entries),
          progress: null,
          // Another project: its own choices.
          ...(sameProject ? {} : { currentRunId: null, previousRunId: null, selected: null, classes: [], severities: [], search: '' }),
        });
      } catch (e) {
        useHistoryStore.setState({ progress: null, error: e instanceof Error ? e.message : String(e) });
      } finally {
        if (loading === key) loading = null;
      }
    })();
  }, [hidden, key, project, projectRuns]);

  return { history: stored === key ? history : null, progress, error };
}

// Other projects' histories (Analytics), built once per set of runs: their findings do not change while they are not open.
const histories = new Map<string, ProjectHistory>();

/** The QA history of one project's runs, from the stored findings (read once, then kept). */
export async function loadHistory(runs: QaRun[], onProgress?: (done: number, total: number) => void): Promise<ProjectHistory> {
  const completed = runs.filter((r) => r.status === 'completed');
  const key = completed.map((r) => r.id).join(',');
  const cached = histories.get(key);
  if (cached) return cached;
  const entries = [];
  for (const run of completed) {
    entries.push({ run, issues: await services.results.getIssues(run.id) });
    onProgress?.(entries.length, completed.length);
  }
  const history = buildHistory(entries);
  histories.set(key, history);
  // A few projects kept; the oldest goes first.
  if (histories.size > 8) histories.delete(histories.keys().next().value!);
  return history;
}

/** The QA history of a project: the open project's (kept up to date), or another project's, read on demand. */
export function useHistoryOf(projectId: string | null): { history: ProjectHistory | null; progress: { done: number; total: number } | null; error: string | null } {
  const open = useProjectHistory();
  const openId = useAppStore((s) => s.project?.id);
  const runs = useAppStore((s) => s.runs);
  const other = projectId && projectId !== openId ? projectId : null;
  const projectRuns = useMemo(() => (other ? runs.filter((r) => r.projectId === other && r.status === 'completed') : []), [runs, other]);
  const key = other ? `${other}|${projectRuns.map((r) => r.id).join(',')}` : '';
  const [state, setState] = useState<{ key: string; history: ProjectHistory | null; progress: { done: number; total: number } | null; error: string | null }>({ key: '', history: null, progress: null, error: null });
  useEffect(() => {
    if (!other) return;
    let alive = true;
    setState({ key, history: null, progress: { done: 0, total: projectRuns.length }, error: null });
    loadHistory(projectRuns, (done, total) => alive && setState((s) => ({ ...s, progress: { done, total } }))).then(
      (history) => alive && setState({ key, history, progress: null, error: null }),
      (e: unknown) => alive && setState({ key, history: null, progress: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [other, key, projectRuns]);
  if (!other) return open;
  return state.key === key ? { history: state.history, progress: state.progress, error: state.error } : { history: null, progress: null, error: null };
}
