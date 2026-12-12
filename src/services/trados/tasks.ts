import type { TradosProject } from '../../models';
import { base64ToBytes, bytesToBase64 } from '../../lib/printToPdf';
import type { TermHit, TerminologyLookup } from '../../qa/engine/terminology';
import type { TmLookup, TmSearch } from '../../qa/engine/translationMemory';
import type { BatchTaskService, TermbaseService, TranslationMemoryService } from '../types';
import type { TradosBatchResult, TradosBatchTask, TradosHostApi } from './types';

const tradosId = (id: string) => id.replace(/^(prj|f)_/, '');

/** Texts per plugin request: one termbase search per text, each request stays well inside the time limit. */
const TERM_BATCH = 20;

/**
 * Requests in flight at once, for the termbase and for the TM. Measured on GroupShare with the same project and the same
 * findings: a whole QA run of 1,080 segments took 75 s with three, 37 s with six. The plug-in allows six connections to a
 * server (ServerConnections in TradosTerminology.cs), so more than six here would only wait in line.
 */
export const TERM_PARALLEL = 6;

/**
 * Sends the texts in batches, up to TERM_PARALLEL at once. A failure or a cancel (thrown by onProgress) stops the other
 * requests from taking more batches.
 */
async function inBatches(texts: string[], request: (batch: string[]) => Promise<void>, onProgress: (done: number, searched?: string[]) => void): Promise<void> {
  const batches: string[][] = [];
  for (let i = 0; i < texts.length; i += TERM_BATCH) batches.push(texts.slice(i, i + TERM_BATCH));
  let next = 0;
  let done = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && next < batches.length) {
      const batch = batches[next++];
      try {
        await request(batch);
        done += batch.length;
        onProgress(done, batch);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(TERM_PARALLEL, batches.length) }, worker));
}

/** Termbase search through the plugin (TradosTerminology.cs), in batches, up to TERM_PARALLEL at once. */
export function tradosTerminology(host: TradosHostApi): TerminologyLookup {
  return {
    async lookup(project: TradosProject, sourceLanguage: string, targetLanguage: string, texts: string[], onProgress: (done: number, searched?: string[]) => void) {
      const hits = new Map<string, TermHit[]>();
      await inBatches(
        texts,
        async (batch) => {
          const result = await host.searchTerms({ projectId: tradosId(project.id), sourceLanguage, targetLanguage, texts: batch });
          batch.forEach((text, j) => hits.set(text, (result.hits[j] ?? []).map(({ sourceTerm, targetTerms, termbase, forbiddenTerms, definition, details, entryId }) => ({ sourceTerm, targetTerms, termbase, forbiddenTerms, definition, details, ...(entryId !== undefined ? { entryId } : {}) }))));
        },
        onProgress,
      );
      return hits;
    },
  };
}

/** Termbase Management through the plugin (TermbaseManagement.cs). */
export function tradosTermbases(host: TradosHostApi): TermbaseService {
  return {
    list: async (project) => (await host.listTermbases(tradosId(project.id))).termbases,
    index: (project, termbase, language, text) => host.indexTermbase({ projectId: tradosId(project.id), termbase, language, text }),
    entries: (project, termbase, ids) => host.getTermbaseEntries({ projectId: tradosId(project.id), termbase, ids }),
    get: (project, termbase, entryId) => host.getTermbaseEntry({ projectId: tradosId(project.id), termbase, entryId }),
    edit: (project, termbase, entry, changes) => host.editTermbaseEntry({ projectId: tradosId(project.id), termbase, entryId: entry.id, expected: entry.revision ?? '', changes }),
    remove: async (project, termbase, entry) => {
      // Local: its revision in MultiTerm; GroupShare: its signature as Trados read it.
      await host.deleteTermbaseEntry({ projectId: tradosId(project.id), termbase, entryId: entry.id, expected: entry.revision ?? entry.signature });
    },
    addInTrados: (project, termbase, request) => host.addInTrados({ projectId: tradosId(project.id), termbase, ...request }),
    editInTrados: (project, termbase, entry, languages) => host.editInTrados({ projectId: tradosId(project.id), termbase, entryId: entry.id, ...languages }),
    dump: (project, termbase) => host.dumpTermbase({ projectId: tradosId(project.id), termbase }),
    copyFile: async (project, termbase, folder) => (await host.copyTermbaseFile({ projectId: tradosId(project.id), termbase, folder })).path,
    applySync: (project, termbase, request) => host.applyTermbaseSync({ projectId: tradosId(project.id), termbase, ...request }),
    readTermbaseFile: async (data) => (await host.readTermbaseFile(bytesToBase64(data))).mtf,
    convertWorkbook: async (data) => base64ToBytes((await host.convertWorkbook(bytesToBase64(data))).base64),
    openInMultiTerm: async (project, termbase) => {
      await host.openInMultiTerm(tradosId(project.id), termbase);
    },
  };
}

/** Translation Memories screen through the plugin (TranslationMemoryManagement.cs). */
export function tradosTranslationMemories(host: TradosHostApi): TranslationMemoryService {
  const languages = (project: TradosProject, pair: { source: string; target: string }) => ({ projectId: tradosId(project.id), sourceLanguage: pair.source, targetLanguage: pair.target });
  /** A long operation, its progress events passed on while it runs. */
  const withProgress = async <T,>(operationId: string, onProgress: (p: { processed: number; exported: number; total: number }) => void, run: () => Promise<T>): Promise<T> => {
    const unsubscribe = host.onEvent((event) => {
      if (event.event === 'tmExportProgress' && event.exportId === operationId) onProgress({ processed: event.processed ?? 0, exported: event.exported ?? 0, total: event.total ?? 0 });
    });
    try {
      return await run();
    } finally {
      unsubscribe();
    }
  };
  return {
    list: async (project) => (await host.listTms(tradosId(project.id))).pairs,
    // Up to 200 entries a file TM and search, 99 a server TM (TranslationMemoryManagement.ServerMaxResults): the screen says when a TM had more.
    search: (project, pair, tms, text, scope, minScore) => host.searchTmEntries({ ...languages(project, pair), tms, text, scope, minScore, maxResults: 200 }),
    get: (project, pair, entry) => host.getTmEntry({ ...languages(project, pair), tm: entry.tm, id: entry.id, guid: entry.guid }),
    save: (project, pair, entry, change) => host.saveTmEntry({ ...languages(project, pair), tm: entry.tm, id: entry.id, guid: entry.guid, expected: entry.signature, ...change }),
    checkExport: (folder, fileName) => host.checkTmExport({ folder, fileName }),
    export: (project, pair, tm, options, onProgress) => withProgress(options.exportId, onProgress, () => host.exportTm({ ...languages(project, pair), tm, ...options })),
    cancelExport: async (exportId) => (await host.cancelTmExport(exportId)).cancelled,
    browse: (project, pair, tm, pageSize, cursor, filter) => host.browseTm({ ...languages(project, pair), tm, pageSize, ...cursor, ...filter }),
    delete: (project, pair, tm, entries, operationId, onProgress) =>
      withProgress(operationId, onProgress, () => host.deleteTmEntries({ ...languages(project, pair), tm, exportId: operationId, entries: entries.map((e) => ({ id: e.id, guid: e.guid, signature: e.signature })) })),
    duplicates: (project, pair, tm, nearIdentical, operationId, onProgress) =>
      withProgress(operationId, onProgress, () => host.findTmDuplicates({ ...languages(project, pair), tm, exportId: operationId, nearIdentical, max: 5000 })),
    backup: (project, pair, tm, entries, folder, fileName) => host.backupTmEntries({ ...languages(project, pair), tm, folder, fileName, entries: entries.map((e) => ({ id: e.id, guid: e.guid })) }),
  };
}

/** TM search through the plugin (TradosTranslationMemory.cs), in batches. Read-only. */
export function tradosTranslationMemory(host: TradosHostApi): TmLookup {
  return {
    async lookup(project, sourceLanguage, targetLanguage, texts, minScore, onProgress) {
      const search: TmSearch = { tms: [], problems: [], matches: new Map() };
      await inBatches(
        texts,
        async (batch) => {
          const result = await host.searchTm({ projectId: tradosId(project.id), sourceLanguage, targetLanguage, texts: batch, minScore, maxResults: 5 });
          search.tms = result.tms;
          for (const problem of [...result.skipped, ...result.failed]) if (!search.problems.some((p) => p.tm === problem.tm)) search.problems.push(problem);
          batch.forEach((text, j) => search.matches.set(text, result.matches[j] ?? []));
        },
        onProgress,
      );
      return search;
    },
  };
}

/**
 * Starts Trados batch tasks and waits for the plugin's batchFinished event. Tasks can run for
 * minutes (TM updates on GroupShare), so the request only starts them; progress arrives as events.
 */
export function tradosBatchTasks(host: TradosHostApi): BatchTaskService {
  return {
    run(project: TradosProject, tasks: TradosBatchTask[], onProgress: (percent: number, message?: string) => void, fileIds?: string[]) {
      const projectId = tradosId(project.id).toLowerCase();
      return new Promise<TradosBatchResult>((resolve, reject) => {
        const unsubscribe = host.onEvent((event) => {
          if ((event.projectId ?? '').toLowerCase() !== projectId) return;
          if (event.event === 'batchProgress') onProgress(event.percent ?? 0, event.message);
          if (event.event === 'batchFinished' && event.result) {
            unsubscribe();
            resolve(event.result);
          }
        });
        host.runBatchTasks(tradosId(project.id), tasks, fileIds?.map(tradosId)).then(
          (started) => {
            if (!started.started) {
              unsubscribe();
              reject(new Error('Trados did not start the batch tasks.'));
            }
          },
          (error: unknown) => {
            unsubscribe();
            reject(error);
          },
        );
      });
    },
    checkTargets(project, files) {
      return host.checkTargets({ projectId: tradosId(project.id), files: files.map((f) => ({ fileId: tradosId(f.fileId), since: f.since })) });
    },
  };
}
