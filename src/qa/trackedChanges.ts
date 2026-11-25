import type { TradosToken, TradosTrackedChange, TrackedChangeDecision } from '../services/trados/types';

/**
 * Accepts or rejects tracked changes of a review view (tokens with "rev"), as the plug-in does in Trados
 * (TradosDocuments.cs: SegmentContent.ReviewChanges) for changes that are not nested: an accepted insertion or a
 * rejected deletion keeps its text without the change; a rejected insertion or an accepted deletion removes it.
 * Undecided changes stay, renumbered in order. target: the translation (pending deletions left out).
 */
export function applyDecisions(review: TradosToken[], changes: TradosTrackedChange[], decisions: TrackedChangeDecision[]) {
  const decided = new Map(decisions.map((d) => [d.index, d.accept]));
  const left = changes.filter((c) => !decided.has(c.index));
  const renumber = new Map(left.map((c, i) => [c.index, i]));
  const typeOf = new Map(changes.map((c) => [c.index, c.type]));
  const next = review.flatMap((token): TradosToken[] => {
    if (token.rev === undefined) return [token];
    const accept = decided.get(token.rev);
    if (accept === undefined) return [{ ...token, rev: renumber.get(token.rev) }];
    const { rev, ...plain } = token;
    return (typeOf.get(rev) === 'insert') === accept ? [plain] : [];
  });
  const remaining = left.map((c, i) => ({ ...c, index: i }));
  const deleted = new Set(remaining.filter((c) => c.type === 'delete').map((c) => c.index));
  const target = next.filter((t) => t.rev === undefined || !deleted.has(t.rev)).map(({ rev: _rev, ...plain }) => plain);
  return { review: next, changes: remaining, target };
}
