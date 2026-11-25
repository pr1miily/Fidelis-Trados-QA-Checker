import type { DocumentSegment } from '../services/types';
import { stripTags } from '../lib/segmentText';
import { parseEditable, toEditable } from './segmentEditing';

/**
 * After an edit on a consistency finding: the other segments of one file that should get the same translation.
 * - 'source' (Inconsistent translation): the other occurrences of the source text.
 * - 'target' (Same translation for different sources): the other occurrences of this source text that had the
 *   old translation; a segment with the old translation but another source keeps it (skipped, with the reason).
 * The text between the tags is copied, so only segments with the same tags qualify; locked or non-editable
 * segments are skipped with the reason.
 */
export type ConsistencyMatch = 'source' | 'target';

export interface ConsistencyPlan {
  edits: { segment: DocumentSegment; texts: string[] }[];
  skipped: { segment: DocumentSegment; reason: string }[];
}

// As the consistency checks compare texts: without tags (emoji tags included), spaces collapsed, case ignored.
const normalize = (text: string) => stripTags(text).replace(/&#x[0-9a-f]+;|&#\d+;/gi, '').replace(/\s+/g, ' ').trim().toLowerCase();
// The same source written with other spaces or end punctuation ("Example voiceover / on-screen text::").
const loose = (text: string) => normalize(text).replace(/[\s.!?;:。！？：；…។៕]+$/u, '').replace(/\s+/g, '');

export function planConsistencyEdit(segments: DocumentSegment[], before: DocumentSegment, after: DocumentSegment, match: ConsistencyMatch, sameFile: boolean): ConsistencyPlan {
  const plan: ConsistencyPlan = { edits: [], skipped: [] };
  const edited = toEditable(after.trados?.tokens ?? []);
  const parsed = parseEditable(edited.text, edited.markers, edited.text);
  if ('error' in parsed) return plan;
  const tags = edited.markers.join(' ');
  for (const segment of segments) {
    if (sameFile && segment.paragraphUnitId === before.paragraphUnitId && segment.id === before.id) continue;
    if (normalize(segment.target) === normalize(after.target)) continue;
    if (match === 'source' && normalize(segment.source) !== normalize(before.source)) continue;
    if (match === 'target') {
      if (normalize(segment.target) !== normalize(before.target)) continue;
      if (loose(segment.source) !== loose(before.source)) {
        plan.skipped.push({ segment, reason: 'has another source text' });
        continue;
      }
    }
    if (segment.locked) plan.skipped.push({ segment, reason: 'locked' });
    else if (!segment.trados?.editable) plan.skipped.push({ segment, reason: segment.trados?.reason ?? 'cannot be edited here' });
    else if (toEditable(segment.trados.tokens).markers.join(' ') !== tags) plan.skipped.push({ segment, reason: 'has other tags' });
    else plan.edits.push({ segment, texts: parsed.texts });
  }
  return plan;
}
