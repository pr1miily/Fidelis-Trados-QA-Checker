import { create } from 'zustand';
import type { ConfirmationStatistics, ProjectFile, QaProgress, QaRunHandle, QaRunRequest } from '../models';
import { services } from '../services';
import { localStore } from '../services/local/store';
import { makeId } from '../lib/ids';
import { captureProfile, checkBilingual, kindOf, sameLanguage, sha256Hex, unsupportedReason, type ExternalCheck, type ExternalKind, type ExternalProfile, type ExternalRun } from '../qa/externalFiles';
import { activeChecks, checkLabel } from '../qa/configuration';
import { aiRunRequest, useAppStore } from './appStore';

/*
 * QA on external files (QA Run → External files): files outside the selected project, checked with a copy of its
 * configuration. Kept apart from the project: their own queue, runs and history; nothing is added to the project,
 * no project file, review status or run changes, and the files are only read.
 */

export type ExternalStatus = 'checking' | 'accepted' | 'rejected' | 'needsLanguage';

export interface ExternalEntry {
  id: string;
  file: File;
  name: string;
  size: number;
  kind: ExternalKind;
  sha256: string;
  status: ExternalStatus;
  check?: ExternalCheck;
  /** Why it is refused, when the refusal comes before the bilingual check. */
  reasons: string[];
  /** The bilingual text that was checked: the file's own (SDLXLIFF) or Trados' conversion (workbook). */
  bilingual?: string;
  workbook?: Uint8Array<ArrayBuffer>;
  targetLanguage?: string;
  /** The profile copy it was checked against: another copy means checking again. */
  profileKey?: string;
}

const HISTORY_KEY = 'externalRuns';
const HISTORY_LIMIT = 10;
const ZERO: ConfirmationStatistics = { notTranslated: 0, draft: 0, translated: 0, translationRejected: 0, translationApproved: 0, signOffRejected: 0, signedOff: 0 };

interface ExternalState {
  view: 'project' | 'external';
  profile: ExternalProfile | null;
  entries: ExternalEntry[];
  progress: QaProgress | null;
  history: ExternalRun[];
  selectedRunId: string | null;
  setView(view: 'project' | 'external'): void;
  /** Takes a copy of the selected project's configuration; the files are checked against it again. */
  useProject(): Promise<void>;
  add(files: File[]): Promise<void>;
  remove(id: string): void;
  setTarget(id: string, language: string): Promise<void>;
  run(): Promise<void>;
  cancel(): void;
  selectRun(id: string | null): void;
  deleteRun(id: string): void;
}

let handle: QaRunHandle | null = null;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const readBytes = async (file: File) => new Uint8Array(await file.arrayBuffer());

/** SDLXLIFF text: UTF-8 (with or without a byte order mark) or UTF-16 with its mark. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
}

/** The file checked against the profile: its kind, structure, languages and, for a workbook, Trados' conversion. */
async function checkEntry(entry: ExternalEntry, profile: ExternalProfile): Promise<ExternalEntry> {
  const refused = (reasons: string[]): ExternalEntry => ({ ...entry, status: 'rejected', reasons, check: undefined, bilingual: undefined, profileKey: profile.key });
  const unsupported = unsupportedReason(entry.name);
  if (unsupported) return refused([unsupported]);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await readBytes(entry.file);
  } catch (error) {
    return refused([`The file could not be read: ${errorText(error)}`]);
  }
  if ((await sha256Hex(bytes)) !== entry.sha256) return refused(['The file changed since it was added: remove it and add it again.']);
  if (entry.kind === 'sdlxliff') {
    const text = decode(bytes);
    const check = checkBilingual(text, profile);
    return { ...entry, status: check.accepted ? 'accepted' : 'rejected', check, reasons: check.reasons, bilingual: check.accepted ? text : undefined, profileKey: profile.key };
  }
  // A workbook: read only with a project that uses the Bilingual Excel file type, converted by Trados with its settings.
  if (!profile.bilingualExcel) return refused([`${profile.project.name} has no Bilingual Excel file type settings: a workbook is checked with a project that uses the Bilingual Excel file type.`]);
  const convert = services.external?.convertWorkbook;
  if (!convert) return refused(['Bilingual Excel workbooks are converted by Trados’ own file type support: open Fidelis in Trados Studio to check them.']);
  const target = entry.targetLanguage ?? (profile.project.targetLanguages.length === 1 ? profile.project.targetLanguages[0] : undefined);
  if (!target) return { ...entry, status: 'needsLanguage', reasons: ['Choose the target language of the workbook.'], check: undefined, profileKey: profile.key };
  let text: string;
  try {
    text = await convert(profile.project, bytes, target);
  } catch (error) {
    return refused([`Trados could not read it as a Bilingual Excel workbook: ${errorText(error)}`]);
  }
  const check = checkBilingual(text, profile);
  if (check.segments === 0) {
    return refused([`Trados’ Bilingual Excel file type found no rows to translate with ${profile.project.name}’s settings (its source and translation columns): not a bilingual workbook for this project.`]);
  }
  return { ...entry, status: check.accepted ? 'accepted' : 'rejected', check, reasons: check.reasons, bilingual: check.accepted ? text : undefined, workbook: bytes, targetLanguage: target, profileKey: profile.key };
}

export const useExternalStore = create<ExternalState>()((set, get) => {
  const update = (id: string, next: ExternalEntry) => set({ entries: get().entries.map((e) => (e.id === id ? next : e)) });
  const recheck = async (entry: ExternalEntry) => {
    const profile = get().profile;
    if (!profile) return;
    update(entry.id, { ...entry, status: 'checking' });
    const checked = await checkEntry(entry, profile);
    // A newer profile copy, or the file removed, while it was being checked: that result does not count.
    if (get().profile?.key === profile.key && get().entries.some((e) => e.id === entry.id)) update(entry.id, checked);
  };
  const persist = (history: ExternalRun[]) => {
    set({ history });
    localStore.write(HISTORY_KEY, history);
  };

  return {
    view: 'project',
    profile: null,
    entries: [],
    progress: null,
    history: localStore.read<ExternalRun[]>(HISTORY_KEY, []),
    selectedRunId: null,

    setView(view) {
      set({ view });
    },

    async useProject() {
      const app = useAppStore.getState();
      const project = app.project;
      if (!project) {
        app.toast({ tone: 'info', title: 'Select a Trados project first', description: 'External files are checked with the configuration of the selected project.' });
        return;
      }
      if (get().progress?.phase === 'running') return;
      const profile = app.profiles.find((p) => p.id === app.activeProfileId);
      const modified = profile ? JSON.stringify(profile.configuration) !== JSON.stringify(app.config) : false;
      let excel = false;
      try {
        excel = Boolean(await services.external?.bilingualExcel(project));
      } catch {
        // The project's settings could not be read: workbooks are refused with that reason.
      }
      set({ profile: captureProfile(project, { id: profile?.id ?? 'custom', name: `${profile?.name ?? 'Custom'}${modified ? ' (modified)' : ''}` }, app.config, app.ignoreRules, excel) });
      await Promise.all(get().entries.map(recheck));
    },

    async add(files) {
      if (!get().profile) await get().useProject();
      if (!get().profile) return;
      for (const file of files) {
        let sha256 = '';
        let reasons: string[] = [];
        try {
          sha256 = await sha256Hex(await readBytes(file));
        } catch (error) {
          reasons = [`The file could not be read: ${errorText(error)}`];
        }
        const duplicate = sha256 && get().entries.find((e) => e.sha256 === sha256);
        if (duplicate) reasons = [`The same file (same SHA-256) is already in the list as ${duplicate.name}.`];
        const entry: ExternalEntry = { id: makeId('ext'), file, name: file.name, size: file.size, kind: kindOf(file.name), sha256, status: reasons.length ? 'rejected' : 'checking', reasons };
        set({ entries: [...get().entries, entry] });
        if (!reasons.length) await recheck(entry);
      }
    },

    remove(id) {
      if (get().progress?.phase === 'running') return;
      set({ entries: get().entries.filter((e) => e.id !== id) });
    },

    async setTarget(id, language) {
      const entry = get().entries.find((e) => e.id === id);
      if (entry) await recheck({ ...entry, targetLanguage: language });
    },

    async run() {
      const app = useAppStore.getState();
      const profile = get().profile;
      if (!profile || !services.external || get().progress?.phase === 'running') return;
      if (app.activeRun?.progress.phase === 'running') {
        app.toast({ tone: 'info', title: 'A project QA run is in progress', description: 'Run the external files when it has finished.' });
        return;
      }
      // Checked again just before the run: the profile copy they were checked against, and unchanged files.
      for (const entry of get().entries.filter((e) => e.status === 'accepted')) await recheck(entry);
      const ready = get().entries.filter((e) => e.status === 'accepted' && e.profileKey === profile.key && e.check);
      if (ready.length === 0) {
        app.toast({ tone: 'warning', title: 'No file is ready for QA', description: 'Add SDLXLIFF files or bilingual workbooks that pass the checks.' });
        return;
      }
      const external = services.external;
      const path = (e: ExternalEntry) => `external://${e.sha256}/${e.name}`;
      const byFileId = new Map<string, ExternalEntry>();
      // Ids of their own: an external finding can never be taken for one of a project file.
      const files: ProjectFile[] = ready.map((e) => {
        const target = profile.project.targetLanguages.find((l) => sameLanguage(l, e.check!.targetLanguage)) ?? e.check!.targetLanguage!;
        const file: ProjectFile = {
          id: `ext_${e.sha256.slice(0, 16)}`,
          name: e.name,
          path: path(e),
          targetLanguage: target,
          wordCount: 0,
          segmentCount: e.check!.segments,
          lockedSegments: 0,
          confirmation: { ...ZERO },
          lastModified: new Date(e.file.lastModified).toISOString(),
          sizeBytes: e.size,
          fileType: e.check!.fileType,
        };
        byFileId.set(file.id, e);
        return file;
      });
      const number = get().history.reduce((max, r) => Math.max(max, r.number), 0) + 1;
      // AI review as for a project run (AI Settings, the provider allowed), only when the profile has AI checks.
      const wantsAi = activeChecks(profile.configuration, true).some((c) => c.categoryId === 'ai');
      const ai: QaRunRequest['ai'] = wantsAi ? await aiRunRequest('the QA run on external files') : { enabled: false, reason: 'No AI check is enabled in the QA profile' };
      if (get().progress?.phase === 'running') return;
      useAppStore.setState({ externalRunning: true });
      handle = services.engine.startRun(
        {
          project: { ...profile.project, files },
          profile: { id: profile.profileId, name: profile.profileName },
          configuration: structuredClone(profile.configuration),
          ignoreRules: profile.ignoreRules,
          ai,
          source: {
            load: (file) => external.input(profile.project, file, byFileId.get(file.id)!.bilingual!, byFileId.get(file.id)!.workbook),
            // Read again from the user's file: a file changed during the run is reported, as for project files.
            fingerprint: (paths) =>
              Promise.all(
                paths.map(async (p) => {
                  const entry = ready.find((e) => path(e) === p);
                  if (!entry) return { path: p };
                  try {
                    return { path: p, sha256: await sha256Hex(await readBytes(entry.file)), sizeBytes: entry.size };
                  } catch {
                    return { path: p };
                  }
                }),
              ),
            runNumber: number,
          },
        },
        (progress) => set({ progress }),
      );
      const outcome = await handle.done;
      handle = null;
      useAppStore.setState({ externalRunning: false });
      if (outcome.status !== 'completed') {
        app.toast({ tone: outcome.status === 'cancelled' ? 'info' : 'error', title: outcome.status === 'cancelled' ? 'External QA run cancelled' : 'External QA run failed', description: outcome.status === 'failed' ? outcome.error : 'No results were kept.' });
        return;
      }
      const { run, issues } = outcome;
      const failed = new Map((run.failedFiles ?? []).map((f) => [f.fileId, f.error]));
      const active = new Set(activeChecks(profile.configuration, ai.enabled).map((c) => c.checkId));
      const result: ExternalRun = {
        id: run.id,
        number,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        profile: {
          projectId: profile.project.id,
          projectName: profile.project.name,
          profileName: profile.profileName,
          capturedAt: profile.capturedAt,
          sourceLanguage: profile.project.sourceLanguage,
          resources: (profile.project.resources ?? []).filter((r) => r.enabled && (r.kind === 'termbase' || r.kind === 'translationMemory')).map((r) => r.name),
          ai: ai.enabled ? (ai.via ?? ai.model) : undefined,
        },
        files: files.map((f) => {
          const entry = byFileId.get(f.id)!;
          return {
            fileId: f.id,
            name: f.name,
            sha256: entry.sha256,
            kind: entry.kind,
            sourceLanguage: entry.check!.sourceLanguage ?? profile.project.sourceLanguage,
            targetLanguage: f.targetLanguage,
            segments: entry.check!.segments,
            findings: issues.filter((i) => i.fileId === f.id && i.status !== 'ignored').length,
            error: failed.get(f.id),
          };
        }),
        // Kept small enough for the app's storage: the finding, not its neighbours.
        issues: issues.map(({ context: _context, relatedSegments: _related, ...issue }) => issue),
        skipped: (get().progress?.stages ?? []).filter((s) => s.status === 'skipped').map((s) => `${s.label}: ${s.detail ?? 'skipped'}`),
        // The separate TM and termbase checks of the profile: one that is off is said, never taken for passed.
        notes: [
          ...(active.has('terminology.tmConsistency') ? [] : ['TM consistency check is off in the QA profile: the translation memories were not searched']),
          ...(active.has('terminology.termbase') ? [] : ['Termbase check is off in the QA profile: the termbases were not searched']),
          ...((run.engineMeta?.notes as string[] | undefined) ?? []),
        ],
        checkLabels: Object.fromEntries([...new Set(issues.map((i) => i.checkId))].map((id) => [id, checkLabel(id, profile.configuration.customRules)])),
      };
      persist([result, ...get().history].slice(0, HISTORY_LIMIT));
      set({ selectedRunId: result.id });
    },

    cancel() {
      handle?.cancel();
    },

    selectRun(id) {
      set({ selectedRunId: id });
    },

    deleteRun(id) {
      persist(get().history.filter((r) => r.id !== id));
      if (get().selectedRunId === id) set({ selectedRunId: null });
    },
  };
});
