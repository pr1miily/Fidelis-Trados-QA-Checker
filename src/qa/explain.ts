import type { QaIssue, TextRange } from '../models';
import { stripTags } from '../lib/segmentText';

/*
 * Why a finding was reported, from what the finding itself holds: the rule, where in the segment, the evidence the
 * check had (the TM match, the termbase entry, the other translations of the same source, the length against the
 * limit, the comments), and whether it is a definite technical error or a potential linguistic issue to judge.
 * Nothing is guessed: evidence a finding does not hold is not shown.
 */

export type FindingNature = 'definite' | 'potential';

export interface Evidence {
  kind: 'source' | 'target' | 'tm' | 'termbase' | 'consistency' | 'length' | 'comment' | 'ai';
  label: string;
  value: string;
}

export interface FindingExplanation {
  nature: FindingNature;
  /** Why it is definite or potential. */
  natureReason: string;
  evidence: Evidence[];
}

// Checks whose findings can be intended: a linguist decides.
const POTENTIAL_CHECKS: Record<string, string> = {
  'terminology.inconsistentTarget': 'The same source text is translated differently elsewhere in the project: one of the translations may be intended for its context.',
  'terminology.inconsistentSource': 'Different source texts have the same translation: this can be right when the sources mean the same.',
  'untranslated.identical': 'The translation is the same as the source: right for names, codes and brands, wrong for text to translate.',
  'untranslated.partial': 'Part of the source appears untranslated: right for names and brands, wrong for text to translate.',
};
const POTENTIAL_CATEGORIES: Record<string, string> = {
  capitalization: 'Capitalization rules differ between languages and styles: the difference may be intended.',
  repeatedWords: 'A repeated word is usually a typing error, but can be intended.',
};

const excerpt = (text: string, ranges: TextRange[]) =>
  [...new Set(ranges.filter((r) => r.end > r.start).map((r) => text.slice(r.start, r.end)))].map((t) => `“${t}”`).join(', ');

/** The explanation of one finding, from the finding itself. */
export function explainFinding(issue: QaIssue): FindingExplanation {
  const evidence: Evidence[] = [];
  const inSource = excerpt(issue.source, issue.sourceHighlights);
  const inTarget = excerpt(issue.target, issue.targetHighlights);
  if (inSource) evidence.push({ kind: 'source', label: 'In the source', value: inSource });
  if (inTarget) evidence.push({ kind: 'target', label: 'In the translation', value: inTarget });

  const r = issue.reference;
  if (r?.kind === 'tm') evidence.push({ kind: 'tm', label: `TM ${r.resource}${r.score !== undefined ? ` · ${r.score}%` : ''}`, value: `“${r.source}” → “${r.target ?? ''}”` });
  if (r?.kind === 'termbase') {
    const parts = [`“${r.source}”`, r.terms?.length ? `approved ${r.terms.map((t) => `“${t}”`).join(', ')}` : 'no approved translation', r.forbidden?.length ? `forbidden ${r.forbidden.map((t) => `“${t}”`).join(', ')}` : '', r.definition ? `definition: ${r.definition}` : ''];
    evidence.push({ kind: 'termbase', label: `Termbase ${r.resource}`, value: parts.filter(Boolean).join(' · ') });
  }
  if (issue.relatedSegments?.length) {
    const translations = [...new Set([issue.target, ...issue.relatedSegments.map((s) => s.target)].map((t) => stripTags(t).trim()).filter(Boolean))];
    evidence.push({ kind: 'consistency', label: `${issue.relatedSegments.length + 1} occurrences`, value: `${translations.length} translation${translations.length === 1 ? '' : 's'}: ${translations.map((t) => `“${t}”`).join(', ')}` });
  }
  const limit = issue.sourceRef?.lengthLimit;
  if (limit !== undefined && issue.categoryId === 'length') {
    const length = [...stripTags(issue.target)].length;
    evidence.push({ kind: 'length', label: 'Length limit of the row', value: `${length} / ${limit} characters (tags left out)` });
  }
  // The row's review note is often also a Trados comment, spaced differently: shown once.
  const spaced = (text: string) => text.replace(/\s+/g, ' ').trim();
  for (const note of [issue.sourceRef?.reviewNote, ...(issue.comments ?? [])].filter((n): n is string => Boolean(n?.trim()))) {
    if (!evidence.some((e) => e.kind === 'comment' && spaced(e.value) === spaced(note))) evidence.push({ kind: 'comment', label: 'Comment', value: note });
  }

  if (issue.origin === 'ai') {
    evidence.push({ kind: 'ai', label: 'AI review', value: `${issue.aiModel ?? 'AI model'}${issue.aiConfidence !== undefined ? ` · confidence ${Math.round(issue.aiConfidence * 100)}%` : ''}` });
    return { nature: 'potential', natureReason: 'Found by the AI review: a model’s judgement of meaning, not a rule. A linguist confirms it.', evidence };
  }
  if (r?.kind === 'tm') {
    return r.exact
      ? { nature: 'definite', natureReason: 'A 100% TM match of the same source has another translation: the difference is certain (which one is right is for the linguist).', evidence }
      : { nature: 'potential', natureReason: 'The TM match is fuzzy: it translates a different text, so a different translation can be right.', evidence };
  }
  const potential = POTENTIAL_CHECKS[issue.checkId] ?? POTENTIAL_CATEGORIES[issue.categoryId];
  if (potential) return { nature: 'potential', natureReason: potential, evidence };
  if (issue.checkId === 'terminology.termbase') return { nature: 'definite', natureReason: 'The termbase entry recognised in the source says which translation to use (or not to use).', evidence };
  if (issue.categoryId === 'custom') return { nature: 'definite', natureReason: 'A custom rule of the QA profile matched this segment.', evidence };
  return { nature: 'definite', natureReason: 'A rule-based technical check: the segment does not meet it.', evidence };
}
