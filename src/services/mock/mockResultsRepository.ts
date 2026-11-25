import type { QaIssue, QaRun } from '../../models';
import type { IssuePatch, QaResultsRepository } from '../types';
import { latency, storage } from './storage';
import { runWithCurrentCategories, withCurrentCategory } from '../../qa/checkCatalog';

const RUNS_KEY = 'runs';
const OVERRIDES_KEY = 'issueOverrides';

type StoredPatch = IssuePatch & { at: string };
type Overrides = Record<string, Record<string, StoredPatch>>;

/**
 * MOCK ONLY. Keeps run records in localStorage. Findings are not stored: they
 * are regenerated deterministically from the run's recipe, and review changes
 * (status, notes) are stored as small per-issue overrides.
 */
export class MockResultsRepository implements QaResultsRepository {
  private runs: QaRun[];
  private overrides: Overrides;
  private readonly cache = new Map<string, QaIssue[]>();

  constructor(private readonly regenerate: (run: QaRun) => QaIssue[]) {
    this.runs = storage.read<QaRun[]>(RUNS_KEY, []);
    this.overrides = storage.read<Overrides>(OVERRIDES_KEY, {});
  }

  /** Used by the composition root for run numbering and seeding. */
  allRuns(): QaRun[] {
    return this.runs;
  }

  seed(runs: QaRun[], overrides: Overrides): void {
    this.runs = runs;
    this.overrides = overrides;
    this.persist();
  }

  private persist(): void {
    storage.write(RUNS_KEY, this.runs);
    storage.write(OVERRIDES_KEY, this.overrides);
  }

  private applyOverrides(runId: string, issues: QaIssue[]): QaIssue[] {
    const patches = this.overrides[runId];
    if (!patches) return issues;
    return issues.map((issue) => {
      const patch = patches[issue.id];
      if (!patch) return issue;
      const next: QaIssue = { ...issue, statusChangedAt: patch.at };
      if (patch.status) next.status = patch.status;
      if (patch.note !== undefined) next.note = patch.note;
      if (patch.ignoredByRuleId !== undefined) next.ignoredByRuleId = patch.ignoredByRuleId ?? undefined;
      if (patch.falsePositiveId !== undefined) next.falsePositiveId = patch.falsePositiveId ?? undefined;
      return next;
    });
  }

  async listRuns(): Promise<QaRun[]> {
    await latency(30, 80);
    return [...this.runs].sort((a, b) => b.completedAt.localeCompare(a.completedAt)).map(runWithCurrentCategories);
  }

  async getRun(runId: string): Promise<QaRun | null> {
    await latency(20, 50);
    const run = this.runs.find((r) => r.id === runId);
    return run ? runWithCurrentCategories(run) : null;
  }

  async getIssues(runId: string): Promise<QaIssue[]> {
    await latency(120, 260);
    const cached = this.cache.get(runId);
    if (cached) return cached;
    const run = this.runs.find((r) => r.id === runId);
    if (!run) return [];
    const issues = this.applyOverrides(runId, this.regenerate(run)).map(withCurrentCategory);
    this.cache.set(runId, issues);
    return issues;
  }

  async deleteRuns(runIds: string[]): Promise<void> {
    const ids = new Set(runIds);
    this.runs = this.runs.filter((r) => !ids.has(r.id));
    for (const id of ids) {
      this.cache.delete(id);
      delete this.overrides[id];
    }
    this.persist();
  }

  async saveRun(run: QaRun, issues: QaIssue[]): Promise<void> {
    await latency(40, 90);
    this.runs = [run, ...this.runs.filter((r) => r.id !== run.id)];
    this.cache.set(run.id, issues);
    this.persist();
  }

  async updateIssues(runId: string, issueIds: string[], patch: IssuePatch): Promise<QaIssue[]> {
    await latency(20, 60);
    const issues = await this.getIssues(runId);
    const ids = new Set(issueIds);
    const at = new Date().toISOString();
    const runPatches = (this.overrides[runId] ??= {});
    const updated: QaIssue[] = [];
    const next = issues.map((issue) => {
      if (!ids.has(issue.id)) return issue;
      const merged: QaIssue = { ...issue, statusChangedAt: at };
      if (patch.status) merged.status = patch.status;
      if (patch.note !== undefined) merged.note = patch.note;
      if (patch.ignoredByRuleId !== undefined) merged.ignoredByRuleId = patch.ignoredByRuleId ?? undefined;
      if (patch.falsePositiveId !== undefined) merged.falsePositiveId = patch.falsePositiveId ?? undefined;
      runPatches[issue.id] = { ...runPatches[issue.id], ...patch, at };
      updated.push(merged);
      return merged;
    });
    this.cache.set(runId, next);
    this.persist();
    return updated;
  }
}
