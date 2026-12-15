import type { ProjectFile } from '../models';
import type { DocumentSegment } from '../services/types';
import { diffWords, stripTags } from '../lib/segmentText';
import { termPresent, type TermHit } from './engine/terminology';
import { segmentEditKey } from './recheck';
import { sameTextKey } from './sameSource';
import { parseEditable, toEditable, type EditableTarget } from './segmentEditing';

/**
 * Corrections of many segments at once, reviewed before anything is written: Apply to matching segments (the same
 * source text) and Bulk Termbase Correction (a termbase entry). Each segment gets a status and a reason; the proposal
 * is written as Edit translation shows the segment (its own tags), so the segment's tags must stay exactly as they are.
 */

export type CorrectionStatus = 'ready' | 'review' | 'correct' | 'skipped';

export interface CorrectionItem {
  /** segmentEditKey of the segment. */
  key: string;
  file: ProjectFile;
  segment: DocumentSegment;
  status: CorrectionStatus;
  reason: string;
  /** The proposed translation in the segment's editable form; equal to `original` when nothing is proposed. */
  proposal: string;
  /** The segment's translation in the same form, before any change. */
  original: string;
  /** Why the segment is listed at all, when not said by the reason (the source term found, as written). */
  listedFor?: string;
}

export const STATUS_LABEL: Record<CorrectionStatus, string> = { ready: 'Ready to apply', review: 'Review required', correct: 'Already correct', skipped: 'Skipped' };

/** Why Fidelis cannot change a segment here (locked, tracked changes, comments, outside Trados…), or null. */
export function notEditableReason(segment: DocumentSegment): string | null {
  if (segment.locked) return 'Locked';
  if (!segment.trados) return 'Cannot be edited here (outside Trados Studio)';
  if (segment.trados.changes?.length) return 'Has tracked changes: accept or reject them first (Edit translation)';
  if (!segment.trados.editable) return capitalize(segment.trados.reason ?? 'cannot be edited here');
  return null;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** The segment as Edit translation shows it (its tags as themselves or numbered markers). */
export const editableOf = (segment: DocumentSegment): EditableTarget => toEditable(segment.trados?.tokens ?? [], segment.trados?.sourceTokens);

/** Slot texts written back between a segment's own markers: the editable text of those texts in that segment. */
export function withMarkers(texts: string[], markers: string[]): string {
  return texts.map((text, i) => text + (markers[i] ?? '')).join('');
}

/** The slot texts of a proposal for its segment, or why it cannot be written (tags changed, added or removed). */
export function proposalTexts(item: Pick<CorrectionItem, 'segment' | 'proposal'>): { texts: string[] } | { error: string } {
  const editable = editableOf(item.segment);
  // No tag may be put back or deleted here: a bulk correction changes text only.
  const parsed = parseEditable(item.proposal, editable.markers, editable.text, editable.legend);
  if ('error' in parsed) return parsed;
  if (parsed.inserts?.length || parsed.removes?.length) return { error: 'Tags cannot be added or removed here.' };
  return { texts: parsed.texts };
}

/** Plain text of an editable proposal: its slot texts without tags (or the text itself when its tags are wrong). */
function plainOf(segment: DocumentSegment, editableText: string): string {
  const parsed = proposalTexts({ segment, proposal: editableText });
  return 'texts' in parsed ? parsed.texts.join(' ') : stripTags(editableText);
}

// ------------------------------------------------------------------ Apply to matching segments

/**
 * Which segments an edit is applied to. "source": every segment whose source text is the same as the edited one's.
 * "previous": of those, the ones that still have the edited segment's previous translation (Same translation for
 * different sources: segments with that translation but another source text are listed as skipped).
 */
export type MatchBasis = 'source' | 'previous';

/**
 * Source texts compared, from strict to loose. Same: sameTextKey (Same Source's rule: Unicode NFC, invisible characters
 * dropped, runs of spaces as one; case, punctuation, digits and tags count). Same but spacing: also without any space
 * and the end punctuation ("Example voiceover / on-screen text::"), case and tags still counting: applied like the
 * same text. Near: also without tags and case: listed for review, never selected for you. Anything else is another text.
 */
const END = /[.!?;:。！？：；…។៕]+$/u;
const spacingKey = (text: string) => sameTextKey(text).replace(/\s+/g, '').replace(END, '');
const nearKey = (text: string) => spacingKey(stripTags(text).replace(/&#x[0-9a-f]+;|&#\d+;/gi, '')).toLocaleLowerCase();
// As the consistency checks compare translations: without tags and spaces, case ignored.
const sameTranslation = (a: string, b: string) => nearKey(a) === nearKey(b) && nearKey(a) !== '';

export interface MatchOrigin {
  file: ProjectFile;
  /** The segment before the edit, and after it (the same segment when nothing was edited). */
  before: DocumentSegment;
  after: DocumentSegment;
}

export function planMatching(files: { file: ProjectFile; segments: DocumentSegment[] }[], origin: MatchOrigin, basis: MatchBasis): CorrectionItem[] {
  const edited = editableOf(origin.after);
  const parsed = parseEditable(edited.text, edited.markers, edited.text);
  if ('error' in parsed) return [];
  const exact = spacingKey(origin.before.source);
  const near = nearKey(origin.before.source);
  const items: CorrectionItem[] = [];
  for (const { file, segments } of files) {
    if (file.targetLanguage !== origin.file.targetLanguage) continue;
    for (const segment of segments) {
      if (file.id === origin.file.id && segment.paragraphUnitId === origin.before.paragraphUnitId && segment.id === origin.before.id) continue;
      const sourceExact = spacingKey(segment.source) === exact;
      const sourceNear = !sourceExact && nearKey(segment.source) === near;
      const previous = sameTranslation(segment.target, origin.before.target);
      // "previous": only the segments that had the previous translation; "source": every segment with this source.
      if (basis === 'previous' ? !previous : !sourceExact && !sourceNear) continue;
      const own = editableOf(segment);
      const item = (status: CorrectionStatus, reason: string, proposal = own.text): CorrectionItem => ({ key: segmentEditKey(file.id, segment.paragraphUnitId, segment.id), file, segment, status, reason, proposal, original: own.text });
      if (basis === 'previous' && !sourceExact && !sourceNear) {
        items.push(item('skipped', 'Has the previous translation, but another source text'));
        continue;
      }
      const sameTags = own.markers.join(' ') === edited.markers.join(' ');
      const proposal = sameTags ? withMarkers(parsed.texts, own.markers) : null;
      // Exactly the new translation: every character, space, invisible character and tag place. A double space, a
      // no-break space, a case or punctuation difference left in it is not "already correct".
      if (proposal === own.text) {
        items.push(item('correct', 'Already has this translation'));
        continue;
      }
      const why = notEditableReason(segment);
      if (why) {
        items.push(item('skipped', why));
        continue;
      }
      if (proposal === null) {
        items.push(item('skipped', `Its tags (${own.markers.join(' ') || 'none'}) are not the edited segment’s (${edited.markers.join(' ') || 'none'}): correct it in Edit translation`));
        continue;
      }
      const same = sameTextKey(segment.source) === sameTextKey(origin.before.source) ? 'Same source text' : 'Same source text (other spacing or end punctuation)';
      const kinds = differenceKinds(own.text, proposal, own.markers);
      const only = kinds.includes('wording') ? '' : `: ${kinds.join(', ')} only`;
      if (sourceNear) items.push(item('review', 'The source differs in case or tags: check that this translation fits', proposal));
      else if (!stripTags(segment.target).trim()) items.push(item('ready', `${same} · not translated yet`, proposal));
      else items.push(item('ready', `${same} · ${basis === 'previous' ? 'had the previous translation' : 'another translation'}${only}`, proposal));
    }
  }
  return items;
}

/** Invisible format characters: soft hyphen, zero-width space and joiners, direction marks, word joiner, BOM. */
const INVISIBLE = /[­​-‏⁠﻿]/u;
export type DifferenceKind = 'wording' | 'case' | 'punctuation' | 'spacing' | 'invisible characters' | 'tag positions';
const KIND_ORDER: DifferenceKind[] = ['wording', 'case', 'punctuation', 'spacing', 'invisible characters', 'tag positions'];

/**
 * What differs between two editable translations of one segment (tags as `markers`): the words, only their case,
 * punctuation and symbols, spacing (doubled, missing, no-break or other spaces), invisible characters, or where the
 * tags are. Empty when the texts are the same.
 */
export function differenceKinds(before: string, after: string, markers: string[] = []): DifferenceKind[] {
  if (before === after) return [];
  const marker = [...new Set(markers)].sort((x, y) => y.length - x.length).map((m) => `${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|`).join('');
  const token = new RegExp(`${marker}[\\p{L}\\p{M}\\p{N}]+|[\\s\\u00AD\\u200B-\\u200F\\u2060\\uFEFF]+|.`, 'gsu');
  const x = before.match(token) ?? [];
  const y = after.match(token) ?? [];
  // shortcut: very long segments are not compared token by token; reported as other wording (checked in review).
  if (x.length * y.length > 250_000) return ['wording'];
  const lcs = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const kinds = new Set<DifferenceKind>();
  const changed = (t: string) => {
    if (markers.includes(t)) kinds.add('tag positions');
    else if (/^[\s­​-‏⁠﻿]+$/u.test(t)) {
      if (INVISIBLE.test(t)) kinds.add('invisible characters');
      if (/[^\S﻿]/u.test(t)) kinds.add('spacing');
    } else if (!/[\p{L}\p{M}\p{N}]/u.test(t)) kinds.add('punctuation');
  };
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) changed(x[i++]);
    else changed(y[j++]);
  }
  while (i < x.length) changed(x[i++]);
  while (j < y.length) changed(y[j++]);
  // The words as one run of letters and digits (tags out): another order or other words is wording, "Save" and
  // "save" case; the same run split elsewhere ("a b" and "ab") is spacing.
  const words = (text: string) => markers.reduce((t, m) => t.split(m).join(''), text).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const [a, b] = [words(before), words(after)];
  if (a !== b) kinds.add(a.toLocaleLowerCase() === b.toLocaleLowerCase() ? 'case' : 'wording');
  else if (kinds.size === 0) kinds.add('spacing');
  // Other or moved words take their spaces with them: no separate spacing difference then.
  if (kinds.has('wording')) kinds.delete('spacing');
  return KIND_ORDER.filter((k) => kinds.has(k));
}

// ------------------------------------------------------------------ Bulk Termbase Correction

/** The termbase entry a correction follows. */
export interface TermEntrySpec {
  termbase: string;
  /** The entry's number in the termbase, when known (a finding of an earlier version has none). */
  entryId?: number;
  /** Source-language terms of the entry, the recognised one first. */
  sourceTerms: string[];
  /** Target languages of the project the entry can be used for; the first is checked first. */
  targetLanguages: string[];
  /** Approved and forbidden target terms when already known (a finding); the scan takes Trados' own reading of the entry. */
  approved: string[];
  forbidden: string[];
  definition?: string;
}

/** A source term found in a source text: the entry's term, the text as written there, and where. */
export interface TermMatch {
  term: string;
  found: string;
  start: number;
  end: number;
}

const wordSegmenters = new Map<string, Intl.Segmenter | null>();
const wordSegmenter = (language: string) => {
  let segmenter = wordSegmenters.get(language);
  if (segmenter === undefined) {
    try {
      segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(language || undefined, { granularity: 'word' }) : null;
    } catch {
      segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
    }
    wordSegmenters.set(language, segmenter);
  }
  return segmenter;
};
/** Punctuation, symbols and spaces: next to them a term is whole ("item's", "(item)", "item-level"); "_" joins words. */
const SEPARATOR = /[\p{Pd}\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Po}\p{S}\s]/u;
const LETTER = /[\p{L}\p{M}\p{N}_]/u;

/**
 * The entry's source terms in a source text, as whole words only: any case ("Item" for "item"), punctuation around the
 * term allowed, never inside a longer word ("Items", "Itemized", "Myitem" are not "item"), no stemming, plurals or fuzzy
 * matching. Word boundaries follow Unicode word segmentation in the source language, so scripts written without spaces
 * (Chinese, Japanese, Thai, Khmer...) are split into words by dictionary, not at every character. Offsets are in `source`
 * as given (its tags separate words).
 */
export function findSourceTerms(terms: string[], source: string, language: string): TermMatch[] {
  const out: TermMatch[] = [];
  let bounds: Set<number> | null | undefined;
  const boundary = (i: number) => {
    if (bounds === undefined) {
      const segmenter = wordSegmenter(language);
      bounds = segmenter ? new Set([...segmenter.segment(source)].map((part) => part.index)) : null;
    }
    // shortcut: without Intl.Segmenter (not in WebView2 or Node 16+), a letter next to the term means a longer word, so terms in scripts without spaces are only found next to punctuation.
    return bounds ? bounds.has(i) : !LETTER.test(source[i - 1] ?? '') || !LETTER.test(source[i] ?? '');
  };
  const whole = (start: number, end: number) =>
    (start === 0 || SEPARATOR.test(source[start - 1]) || boundary(start)) && (end === source.length || SEPARATOR.test(source[end]) || boundary(end));
  for (const term of [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)) {
    const pattern = new RegExp(term.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'giu');
    for (const m of source.matchAll(pattern)) {
      const start = m.index;
      const end = start + m[0].length;
      // A longer term of the entry already found here ("item list" before "item") is the match.
      if (whole(start, end) && !out.some((o) => start < o.end && end > o.start)) out.push({ term, found: m[0], start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Whether a source text has one of the entry's source terms as a whole word (findSourceTerms). */
export const sourceHasTerm = (spec: Pick<TermEntrySpec, 'sourceTerms'>, source: string, language: string) => findSourceTerms(spec.sourceTerms, source, language).length > 0;

/** Why a segment is listed: the source terms found in it, as written. */
export function describeSourceMatch(matches: TermMatch[]): string {
  const seen = [...new Map(matches.map((m) => [m.found, m])).values()];
  return `Found in the source as a whole word: ${seen.map((m) => (m.found === m.term ? `“${m.found}”` : `“${m.found}” (entry term “${m.term}”)`)).join(', ')}`;
}

/** Whether a termbase hit (Trados' term recognition of a source text) is this entry. */
export function hitIsEntry(spec: TermEntrySpec, hit: TermHit): boolean {
  const sameTerm = spec.sourceTerms.some((t) => t.toLocaleLowerCase() === hit.sourceTerm.toLocaleLowerCase());
  if (spec.entryId !== undefined && hit.entryId !== undefined) return hit.entryId === spec.entryId && (hit.termbase === spec.termbase || sameTerm);
  return hit.termbase === spec.termbase && sameTerm;
}

const quoteList = (terms: string[]) => terms.map((t) => `“${t}”`).join(', ');

/**
 * A segment whose source has the term, before any correction: already correct (an approved term is used, none
 * forbidden), skipped (not translated, or Fidelis cannot change it) or to correct ("needs", with what is wrong).
 */
export function classifyTermUse(segment: DocumentSegment, approved: string[], forbidden: string[]): { status: 'correct' | 'skipped' | 'needs' | 'review'; reason: string } {
  const target = stripTags(segment.target);
  if (!target.trim()) return { status: 'skipped', reason: 'Not translated yet' };
  const why = notEditableReason(segment);
  if (why) return { status: 'skipped', reason: why };
  const usedForbidden = forbidden.filter((t) => termPresent(t, target));
  if (usedForbidden.length > 0) return { status: 'needs', reason: `Uses forbidden ${quoteList(usedForbidden)}` };
  const usedApproved = approved.filter((t) => termPresent(t, target));
  if (usedApproved.length > 0) return { status: 'correct', reason: `Uses approved ${quoteList(usedApproved)}` };
  if (approved.length === 0) return { status: 'review', reason: 'The entry has no approved translation in this language' };
  return { status: 'needs', reason: `Uses none of the approved translations (${quoteList(approved)})` };
}

const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;

/**
 * A conservative correction without AI: each occurrence of a forbidden term replaced by the replacement term as
 * written (its first letter capitalised where the replaced word was). Null when the translation has no forbidden term
 * as written. Never applied without review: an inflected or agreeing form may be needed.
 */
export function literalTermReplacement(text: string, forbidden: string[], replacement: string): string | null {
  let out = text;
  for (const term of [...forbidden].sort((a, b) => b.length - a.length)) {
    const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) continue;
    const pattern = NO_SPACES.test(term) ? new RegExp(escaped, 'giu') : new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
    out = out.replace(pattern, (found) => (found[0] !== found[0].toLocaleLowerCase() ? replacement.charAt(0).toLocaleUpperCase() + replacement.slice(1) : replacement));
  }
  return out === text ? null : out;
}

/** How a proposal was made: by the AI model (with its own judgement) or without it. */
export interface ProposalSource {
  ai?: { status: 'corrected' | 'alreadyCorrect' | 'review'; reason: string };
}

/**
 * Checks a proposed term correction before it can be applied, whoever made it: the segment's tags unchanged, no
 * forbidden term left, an approved term (the preferred one when chosen) in it, and only a small part of the
 * translation changed. Anything else, or an AI model that was unsure, is "Review required", never "Ready".
 */
export function assessTermProposal(
  segment: DocumentSegment,
  proposal: string,
  term: { approved: string[]; forbidden: string[]; preferred?: string },
  from: ProposalSource = {},
): { status: CorrectionStatus; reason: string } {
  const original = editableOf(segment).text;
  if (from.ai?.status === 'alreadyCorrect' && proposal === original) return { status: 'correct', reason: `Already correct according to the AI model: ${from.ai.reason || 'it uses a form of the approved term'}` };
  const parsed = proposalTexts({ segment, proposal });
  if ('error' in parsed) return { status: 'review', reason: `The tags do not match the segment’s: ${parsed.error}` };
  if (proposal === original) return { status: 'review', reason: from.ai?.reason ? `No change proposed: ${from.ai.reason}` : 'No change proposed: edit the translation' };
  const plain = parsed.texts.join(' ');
  const forbidden = term.forbidden.filter((t) => termPresent(t, plain));
  if (forbidden.length > 0) return { status: 'review', reason: `Still uses forbidden ${quoteList(forbidden)}` };
  const wanted = term.preferred ? [term.preferred] : term.approved;
  if (!wanted.some((t) => termPresent(t, plain))) return { status: 'review', reason: `${quoteList(wanted)} not found as written: check the form used` };
  if (largeRewrite(plainOf(segment, original), plain)) return { status: 'review', reason: 'More than the terminology changed: check the rest of the sentence' };
  if (from.ai?.status === 'review') return { status: 'review', reason: `The AI model asks for review: ${from.ai.reason || 'it was not sure'}` };
  if (from.ai) return { status: 'ready', reason: from.ai.reason || 'Uses the approved term' };
  return { status: 'review', reason: 'Prepared without AI: check the grammar around the term' };
}

/** More than half of the words changed (in a sentence of 6 words or more): not a terminology correction any more. */
export function largeRewrite(before: string, after: string): boolean {
  const words = before.match(WORD) ?? [];
  if (words.length < 6) return false;
  const changed = diffWords(before, after).a.reduce((n, range) => n + (before.slice(range.start, range.end).match(WORD)?.length ?? 0), 0);
  return changed / words.length > 0.5;
}
