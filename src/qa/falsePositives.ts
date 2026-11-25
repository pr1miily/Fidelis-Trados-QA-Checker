import type { QaIssue } from '../models';
import { stripTags } from '../lib/segmentText';

/*
 * False-positive feedback: a finding the linguist marked as not an error, with an optional explanation. Kept on this
 * computer for later analysis (Settings exports it); QA rules are never changed by it. A later run that reports the
 * same finding again (same file, check, source, translation and message) has it ignored at once, marked as a false
 * positive; a changed translation, source or rule message brings it back.
 */

export interface FalsePositive {
  id: string;
  projectId: string;
  fingerprint: string;
  checkId: string;
  message: string;
  fileName: string;
  segmentNumber: number;
  source: string;
  target: string;
  note?: string;
  at: string;
  runId: string;
}

const norm = (text: string) => stripTags(text).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * What identifies "the same finding" for a false positive: the file, the check, the source text (tags and spacing
 * aside), the translation exactly (tags aside: a spacing error is in the spaces) and the message.
 */
export function falsePositiveKey(issue: Pick<QaIssue, 'fileId' | 'checkId' | 'source' | 'lookupSource' | 'target' | 'lookupTarget' | 'message'>, projectId: string): string {
  const target = (issue.lookupTarget ?? stripTags(issue.target)).normalize('NFC');
  return [projectId, issue.fileId, issue.checkId, norm(issue.lookupSource ?? issue.source), target, norm(issue.message)].join('\u0001');
}

export function recordFalsePositive(issue: QaIssue, projectId: string, note: string | undefined, id: string, at: string): FalsePositive {
  return {
    id,
    projectId,
    fingerprint: falsePositiveKey(issue, projectId),
    checkId: issue.checkId,
    message: issue.message,
    fileName: issue.fileName,
    segmentNumber: issue.segmentNumber,
    source: issue.source,
    target: issue.target,
    note: note?.trim() || undefined,
    at,
    runId: issue.runId,
  };
}

/** A run's findings with those marked false positive before ignored (and marked so); the others unchanged. */
export function applyFalsePositives(issues: QaIssue[], records: FalsePositive[], projectId: string): QaIssue[] {
  const byKey = new Map(records.filter((r) => r.projectId === projectId).map((r) => [r.fingerprint, r]));
  if (byKey.size === 0) return issues;
  return issues.map((issue) => {
    const record = byKey.get(falsePositiveKey(issue, projectId));
    if (!record || issue.status === 'ignored') return issue;
    return { ...issue, status: 'ignored', falsePositiveId: record.id, note: issue.note ?? (record.note ? `False positive: ${record.note}` : undefined) };
  });
}
