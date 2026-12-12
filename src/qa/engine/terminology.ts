import type { ResourceReference, TradosProject } from '../../models';
import type { Finding, QaSegment } from './types';
import { plainText } from './text';

/** A termbase entry recognised in a source segment (TradosTerminology.cs: SearchMode.Fuzzy, above the project's minimum match). */
export interface TermHit {
  sourceTerm: string;
  /** Target-language terms of the entry. Empty when the entry has no translation. */
  targetTerms: string[];
  termbase: string;
  /** The entry's number in the termbase (absent from plug-ins before 0.22.0). */
  entryId?: number;
  /** Target terms marked forbidden by a field of the termbase (only termbases that have such a field). */
  forbiddenTerms?: string[];
  /** For the Translation panel: the entry's definition and each target term's field values. */
  definition?: string | null;
  details?: { term: string; status: string; forbidden: boolean }[];
}

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;

/**
 * Whether a term occurs in a text. Case-insensitive; a word also counts when it shares the
 * first three quarters of the term's word (a light stand-in for Trados' fuzzy term matching,
 * so "facture" also finds "factures").
 */
export function termPresent(term: string, text: string): boolean {
  // Zero-width characters (Khmer, Thai, Myanmar texts often carry zero-width spaces between words) do not separate a term.
  const visible = (s: string) => s.replace(/[​-‍⁠﻿]/g, '').toLocaleLowerCase();
  const query = visible(term).trim();
  if (!query) return true;
  const haystack = visible(text);
  // Scripts written without spaces between words: a substring is a match.
  if (NO_SPACES.test(query)) return haystack.includes(query);
  const termWords = query.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const words = haystack.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (termWords.length === 0) return false;
  const stem = (w: string) => w.slice(0, Math.max(3, Math.ceil(w.length * 0.75)));
  for (let i = 0; i + termWords.length <= words.length; i++) {
    if (termWords.every((w, j) => words[i + j] === w || (w.length > 3 && words[i + j].startsWith(stem(w))))) return true;
  }
  return false;
}

function rangeOf(term: string, text: string) {
  const start = text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  return start < 0 ? [] : [{ start, end: start + term.length }];
}

const referenceOf = (hit: TermHit): ResourceReference => ({
  kind: 'termbase',
  resource: hit.termbase,
  source: hit.sourceTerm,
  terms: hit.targetTerms,
  forbidden: hit.forbiddenTerms?.length ? hit.forbiddenTerms : undefined,
  definition: hit.definition ?? undefined,
  ...(hit.entryId !== undefined ? { entryId: hit.entryId } : {}),
});

/** Termbase terms of the source whose approved translation is not in the target. */
export function termbaseFindings(segment: QaSegment, hits: TermHit[]): Finding[] {
  const source = plainText(segment.source);
  const target = plainText(segment.target);
  const findings: Finding[] = [];
  const reported = new Set<string>();
  for (const hit of hits) {
    const key = hit.sourceTerm.toLocaleLowerCase();
    if (reported.has(key) || hit.targetTerms.length === 0 || !termPresent(hit.sourceTerm, source)) continue;
    // A forbidden equivalent (a term marked forbidden by a field of the termbase) is reported whatever else is used.
    const forbidden = (hit.forbiddenTerms ?? []).filter((t) => termPresent(t, target));
    if (forbidden.length > 0) {
      reported.add(key);
      findings.push({
        checkId: 'terminology.termbase',
        message: 'Forbidden term used',
        detail: `${forbidden.map((t) => `“${t}”`).join(', ')} ${forbidden.length === 1 ? 'is' : 'are'} marked forbidden in termbase ${hit.termbase} for “${hit.sourceTerm}”.`,
        expected: hit.targetTerms.length > 0 ? `Use ${hit.targetTerms.map((t) => `“${t}”`).join(' or ')}.` : 'Use the approved term of the termbase.',
        sourceHighlights: rangeOf(hit.sourceTerm, segment.source.text),
        targetHighlights: forbidden.flatMap((t) => rangeOf(t, segment.target.text)),
        reference: referenceOf(hit),
      });
      continue;
    }
    if (hit.targetTerms.some((t) => termPresent(t, target))) continue;
    reported.add(key);
    const expected = hit.targetTerms.map((t) => `“${t}”`).join(' or ');
    findings.push({
      checkId: 'terminology.termbase',
      message: 'Termbase term not used',
      detail: `“${hit.sourceTerm}” is in termbase ${hit.termbase}; the translation contains none of its approved translations.`,
      expected: `Use ${expected}.`,
      sourceHighlights: rangeOf(hit.sourceTerm, segment.source.text),
      reference: referenceOf(hit),
    });
  }
  return findings;
}

/** Termbase search, inside Trados through the plugin (TradosTerminology.cs). */
export interface TerminologyLookup {
  /** Hits per source text (plain text). Throws when the termbases cannot be searched. `onProgress`: texts searched so far, and the texts just searched. */
  lookup(project: TradosProject, sourceLanguage: string, targetLanguage: string, texts: string[], onProgress: (done: number, searched?: string[]) => void): Promise<Map<string, TermHit[]>>;
}
