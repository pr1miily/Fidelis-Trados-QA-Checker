import type { IgnoreRule, QaConfiguration, QaIssue, TradosProject } from '../models';
import { readSdlXliff } from '../data/sdlxliff';
import { cloneConfiguration } from './configuration';

/*
 * External files: bilingual files that are not in the selected Trados project, checked with that project's QA
 * configuration. The project's configuration is copied once into a profile; the files never change it, are never
 * added to the project, and their findings are kept apart from the project's runs.
 */

/** The configuration external files are checked with: a copy of the selected project's, taken at one moment. */
export interface ExternalProfile {
  /** Changes whenever a new copy is taken: files checked against another copy must be checked again. */
  key: string;
  project: TradosProject;
  profileId: string;
  profileName: string;
  configuration: QaConfiguration;
  ignoreRules: IgnoreRule[];
  capturedAt: string;
  /** The file types of the project's files (Trados names, "Bilingual Excel v 1.0.0.0"). */
  fileTypes: string[];
  /** The project has Bilingual Excel file type settings: workbooks can be converted with them. */
  bilingualExcel: boolean;
}

export function captureProfile(
  project: TradosProject,
  profile: { id: string; name: string },
  configuration: QaConfiguration,
  ignoreRules: IgnoreRule[],
  bilingualExcel: boolean,
  now = new Date(),
): ExternalProfile {
  return {
    key: `${project.id}@${now.toISOString()}`,
    project: structuredClone(project),
    profileId: profile.id,
    profileName: profile.name,
    configuration: cloneConfiguration(configuration),
    ignoreRules: structuredClone(ignoreRules),
    capturedAt: now.toISOString(),
    fileTypes: [...new Set(project.files.map((f) => f.fileType).filter((t): t is string => Boolean(t)))],
    bilingualExcel,
  };
}

export type ExternalKind = 'sdlxliff' | 'workbook' | 'unsupported';

export function kindOf(name: string): ExternalKind {
  const lower = name.toLowerCase();
  return lower.endsWith('.sdlxliff') ? 'sdlxliff' : lower.endsWith('.xlsx') ? 'workbook' : 'unsupported';
}

/** Why a file of this name is not taken (null: it may be, once checked). */
export function unsupportedReason(name: string): string | null {
  const lower = name.toLowerCase();
  if (kindOf(name) !== 'unsupported') return null;
  if (lower.endsWith('.xls')) return 'An Excel 97–2003 workbook (.xls): save it as .xlsx in Excel and add that.';
  if (lower.endsWith('.xlf') || lower.endsWith('.xliff')) return 'An XLIFF file that is not SDLXLIFF: open it in Trados Studio and use the bilingual file Trados makes (.sdlxliff).';
  return 'Not an SDLXLIFF file or a bilingual Excel workbook (.xlsx).';
}

export interface ExternalCheck {
  accepted: boolean;
  /** Why the file is refused (empty: accepted). */
  reasons: string[];
  /** Accepted, but with limits the user should know. */
  warnings: string[];
  sourceLanguage?: string;
  targetLanguage?: string;
  segments: number;
  fileType?: string;
}

export const sameLanguage = (a: string | undefined, b: string | undefined) => Boolean(a && b && a.replace(/_/g, '-').toLowerCase() === b.replace(/_/g, '-').toLowerCase());

const SDL_NAMESPACE = /xmlns:sdl\s*=\s*["']http:\/\/sdl\.com\/FileTypes\/SdlXliff\/1\.0["']/;

/**
 * A bilingual file (an SDLXLIFF, or the SDLXLIFF Trados made of a workbook) checked against the profile: Trados'
 * SDLXLIFF structure, the source language and a target language of the project (and of the QA profile's language
 * scope), segmented content, and the file type. The project the file came from does not matter.
 */
export function checkBilingual(text: string, profile: ExternalProfile): ExternalCheck {
  const refuse = (reason: string): ExternalCheck => ({ accepted: false, reasons: [reason], warnings: [], segments: 0 });
  if (!SDL_NAMESPACE.test(text.slice(0, 4000))) return refuse('Not an SDLXLIFF file: it has no SDL XLIFF namespace, so it was not made by Trados.');
  let document: ReturnType<typeof readSdlXliff>;
  try {
    document = readSdlXliff(text);
  } catch (error) {
    return refuse(`The file is not well-formed XML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const { project } = profile;
  const reasons: string[] = [];
  const warnings: string[] = [];
  const source = document.sourceLanguage;
  const target = document.targetLanguage;
  if (!source || !target) reasons.push('The file names no source or target language.');
  else {
    if (!sameLanguage(source, project.sourceLanguage)) reasons.push(`Its source language ${source} is not the source language of ${project.name} (${project.sourceLanguage}).`);
    if (!project.targetLanguages.some((l) => sameLanguage(l, target))) reasons.push(`Its target language ${target} is not a target language of ${project.name} (${project.targetLanguages.join(', ')}).`);
    const scope = profile.configuration.scope.targetLanguages;
    if (scope.length > 0 && !scope.some((l) => sameLanguage(l, target))) reasons.push(`The QA profile checks ${scope.join(', ')} only, not ${target}.`);
  }
  if (document.segments.length === 0) reasons.push('It has no segmented content: prepare the file in Trados Studio first.');
  const fileType = document.fileTypeId;
  if (fileType && profile.fileTypes.length > 0 && !profile.fileTypes.includes(fileType)) {
    warnings.push(`Its file type (${fileType}) is not one of ${project.name}'s files: settings of the project for that file type do not apply; QA reads the bilingual content as Trados wrote it.`);
  }
  return { accepted: reasons.length === 0, reasons, warnings, sourceLanguage: source, targetLanguage: target, segments: document.segments.length, fileType };
}

/** SHA-256 of a file's bytes, as hexadecimal. */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A QA run on external files, kept in its own history (never with the project's runs). */
export interface ExternalRun {
  id: string;
  number: number;
  startedAt: string;
  completedAt: string;
  /** resources: the TMs and termbases of the profile's project (enabled); ai: who reviewed, when AI review ran. */
  profile: { projectId: string; projectName: string; profileName: string; capturedAt: string; sourceLanguage: string; resources?: string[]; ai?: string };
  files: { fileId: string; name: string; sha256: string; kind: ExternalKind; sourceLanguage: string; targetLanguage: string; segments: number; findings: number; error?: string }[];
  issues: QaIssue[];
  /** Checks that did not run (no termbase, TM lookups unavailable, AI) with the reason. */
  skipped: string[];
  /** What else the run reported: a TM or termbase that could not be searched, checks off in the QA profile, AI notes. */
  notes?: string[];
  /** The checks' names at the time of the run (custom rules have the profile's names). */
  checkLabels?: Record<string, string>;
}

/**
 * Verified: a rule-based finding (a 100% TM match with another target, a forbidden or missing termbase term, a tag,
 * number or spacing error). Suggestion: something to check, not established: an AI finding, or a difference from a
 * fuzzy TM match (it translates another text).
 */
export type FindingKind = 'verified' | 'suggestion';

export function findingKind(issue: Pick<QaIssue, 'origin' | 'reference'>): FindingKind {
  if (issue.origin === 'ai') return 'suggestion';
  return issue.reference?.kind === 'tm' && !issue.reference.exact ? 'suggestion' : 'verified';
}

export const FINDING_KIND_LABEL: Record<FindingKind, string> = { verified: 'Verified finding', suggestion: 'Suggestion to review' };

/** The TM match or termbase entry of a finding, in words, for reports and the details. */
export function referenceText(issue: Pick<QaIssue, 'reference'>): string {
  const r = issue.reference;
  if (!r) return '';
  if (r.kind === 'tm') return `TM ${r.resource}${r.score !== undefined ? ` (${r.score}%)` : ''}: “${r.source}” → “${r.target ?? ''}”`;
  const parts = [`Termbase ${r.resource}: “${r.source}”`];
  if (r.terms?.length) parts.push(`approved ${r.terms.map((t) => `“${t}”`).join(', ')}`);
  if (r.forbidden?.length) parts.push(`forbidden ${r.forbidden.map((t) => `“${t}”`).join(', ')}`);
  if (r.definition) parts.push(`definition: ${r.definition}`);
  return parts.join(' · ');
}

const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' } as const;
const STATUS_LABEL = { open: 'Open', reviewed: 'Reviewed', ignored: 'Ignored' } as const;

/** Where the segment is: its number, its ID when it is not the number, and the Excel cell of a workbook. */
function segmentReference(issue: QaIssue): string {
  const id = issue.segmentId && issue.segmentId !== String(issue.segmentNumber) ? ` (ID ${issue.segmentId})` : '';
  const ref = issue.sourceRef;
  const cell = ref ? ` · ${ref.sheet ? `${ref.sheet} ` : ''}${ref.sourceCell ?? `row ${ref.row}`}${ref.targetCell ? ` → ${ref.targetCell}` : ''}` : '';
  return `Segment ${issue.segmentNumber}${id}${cell}`;
}

const FINDING_HEADER = [
  'File',
  'SHA-256',
  'Language pair',
  'Segment',
  'Segment reference',
  'Finding type',
  'Severity',
  'Category',
  'Check',
  'Finding',
  'Detail',
  'Expected',
  'Source',
  'Target',
  'Suggested correction (not applied)',
  'Resource type',
  'Resource',
  'Match %',
  'Reference source',
  'Reference target / approved terms',
  'Forbidden terms',
  'Definition',
  'Origin',
  'Status',
  'Configuration profile',
  'QA run date',
];

/**
 * The report of an external run: the run and its files (with fingerprints), every finding with its file's details,
 * its suggested correction and its TM or termbase reference, verified findings told apart from suggestions, and what
 * was not checked. Built from the run's record only: the files are never opened or changed for it.
 */
export function externalReportTables(run: ExternalRun, categoryName: (id: QaIssue['categoryId']) => string = (id) => id): { name: string; header: string[]; rows: string[][] }[] {
  const pair = (f: ExternalRun['files'][number]) => `${f.sourceLanguage} → ${f.targetLanguage}`;
  const byId = new Map(run.files.map((f) => [f.fileId, f]));
  const profile = `${run.profile.projectName} · ${run.profile.profileName}`;
  return [
    {
      name: 'Run',
      header: ['File', 'Type', 'SHA-256', 'Language pair', 'Segments', 'Findings', 'Result', 'Configuration profile', 'Profile taken', 'TMs and termbases', 'AI review', 'QA run date'],
      rows: run.files.map((f) => [
        f.name,
        f.kind === 'workbook' ? 'Bilingual Excel workbook' : 'SDLXLIFF',
        f.sha256,
        pair(f),
        String(f.segments),
        String(f.findings),
        f.error ? `Not checked: ${f.error}` : f.findings > 0 ? 'Findings' : 'Passed',
        profile,
        run.profile.capturedAt,
        (run.profile.resources ?? []).join(', '),
        run.profile.ai ?? 'Not run',
        run.completedAt,
      ]),
    },
    {
      name: 'Findings',
      header: FINDING_HEADER,
      rows: run.issues.map((i) => {
        const file = byId.get(i.fileId);
        const r = i.reference;
        return [
          i.fileName,
          file?.sha256 ?? '',
          file ? pair(file) : '',
          String(i.segmentNumber),
          segmentReference(i),
          FINDING_KIND_LABEL[findingKind(i)],
          SEVERITY_LABEL[i.severity],
          categoryName(i.categoryId),
          run.checkLabels?.[i.checkId] ?? i.checkId,
          i.message,
          i.detail,
          i.expected,
          i.source,
          i.target,
          i.suggestion ?? '',
          r ? (r.kind === 'tm' ? 'Translation memory' : 'Termbase') : '',
          r?.resource ?? '',
          r?.score !== undefined ? String(r.score) : '',
          r?.source ?? '',
          r ? (r.kind === 'tm' ? (r.target ?? '') : (r.terms ?? []).join('; ')) : '',
          (r?.forbidden ?? []).join('; '),
          r?.definition ?? '',
          i.origin === 'ai' ? `AI${i.aiModel ? ` (${i.aiModel})` : ''}${i.aiConfidence !== undefined ? ` · confidence ${Math.round(i.aiConfidence * 100)}%` : ''}` : 'Rule',
          STATUS_LABEL[i.status],
          profile,
          run.completedAt,
        ];
      }),
    },
    {
      name: 'Not checked',
      header: ['What', 'Reason'],
      rows: [
        ...run.skipped.map((text) => ['Check not run', text]),
        ...(run.notes ?? []).map((text) => ['Note', text]),
        ...run.files.filter((f) => f.error).map((f) => [`File ${f.name}`, f.error!]),
      ],
    },
  ];
}

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The HTML (and PDF) report of an external run: the same content as the Excel report, for reading or printing. */
export function externalReportHtml(run: ExternalRun, style: string, appName: string, categoryName: (id: QaIssue['categoryId']) => string = (id) => id): string {
  const [files, findings, notChecked] = externalReportTables(run, categoryName);
  const verified = run.issues.filter((i) => findingKind(i) === 'verified').length;
  const table = (header: string[], rows: string[][], cls = '') =>
    `<table class="${cls}"><thead><tr>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const pick = (names: string[]) => {
    const at = names.map((n) => findings.header.indexOf(n));
    return { header: names, rows: findings.rows.map((r) => at.map((i) => r[i])) };
  };
  const list = pick(['File', 'Segment reference', 'Finding type', 'Severity', 'Check', 'Finding', 'Source', 'Target', 'Suggested correction (not applied)', 'Resource', 'Reference target / approved terms', 'Status']);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>External QA report · Run #${run.number}</title>
<style>
${style}
  table.ext td { font-size: 12px; overflow-wrap: anywhere; }
</style></head>
<body>
<header>
  <h1>External QA report · Run #${run.number}</h1>
  <div class="meta">
    <span>${esc(run.completedAt)}</span><span>Configuration: ${esc(run.profile.projectName)} · ${esc(run.profile.profileName)} (taken ${esc(run.profile.capturedAt)})</span>
    <span>${run.issues.length} findings: ${verified} verified, ${run.issues.length - verified} suggestions to review</span>
  </div>
  <div class="note">Generated by ${esc(appName)}. The files were only read: suggested corrections and TM / termbase references are for correcting the files in their own translation environment; nothing was applied to them.</div>
</header>
<section><h2>Files</h2>${table(files.header, files.rows, 'ext')}</section>
<section><h2>Findings</h2>${table(list.header, list.rows, 'ext')}</section>
${notChecked.rows.length ? `<section><h2>Not checked</h2>${table(notChecked.header, notChecked.rows, 'ext')}</section>` : ''}
</body></html>`;
}
