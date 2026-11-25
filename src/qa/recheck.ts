import type { QaIssue, SegmentConfirmationLevel } from '../models';

/** A segment as it is in the saved file after an edit. */
export interface RecheckedSegment {
  paragraphUnitId: string;
  id: string;
  source: string;
  target: string;
  /** The target without its tags (QaIssue.lookupTarget). */
  lookupTarget?: string;
  status: SegmentConfirmationLevel;
}

/** Fresh findings of edited segments, from the checks that can run on one segment. */
export interface RecheckResult {
  fileId: string;
  /** Checks that were run again; findings of other checks (project-wide, AI) are kept until the next run. */
  checkIds: string[];
  segments: RecheckedSegment[];
  issues: QaIssue[];
}

/** Findings renamed since runs were saved: a re-check finding the same problem keeps the saved finding. */
const RENAMED: Record<string, string> = { 'Translation differs from the TM': 'TM target inconsistency' };

export const segmentEditKey =(fileId: string, paragraphUnitId: string, segmentId: string) => `${fileId}\u0001${paragraphUnitId}\u0001${segmentId}`;

/**
 * Puts re-checked findings into a run's findings. For the re-run checks of a re-checked segment, a finding
 * found again keeps its id, review status and note (a fixed one is reopened); one not found again is fixed:
 * kept as Reviewed with fixedAt, showing the new text; a new one is added. Findings of other checks stay,
 * showing the segment's current text (their highlights pointed at the old text, so they are dropped where
 * the text changed).
 */
export function mergeRechecked(existing: QaIssue[], result: RecheckResult): { issues: QaIssue[]; fixed: number; added: number } {
  const content = new Map(result.segments.map((s) => [segmentEditKey(result.fileId, s.paragraphUnitId, s.id), s]));
  const rerun = new Set(result.checkIds);
  const findingKey = (i: QaIssue) => `${segmentEditKey(i.fileId, i.paragraphUnitId, i.segmentId)}\u0001${i.checkId}\u0001${RENAMED[i.message] ?? i.message}`;
  const fresh = new Map<string, QaIssue[]>();
  for (const issue of result.issues) fresh.set(findingKey(issue), [...(fresh.get(findingKey(issue)) ?? []), issue]);
  // A check can find several places in one segment: the same description wins, then the nearest place.
  const at = (i: QaIssue) => (i.targetHighlights[0] ?? i.sourceHighlights[0])?.start ?? 0;
  const take = (issue: QaIssue) => {
    const candidates = fresh.get(findingKey(issue));
    if (!candidates?.length) return undefined;
    const distance = (c: QaIssue) => (c.detail === issue.detail ? 0 : 1e9) + Math.abs(at(c) - at(issue));
    const best = candidates.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    candidates.splice(candidates.indexOf(best), 1);
    return best;
  };

  let fixed = 0;
  const now = new Date().toISOString();
  const issues: QaIssue[] = [];
  for (const issue of existing) {
    const segment = content.get(segmentEditKey(issue.fileId, issue.paragraphUnitId, issue.segmentId));
    if (!segment) {
      issues.push(issue);
    } else if (rerun.has(issue.checkId) && issue.origin !== 'ai') {
      const match = take(issue);
      if (!match) {
        if (!issue.fixedAt) fixed++;
        issues.push({
          ...issue,
          status: 'reviewed',
          statusChangedAt: issue.fixedAt ? issue.statusChangedAt : now,
          note: issue.note || 'Fixed by edit',
          fixedAt: issue.fixedAt ?? now,
          ignoredByRuleId: undefined,
          source: segment.source,
          target: segment.target,
          lookupTarget: segment.lookupTarget,
          segmentStatus: segment.status,
          sourceHighlights: [],
          targetHighlights: [],
          suggestion: undefined,
        });
        continue;
      }
      // An ignore rule decides for the fresh finding; otherwise the reviewer's status stays (a fixed one is open again).
      const status = match.ignoredByRuleId ? match.status : issue.ignoredByRuleId || issue.fixedAt ? 'open' : issue.status;
      issues.push({ ...match, id: issue.id, status, ignoredByRuleId: match.ignoredByRuleId, note: issue.fixedAt && issue.note === 'Fixed by edit' ? undefined : issue.note });
    } else {
      const sourceChanged = segment.source !== issue.source;
      const targetChanged = segment.target !== issue.target;
      issues.push({
        ...issue,
        source: segment.source,
        target: segment.target,
        lookupTarget: segment.lookupTarget,
        segmentStatus: segment.status,
        sourceHighlights: sourceChanged ? [] : issue.sourceHighlights,
        targetHighlights: targetChanged ? [] : issue.targetHighlights,
      });
    }
  }
  let added = 0;
  for (const rest of fresh.values()) {
    for (const issue of rest) {
      issues.push({ ...issue, addedAt: now });
      added++;
    }
  }
  return { issues, fixed, added };
}
