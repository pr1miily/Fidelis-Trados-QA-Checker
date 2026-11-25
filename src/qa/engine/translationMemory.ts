import type { TradosProject } from '../../models';
import { plainText } from './text';
import type { Finding, QaSegment } from './types';

/** One TM match, as the plug-in returns it (TradosTranslationMemory.cs): plain text, score 0–100. */
export interface TmMatch {
  tm: string;
  score: number;
  context: boolean;
  source: string;
  target: string;
  created?: string | null;
  createdBy?: string | null;
  changed?: string | null;
  changedBy?: string | null;
  useCount?: number;
}

export interface TmSearch {
  /** TMs searched. */
  tms: string[];
  /** Providers not searched (not TMs, other language pair, could not be opened) and TMs whose search failed. */
  problems: { tm: string; reason: string }[];
  /** Matches per text, highest score first. */
  matches: Map<string, TmMatch[]>;
}

/** TM search, inside Trados through the plugin. Read-only. */
export interface TmLookup {
  /** `onProgress`: texts searched so far, and the texts just searched. */
  lookup(project: TradosProject, sourceLanguage: string, targetLanguage: string, texts: string[], minScore: number, onProgress: (done: number, searched?: string[]) => void): Promise<TmSearch>;
}

const normalize = (text: string, ignoreCase: boolean) => {
  // Only ASCII spaces, tabs and line breaks are collapsed: a no-break space is a different character.
  const value = text.replace(/[ \t\r\n]+/g, ' ').trim();
  return ignoreCase ? value.toLocaleLowerCase() : value;
};

/**
 * How a translation compares with a TM target. Every character counts (quote marks, punctuation, no-break
 * spaces); only runs of ordinary spaces are collapsed, and letter case is ignored with the check's option.
 */
export type TmTargetMatch = 'same' | 'different';

export function compareTmTarget(translation: string, tmTarget: string, ignoreCase: boolean): TmTargetMatch {
  return normalize(translation, ignoreCase) === normalize(tmTarget, ignoreCase) ? 'same' : 'different';
}

/**
 * TM consistency: the segment's translation is compared with the TM matches at or above the threshold. When one
 * of them has the same translation, the segment is consistent with the TM. Otherwise the best
 * match (a context match first) is reported: for a 100% match with the same source as a TM target inconsistency
 * (the source match itself is not in question); below 100% only as a difference to check, because a fuzzy match
 * translates a different text.
 */
export function tmFindings(segment: QaSegment, matches: TmMatch[], options: { minMatch: number; ignoreCase: boolean }): Finding[] {
  const target = plainText(segment.target);
  if (!normalize(target, options.ignoreCase)) return [];
  const relevant = matches.filter((m) => m.score >= options.minMatch && m.target.trim());
  if (relevant.length === 0 || relevant.some((m) => compareTmTarget(target, m.target, options.ignoreCase) === 'same')) return [];
  const best = [...relevant].sort((a, b) => Number(b.context) - Number(a.context) || b.score - a.score)[0];
  const exact = best.score >= 100 && normalize(best.source, options.ignoreCase) === normalize(plainText(segment.source), options.ignoreCase);
  const variants = new Set(relevant.map((m) => normalize(m.target, options.ignoreCase))).size;
  return [
    {
      checkId: 'terminology.tmConsistency',
      message: exact ? 'TM target inconsistency' : `Translation differs from a ${best.score}% TM match`,
      detail: exact
        ? `100% source match in ${best.tm}, but the translation differs from its target “${best.target}”${variants > 1 ? ` (the TMs hold ${variants} translations of this source, none used)` : ''}.`
        : `${best.tm} has “${best.target}” for “${best.source}” (${best.score}%).`,
      expected: exact
        ? 'Use the translation of the TM, or update the TM if the new translation is the correct one.'
        : 'Check whether the difference is intended: the source of the TM match is not identical.',
      // A plain-text suggestion would drop tags: only for segments without tags.
      suggestion: exact && segment.target.tags.length === 0 && segment.source.tags.length === 0 ? best.target : undefined,
      reference: { kind: 'tm', resource: best.tm, source: best.source, target: best.target, score: best.score, exact },
    },
  ];
}
