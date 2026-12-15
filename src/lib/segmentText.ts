import type { TextRange } from '../models';

/**
 * Inline markup used in segment strings:
 *  - tags: <b>, </b>, <a href="...">, <br/>  (Trados tag pairs / placeholders)
 *  - variables: {name}, {{name}}, %s, %d, %1$s
 */
export const TAG_PATTERN = /<\/?[a-zA-Z][^<>]*?\/?>/g;
export const PLACEHOLDER_PATTERN = /\{\{[^{}]+\}\}|\{[^{}]+\}|%\d+\$[sd@]|%[sd@]/g;
/** A character Trados keeps as a tag (emoji in many file types): &#x1f381; or &#127873;. */
export const ENTITY_TAG_PATTERN = /&#x[0-9a-fA-F]+;|&#\d+;/g;

export type SegmentTokenKind = 'text' | 'tag' | 'placeholder';

export interface SegmentToken {
  kind: SegmentTokenKind;
  start: number;
  end: number;
  text: string;
}

/** Splits a segment into text, tag and placeholder tokens. */
export function tokenizeSegment(text: string): SegmentToken[] {
  const marks: SegmentToken[] = [];
  for (const match of text.matchAll(TAG_PATTERN)) {
    marks.push({ kind: 'tag', start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  for (const [pattern, kind] of [[ENTITY_TAG_PATTERN, 'tag'], [PLACEHOLDER_PATTERN, 'placeholder']] as const) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (!marks.some((m) => start < m.end && end > m.start)) {
        marks.push({ kind, start, end, text: match[0] });
      }
    }
  }
  marks.sort((a, b) => a.start - b.start);

  const tokens: SegmentToken[] = [];
  let cursor = 0;
  for (const mark of marks) {
    if (mark.start > cursor) tokens.push({ kind: 'text', start: cursor, end: mark.start, text: text.slice(cursor, mark.start) });
    tokens.push(mark);
    cursor = mark.end;
  }
  if (cursor < text.length) tokens.push({ kind: 'text', start: cursor, end: text.length, text: text.slice(cursor) });
  return tokens;
}

/** Ranges covered by tags and placeholders (protected from text edits). */
export function protectedRanges(text: string): TextRange[] {
  return tokenizeSegment(text)
    .filter((t) => t.kind !== 'text')
    .map((t) => ({ start: t.start, end: t.end }));
}

export function isProtected(index: number, ranges: TextRange[]): boolean {
  return ranges.some((r) => index >= r.start && index < r.end);
}

/** Plain text with tags removed, for searching and copying. */
export function stripTags(text: string): string {
  return text.replace(TAG_PATTERN, '');
}

/** A stretch of text covered by the same findings. */
export interface HighlightSpan {
  start: number;
  end: number;
  /** Ids of the findings that cover it, in the order the findings were given. */
  ids: string[];
}

/**
 * Overlapping highlights of several findings as non-overlapping spans: the text is cut at every range
 * boundary and each piece lists the findings covering it. Neighbouring pieces are merged only when the
 * same findings cover them. Every finding keeps its own ranges; the text itself is never changed.
 */
export function highlightSpans(text: string, findings: { id: string; ranges: TextRange[] }[]): HighlightSpan[] {
  // A boundary inside a surrogate pair (an emoji) moves outwards, so no character is cut in half.
  const inPair = (i: number) => i > 0 && i < text.length && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i - 1]);
  const clamp = (i: number) => Math.max(0, Math.min(text.length, i));
  const ranges = findings
    .flatMap((f) =>
      f.ranges.map((r) => {
        const [start, end] = [clamp(r.start), clamp(r.end)];
        return { id: f.id, start: inPair(start) ? start - 1 : start, end: inPair(end) ? end + 1 : end };
      }),
    )
    .filter((r) => r.end > r.start);
  const cuts = [...new Set(ranges.flatMap((r) => [r.start, r.end]))].sort((a, b) => a - b);
  const spans: HighlightSpan[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [start, end] = [cuts[i], cuts[i + 1]];
    const ids = findings.map((f) => f.id).filter((id) => ranges.some((r) => r.id === id && r.start <= start && r.end >= end));
    if (ids.length === 0) continue;
    const last = spans[spans.length - 1];
    if (last && last.end === start && last.ids.join('\u0001') === ids.join('\u0001')) last.end = end;
    else spans.push({ start, end, ids });
  }
  return spans;
}

/**
 * Word-level diff: the parts of each text outside their longest common sequence of words, spaces and signs.
 * `spaces`: changed spaces and invisible characters are marked too (a correction of spacing only shows).
 */
export function diffWords(a: string, b: string, options: { spaces?: boolean } = {}): { a: TextRange[]; b: TextRange[] } {
  const tokens = (text: string) => [...text.matchAll(/[\p{L}\p{N}\p{M}]+|\s+|./gsu)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
  const x = tokens(a);
  const y = tokens(b);
  // shortcut: quadratic table; very long segments fall back to the changed middle part.
  if (x.length * y.length > 250_000) {
    const d = diffMiddle(a, b);
    return { a: d.before.end > d.before.start ? [d.before] : [], b: d.after.end > d.after.start ? [d.after] : [] };
  }
  const lcs = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) lcs[i][j] = x[i].text === y[j].text ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ra: TextRange[] = [];
  const rb: TextRange[] = [];
  const mark = (list: TextRange[], t: { text: string; start: number; end: number }) => {
    // Spaces are left out unless asked for: a highlighted space shows as a whitespace marker.
    if (!options.spaces && !t.text.trim()) return;
    const last = list[list.length - 1];
    if (last && last.end === t.start) last.end = t.end;
    else list.push({ start: t.start, end: t.end });
  };
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i].text === y[j].text) {
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) mark(ra, x[i++]);
    else mark(rb, y[j++]);
  }
  while (i < x.length) mark(ra, x[i++]);
  while (j < y.length) mark(rb, y[j++]);
  return { a: ra, b: rb };
}

/** Minimal diff: the changed middle part between two strings (common prefix/suffix removed). */
export function diffMiddle(before: string, after: string): { before: TextRange; after: TextRange } {
  let prefix = 0;
  const max = Math.min(before.length, after.length);
  while (prefix < max && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return {
    before: { start: prefix, end: before.length - suffix },
    after: { start: prefix, end: after.length - suffix },
  };
}
