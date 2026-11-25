// The performance benchmark (npm run perf): the real services, QA engine and analytics on real Trados projects,
// read-only, outside Trados. The termbase and TM are deterministic stand-ins, so results compare exactly.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createLocalServices } from '@src/services/local';
import type { FileFingerprint, LocalFileBridge, LocalFileEntry } from '@src/services/local/fileBridge';
import { createDefaultConfiguration } from '@src/qa/configuration';
import { SEGMENT_CHECKS } from '@src/qa/engine/segmentChecks';
import type { TerminologyLookup } from '@src/qa/engine/terminology';
import type { TmLookup } from '@src/qa/engine/translationMemory';
import { buildHistory, compareRuns } from '@src/qa/history';
import { analyze, EMPTY_ANALYTICS_FILTER } from '@src/qa/analytics';
import { EMPTY_FILTERS, facetCounts, fileFindingCounts, filterIssues, sortIssues } from '@src/qa/issueFilters';

const options = JSON.parse(process.env.PERF_OPTIONS ?? '{}') as { projects: string[]; out: string; golden?: string; repeat?: number; checks?: boolean; heavy?: boolean; quiet?: boolean };

const stats = { list: 0, read: 0, readBytes: 0, readBy: new Map<string, number>(), fingerprint: 0, fingerprintFiles: 0, termCalls: 0, termTexts: 0, tmCalls: 0, tmTexts: 0 };
const reset = () => Object.assign(stats, { list: 0, read: 0, readBytes: 0, readBy: new Map<string, number>(), fingerprint: 0, fingerprintFiles: 0, termCalls: 0, termTexts: 0, tmCalls: 0, tmTexts: 0 });

function listFolder(root: string): LocalFileEntry[] {
  const entries: LocalFileEntry[] = [];
  const walk = (dir: string) => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) {
        const s = statSync(full);
        entries.push({ path: full, relativePath: full.slice(root.length + 1), name: item.name, sizeBytes: s.size, modifiedAt: s.mtime.toISOString() });
      }
    }
  };
  walk(root);
  return entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function bridgeFor(root: string): LocalFileBridge {
  return {
    kind: 'trados',
    roots: async () => [
      { id: 'reference', label: 'Project', path: root, exists: true },
      { id: 'settings', label: 'Templates', path: '', exists: false },
    ],
    list: async (id) => {
      if (id !== 'reference') return [];
      stats.list++;
      return listFolder(root);
    },
    read: async (file) => {
      const bytes = readFileSync(file);
      stats.read++;
      stats.readBytes += bytes.length;
      stats.readBy.set(file, (stats.readBy.get(file) ?? 0) + 1);
      return new Uint8Array(bytes);
    },
    fingerprint: async (paths): Promise<FileFingerprint[]> => {
      stats.fingerprint++;
      stats.fingerprintFiles += paths.length;
      return paths.map((file) => {
        const bytes = readFileSync(file);
        const s = statSync(file);
        return { path: file, sizeBytes: s.size, modifiedAt: s.mtime.toISOString(), sha256: createHash('sha256').update(bytes).digest('hex') };
      });
    },
  };
}

// Deterministic stand-ins: which texts have a term or a match depends only on the text.
const terminology: TerminologyLookup = {
  lookup: async (_p, _s, _t, texts, onProgress) => {
    stats.termCalls++;
    stats.termTexts += texts.length;
    onProgress(texts.length, texts);
    return new Map(texts.map((t) => [t, t.length % 5 === 0 && t.trim() ? [{ sourceTerm: t.trim().split(/\s+/)[0], targetTerms: ['zzzterm'], termbase: 'TB' }] : []]));
  },
};
const tm: TmLookup = {
  lookup: async (_p, _s, _t, texts, _min, onProgress) => {
    stats.tmCalls++;
    stats.tmTexts += texts.length;
    onProgress(texts.length, texts);
    return { tms: ['TM'], problems: [], matches: new Map(texts.map((t) => [t, t.length % 7 === 0 ? [{ tm: 'TM', score: t.length % 2 ? 100 : 90, context: false, source: t, target: `${t} x` }] : []])) };
  },
};

const heap = () => {
  (globalThis as { gc?: () => void }).gc?.();
  return Math.round(process.memoryUsage().heapUsed / 1048576);
};

const ms = (t: number) => Math.round(t * 10) / 10;

/** A finding without what differs from run to run: ids and times. */
function normalize(issue: Record<string, unknown>) {
  const { id: _id, runId: _run, createdAt: _c, statusChangedAt: _s, ...rest } = issue;
  return rest;
}

const report: Record<string, unknown>[] = [];
const goldenLines: string[] = [];
const checkTimes = new Map<string, number>();
if (options.checks) {
  for (const id of Object.keys(SEGMENT_CHECKS)) {
    const run = SEGMENT_CHECKS[id];
    SEGMENT_CHECKS[id] = (segment, context) => {
      const t = performance.now();
      const out = run(segment, context);
      checkTimes.set(id, (checkTimes.get(id) ?? 0) + performance.now() - t);
      return out;
    };
  }
}

for (const projectFile of options.projects) {
  const folder = path.dirname(projectFile);
  const name = path.basename(projectFile, '.sdlproj');
  const row: Record<string, unknown> = { name };
  try {
    const services = createLocalServices({ host: 'browser', isDesktop: false } as never, bridgeFor(folder), { terminology, tm });
    reset();
    const before = heap();
    let t = performance.now();
    const project = await services.projects.openProject(projectFile);
    row.openColdMs = ms(performance.now() - t);
    row.files = project.files.length;
    row.openReads = stats.read;
    row.openReadMB = Math.round(stats.readBytes / 104857.6) / 10;
    row.openDuplicateReads = [...stats.readBy.values()].reduce((n, c) => n + c - 1, 0);
    row.heapAfterOpenMB = heap() - before;
    reset();
    t = performance.now();
    await services.projects.openProject(projectFile);
    row.openWarmMs = ms(performance.now() - t);
    row.openWarmReads = stats.read;

    const configuration = createDefaultConfiguration();
    // Every check on (AI aside), so the comparison of results covers all of them.
    for (const [id, setting] of Object.entries(configuration.checks)) if (!id.startsWith('ai.')) setting.enabled = true;
    configuration.checks['terminology.tmConsistency'].options = { ...configuration.checks['terminology.tmConsistency'].options, minMatch: 80 };

    const runOnce = async () => {
      reset();
      let progressEvents = 0;
      const started = performance.now();
      const handle = services.engine.startRun({ project, profile: { id: 'perf', name: 'perf' }, configuration, ignoreRules: [], ai: { enabled: false, model: '' } }, () => {
        progressEvents++;
      });
      const outcome = await handle.done;
      return { outcome, runMs: performance.now() - started, progressEvents };
    };
    let first = await runOnce();
    if (first.outcome.status !== 'completed') throw new Error(`run ${first.outcome.status}: ${(first.outcome as { error?: string }).error}`);
    row.runMs = ms(first.runMs);
    row.progressEvents = first.progressEvents;
    row.runReads = stats.read;
    row.runDuplicateReads = [...stats.readBy.values()].reduce((n, c) => n + c - 1, 0);
    row.runListings = stats.list;
    row.fingerprintedFiles = stats.fingerprintFiles;
    row.termTexts = stats.termTexts;
    row.tmTexts = stats.tmTexts;
    row.heapAfterRunMB = heap() - before;
    for (let i = 1; i < (options.repeat ?? 1); i++) {
      const again = await runOnce();
      row.runMs = Math.min(row.runMs as number, ms(again.runMs));
      first = again;
    }
    const done = first.outcome as Extract<typeof first.outcome, { status: 'completed' }>;
    row.segments = done.run.summary.segmentsChecked;
    row.issues = done.issues.length;
    const normalized = done.issues.map((issue) => JSON.stringify(normalize(issue as never)));
    const hash = createHash('sha256').update(normalized.join('\n')).digest('hex').slice(0, 16);
    row.resultHash = hash;
    goldenLines.push(`# ${name} ${normalized.length} ${hash}`);
    if (options.golden) goldenLines.push(...normalized);

    if (options.heavy) {
      const issues = done.issues;
      const time = <T,>(label: string, f: () => T): T => {
        const started = performance.now();
        const out = f();
        row[label] = ms(performance.now() - started);
        return out;
      };
      // The history of ten scans of the project, as the History and Analytics screens build it.
      const entries = Array.from({ length: 10 }, (_, i) => {
        const runId = `run${i}`;
        const at = new Date(Date.UTC(2026, 9, 1 + i)).toISOString();
        return { run: { ...done.run, id: runId, number: i + 1, startedAt: at, completedAt: at }, issues: issues.map((x) => ({ ...x, runId })) };
      });
      const history = time('historyMs', () => buildHistory(entries as never));
      time('compareMs', () => compareRuns(history, 'run9', 'run8'));
      time('analyzeMs', () => analyze(history, EMPTY_ANALYTICS_FILTER, 'run'));
      const filters = { ...EMPTY_FILTERS, search: 'the' };
      const filtered = time('filterMs', () => filterIssues(issues, filters));
      time('facetsMs', () => facetCounts(issues, filters));
      time('fileCountsMs', () => fileFindingCounts(issues, filters));
      time('sortMs', () => sortIssues(filtered, { key: 'file', direction: 'asc' }, new Map(done.run.files.map((f, i) => [f.fileId, i]))));
      time('issuesJsonMs', () => JSON.stringify(issues));
      row.issuesJsonKB = Math.round(JSON.stringify(issues).length / 1024);
    }
  } catch (error) {
    row.error = error instanceof Error ? `${error.message} ${error.stack?.split('\n').slice(1, 4).join(' ')}` : String(error);
  }
  report.push(row);
  if (!options.quiet) console.log(JSON.stringify(row));
}
if (options.checks) {
  const total = [...checkTimes.values()].reduce((a, b) => a + b, 0);
  console.log(`checks total ${ms(total)} ms`);
  for (const [id, time] of [...checkTimes].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${ms(time).toString().padStart(9)} ms  ${((time / total) * 100).toFixed(1).padStart(5)}%  ${id}`);
}
writeFileSync(options.out, JSON.stringify(report, null, 1));
if (options.golden) writeFileSync(options.golden, goldenLines.join('\n'));
