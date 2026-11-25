import type { ProjectFile, QaIssue, SegmentConfirmationLevel, TradosProject } from '../../models';
import { tokenizeSegment } from '../../lib/segmentText';
import { applyDecisions } from '../../qa/trackedChanges';
import type { TradosToken, TradosTrackedChange } from '../trados/types';
import type { DocumentSegment, DocumentService } from '../types';
import type { MockResultsRepository } from './mockResultsRepository';

/**
 * Demo documents: the segments of the latest demo run's findings, editable in memory so the Translation
 * screen and Edit translation can be tried. Nothing is written to any file; edits last until the page reloads.
 * One segment of the project's first file has tracked changes (a fictional reviewer's insertion and deletion), so
 * their review can be tried too.
 */
export function createMockDocuments(results: MockResultsRepository): DocumentService {
  const edits = new Map<string, { target: string; confirmation: SegmentConfirmationLevel }>();
  const tracked = new Map<string, { review: TradosToken[]; changes: TradosTrackedChange[] }>();
  const seeded = new Set<string>();
  const keyOf = (fileId: string, paragraphUnitId: string, id: string) => `${fileId}\u0001${paragraphUnitId}\u0001${id}`;
  const tokens = (text: string): TradosToken[] =>
    tokenizeSegment(text).map((t) =>
      t.kind === 'text' ? { t: 'text', v: t.text } : t.kind === 'placeholder' || t.text.endsWith('/>') || t.text.startsWith('&#') ? { t: 'ph', v: t.text } : { t: t.text.startsWith('</') ? 'end' : 'start', v: t.text },
    );
  const toDocument = (fileId: string, issue: QaIssue): DocumentSegment => {
    const edit = edits.get(keyOf(fileId, issue.paragraphUnitId, issue.segmentId));
    const target = edit?.target ?? issue.target;
    return {
      paragraphUnitId: issue.paragraphUnitId,
      id: issue.segmentId,
      source: issue.source,
      target,
      confirmation: edit?.confirmation ?? issue.segmentStatus,
      locked: issue.locked,
      modified: false,
      savedTarget: target,
      trados: trackedTrados(keyOf(fileId, issue.paragraphUnitId, issue.segmentId), target, issue.locked),
    };
  };
  const trackedTrados = (key: string, target: string, locked: boolean): NonNullable<DocumentSegment['trados']> => {
    const changes = tracked.get(key);
    const base = { tokens: tokens(target), editable: !locked, reason: locked ? 'it is locked' : undefined, inEditor: false };
    if (!changes) return { ...base, signature: target };
    return { ...base, editable: false, reason: locked ? base.reason : 'it has tracked changes to review', signature: `${target}${JSON.stringify(changes.changes)}`, changes: changes.changes, review: changes.review };
  };
  // The first plain segment of the first file: its last word inserted by the reviewer, its first word deleted after it.
  const seed = (project: TradosProject, file: ProjectFile, issues: QaIssue[]) => {
    if (seeded.has(project.id) || file.id !== project.files[0]?.id) return;
    seeded.add(project.id);
    const issue = [...issues].sort((a, b) => Number(a.segmentId) - Number(b.segmentId)).find((i) => !i.locked && /^[^<>{}&%]+ [^<>{}&%s]+$/.test(i.target));
    if (!issue) return;
    const cut = issue.target.lastIndexOf(' ');
    const first = issue.target.split(' ')[0];
    const reviewer = { author: 'Demo reviewer', date: '2026-10-27 14:05' };
    tracked.set(keyOf(file.id, issue.paragraphUnitId, issue.segmentId), {
      review: [
        { t: 'text', v: issue.target.slice(0, cut + 1) },
        { t: 'text', v: issue.target.slice(cut + 1), rev: 0 },
        { t: 'text', v: ` ${first}`, rev: 1 },
      ],
      changes: [
        { index: 0, type: 'insert', text: issue.target.slice(cut + 1), ...reviewer },
        { index: 1, type: 'delete', text: ` ${first}`, ...reviewer },
      ],
    });
  };
  const latestIssues = async (project: TradosProject, file: ProjectFile) => {
    const run = results
      .allRuns()
      .filter((r) => r.projectId === project.id)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    return run ? (await results.getIssues(run.id)).filter((i) => i.fileId === file.id) : [];
  };
  const write = (file: ProjectFile, segment: DocumentSegment, texts: string[], confirmation: SegmentConfirmationLevel): DocumentSegment => {
    // The text between the tags is replaced; the tags stay in their order.
    const tags = (segment.trados?.tokens ?? tokens(segment.target)).filter((t) => t.t !== 'text');
    const target = tags.reduce((out, tag, i) => out + tag.v + (texts[i + 1] ?? ''), texts[0] ?? '');
    edits.set(keyOf(file.id, segment.paragraphUnitId, segment.id), { target, confirmation });
    return { ...segment, target, savedTarget: target, confirmation, trados: segment.trados && { ...segment.trados, tokens: tokens(target), signature: target } };
  };
  const NOT_WRITTEN = 'nowhere: demo data is not written to any file';

  return {
    canEdit: true,
    async getSegments(project, file) {
      const unique = new Map<string, DocumentSegment>();
      const issues = await latestIssues(project, file);
      seed(project, file, issues);
      for (const issue of issues) {
        const key = keyOf(file.id, issue.paragraphUnitId, issue.segmentId);
        if (!unique.has(key)) unique.set(key, toDocument(file.id, issue));
      }
      return { origin: 'file', isDirty: false, segments: [...unique.values()].sort((a, b) => Number(a.id) - Number(b.id)) };
    },
    async updateSegment(_project, file, segment, texts, confirmation) {
      return { segment: write(file, segment, texts, confirmation), isDirty: false, backup: NOT_WRITTEN };
    },
    async updateSegments(_project, file, list) {
      return { segments: list.map((e) => write(file, e.segment, e.texts, e.confirmation)), isDirty: false, backup: NOT_WRITTEN };
    },
    async setStatus(_project, file, segments, confirmation) {
      for (const s of segments) edits.set(keyOf(file.id, s.paragraphUnitId, s.id), { target: s.target, confirmation });
      return { isDirty: false, backup: NOT_WRITTEN };
    },
    async reviewChanges(_project, file, segment, decisions) {
      const key = keyOf(file.id, segment.paragraphUnitId, segment.id);
      const current = tracked.get(key);
      if (!current || segment.trados?.signature !== trackedTrados(key, segment.target, segment.locked).signature) throw new Error('The segment changed after you started reviewing it. Reload it and review it again.');
      const next = applyDecisions(current.review, current.changes, decisions);
      if (next.changes.length > 0) tracked.set(key, { review: next.review, changes: next.changes });
      else tracked.delete(key);
      const target = next.target.map((t) => t.v).join('');
      edits.set(key, { target, confirmation: segment.confirmation });
      return { segment: { ...segment, target, savedTarget: target, trados: trackedTrados(key, target, segment.locked) }, isDirty: false, backup: NOT_WRITTEN };
    },
    async saveDocument() {
      return { isDirty: false };
    },
    async openInEditor() {
      throw new Error('The demo has no Trados Editor. Inside Trados Studio this opens the file in the Editor.');
    },
  };
}
