import type { TagInsert, TradosToken } from '../services/trados/types';
import { escapeRegex, isPlaceholderText } from './engine/text';

/**
 * Editing a target segment without touching its tags.
 *
 * The editor shows the segment as text in which every tag is written as itself: its markup (<b>, </b>,
 * <cf bold="True">, &#x1f384;) or variable ({0}, %s, {{name}}). Where that would be ambiguous (a tag
 * without visible text such as a space tag, text the segment also contains as plain text, or locked
 * content) the tag is a numbered marker: ⟨1⟩…⟨/1⟩ for a pair, ⟨2/⟩ for a placeholder or locked content.
 * The tags must stay as they are, in the same order. The text between them ("slots", one more than
 * the number of tags) is what the plugin writes back (TradosDocuments.cs ApplyTexts, same slot order).
 */

export interface EditableTarget {
  text: string;
  markers: string[];
  /** What each marker stands for, e.g. ⟨1⟩ = <cf bold="True">; `single`: a placeholder, not one end of a pair. */
  legend: { marker: string; label: string; single: boolean }[];
  /**
   * Placeholders of the source the translation does not have (an emoji tag &#x1f680;, a variable {0}): typed where
   * they belong, as their marker, they are put back as the source's own tag (TradosDocuments.cs TagInsert).
   */
  restorable: { marker: string; label: string; id: string }[];
  /**
   * Placeholders the translation has more often than the source (a <p1> inserted twice): the marker indexes of the
   * copies and how many of them may be deleted. Deleting one keeps the source's count (TradosDocuments.cs ApplyTexts).
   */
  duplicates: { indexes: number[]; surplus: number; label: string }[];
}

const NUMBERED = /⟨\/?\d+\/?⟩/;

/** The markers of a segment, longest first, plus any numbered marker (so an invented ⟨9/⟩ is found). */
const markerPattern = (markers: string[]) =>
  new RegExp([...[...new Set(markers.filter((m) => !NUMBERED.test(m)))].sort((a, b) => b.length - a.length).map(escapeRegex), NUMBERED.source].join('|'), 'g');

/** Display text of a segment: text with tags as their markup (as the saved-file reader shows them). */
export function tokensText(tokens: TradosToken[]): string {
  return tokens.map((t) => t.v).join('');
}

// Markup a user does not type by accident: an entity, a tag with or without attributes.
const MARKUP = /^(&#x?[0-9a-f]+;|<\/?[a-z][^<>]*>)$/i;

export function toEditable(tokens: TradosToken[], source: TradosToken[] = []): EditableTarget {
  const plain = tokens.filter((t) => t.t === 'text').map((t) => t.v).join('');
  // Written as itself only when it cannot be mistaken: visible markup or a variable the plain text does not contain.
  const readable = (t: TradosToken) => t.t !== 'locked' && (MARKUP.test(t.v) || isPlaceholderText(t.v)) && !plain.includes(t.v) && !NUMBERED.test(t.v);
  // Both ends of a pair are written the same way.
  const partner = new Map<number, number>();
  const stack: number[] = [];
  tokens.forEach((t, i) => {
    if (t.t === 'start') stack.push(i);
    else if (t.t === 'end' && stack.length) {
      const start = stack.pop()!;
      partner.set(start, i).set(i, start);
    }
  });
  const asItself = tokens.map((t, i) => readable(t) && (!partner.has(i) || readable(tokens[partner.get(i)!])));

  let text = '';
  const markers: string[] = [];
  const legend: EditableTarget['legend'] = [];
  const numbers = new Map<number, number>();
  let next = 0;
  tokens.forEach((token, i) => {
    if (token.t === 'text') {
      text += token.v;
      return;
    }
    let marker: string;
    if (asItself[i]) marker = token.v;
    else if (token.t === 'start') {
      numbers.set(i, ++next);
      marker = `⟨${next}⟩`;
    } else if (token.t === 'end') marker = `⟨/${numbers.get(partner.get(i) ?? -1) ?? ++next}⟩`;
    else marker = `⟨${++next}/⟩`;
    text += marker;
    markers.push(marker);
    legend.push({ marker, label: token.t === 'locked' ? `locked: ${token.v}` : token.v, single: token.t === 'ph' || token.t === 'locked' });
  });
  // Placeholders of the source missing here (Trados pairs tags by id): written like the target's own tags.
  const inTarget = new Set(tokens.map((t) => t.id).filter(Boolean));
  const restorable: EditableTarget['restorable'] = [];
  for (const token of source) {
    if (token.t !== 'ph' || !token.id || inTarget.has(token.id) || restorable.some((r) => r.id === token.id)) continue;
    const asItself = readable(token) && !markers.includes(token.v) && !restorable.some((r) => r.marker === token.v);
    restorable.push({ marker: asItself ? token.v : `⟨${++next}/⟩`, label: token.v, id: token.id });
  }
  // Copies of a source placeholder beyond the source's count: one copy too many is deleted, never the tag itself.
  const tagTokens = tokens.filter((t) => t.t !== 'text');
  const duplicates: EditableTarget['duplicates'] = [];
  for (const id of new Set(tagTokens.filter((t) => t.t === 'ph' && t.id).map((t) => t.id!))) {
    const inSource = source.filter((t) => t.t === 'ph' && t.id === id).length;
    const indexes = tagTokens.flatMap((t, i) => (t.t === 'ph' && t.id === id ? [i] : []));
    if (inSource > 0 && indexes.length > inSource) duplicates.push({ indexes, surplus: indexes.length - inSource, label: tagTokens[indexes[0]].v });
  }
  return { text, markers, legend, restorable, duplicates };
}

/** Markers typed with the keyboard (<1>, </1>, <2/>) count as the protected ones (⟨1⟩, ⟨/1⟩, ⟨2/⟩) of this segment. */
const typedMarkers = (edited: string, markers: string[]) =>
  edited.replace(/<(\/?)(\d+)(\/?)>/g, (typed, close: string, n: string, self: string) => {
    const marker = `⟨${close}${n}${self}⟩`;
    return markers.includes(marker) ? marker : typed;
  });

// Tag markup typed as text (<p1>, or a character reference that stands for no character) would be saved as plain characters, not as a tag.
const TAG_AS_TEXT = /&#x?[0-9a-f]+;|<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi;
const CHARACTER_REFERENCE = /&#(?:x[0-9a-f]+|\d+);/gi;

/** The character a numeric entity stands for (&#x1f384; → 🎄), or '' when the text is not one entity. */
export function entityCharacter(text: string): string {
  const match = /^&#(x[0-9a-f]+|\d+);$/i.exec(text);
  if (!match) return '';
  const code = match[1][0].toLowerCase() === 'x' ? parseInt(match[1].slice(1), 16) : Number(match[1]);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

/**
 * A placeholder typed another way where it is missing counts as that tag: as its own text instead of its numbered
 * marker, or as the character an entity stands for (🎄 for &#x1f384;). Text the segment already had stays text.
 */
const typedPlaceholders = (edited: string, original: string, legend: EditableTarget['legend']) => {
  let out = edited;
  for (const { marker, label, single } of legend) {
    if (!single || out.includes(marker) || !label.trim()) continue;
    const form = [marker === label ? '' : label, entityCharacter(label)].find((f) => f && out.includes(f) && !original.includes(f));
    if (form) out = out.replace(form, marker);
  }
  return out;
};

const countOf = (list: string[], marker: string) => list.filter((m) => m === marker).length;

/**
 * The slot texts of an edited target, the source placeholders put back and the duplicate placeholders deleted, or why
 * the edit cannot be applied. `original`: the editable text the edit started from; tag-like text it already had is
 * accepted. `legend`: what each marker stands for, so a placeholder tag typed as its own text is that tag.
 * `restorable`: placeholders of the source the translation may get back. `duplicates`: copies of a source placeholder
 * the translation has too many of, which may be deleted down to the source's count. A character reference typed as
 * text (&#x1f680;) that is not one of those is the character it stands for (🚀): saved as that character, the file
 * type writes it in the file's own encoding. `texts` has one entry per slot of the target as it is (a deleted tag
 * leaves the slot after it empty); `removes`: the indexes of the deleted tags among the target's tags.
 */
export function parseEditable(
  input: string,
  markers: string[],
  original = '',
  legend: EditableTarget['legend'] = [],
  restorable: EditableTarget['restorable'] = [],
  duplicates: EditableTarget['duplicates'] = [],
): { texts: string[]; inserts?: TagInsert[]; removes?: number[] } | { error: string } {
  const extra = restorable.map((r) => r.marker);
  const pattern = markerPattern([...markers, ...extra]);
  const before = new Set(original.split(markerPattern(markers)).join(' ').match(TAG_AS_TEXT) ?? []);
  const decoded = typedMarkers(input, [...markers, ...extra])
    .split(new RegExp(`(${pattern.source})`))
    .map((part, i) => (i % 2 === 1 ? part : part.replace(CHARACTER_REFERENCE, (ref) => (before.has(ref) ? ref : entityCharacter(ref) || ref))))
    .join('');
  const edited = typedPlaceholders(decoded, original, [...legend, ...restorable.map((r) => ({ marker: r.marker, label: r.label, single: true }))]);
  const found: string[] = edited.match(pattern) ?? [];
  const twice = extra.find((m) => found.filter((f) => f === m).length > 1);
  if (twice) return { error: `Tag ${twice} appears more than once. Put it back once.` };
  const kept = found.filter((m) => !extra.includes(m));
  // The target's tags kept, in their order; a missing one is accepted only as a duplicate copy deleted.
  const keptAt: number[] = [];
  const removes: number[] = [];
  const removedOf = new Map<number, number>();
  let j = 0;
  for (let i = 0; i < markers.length; i++) {
    if (kept[j] === markers[i]) {
      keptAt.push(i);
      j++;
      continue;
    }
    const lost = countOf(kept, markers[i]) < countOf(markers, markers[i]);
    const group = duplicates.findIndex((d) => d.indexes.includes(i));
    if (lost && group >= 0 && (removedOf.get(group) ?? 0) < duplicates[group].surplus) {
      removedOf.set(group, (removedOf.get(group) ?? 0) + 1);
      removes.push(i);
      continue;
    }
    if (kept[j] !== undefined && !markers.includes(kept[j])) return { error: `${kept[j]} is not a tag of this segment.` };
    if (lost) return { error: `Tag ${markers[i]} is missing. Keep every tag; to remove or move tags, use the Trados Editor.` };
    return { error: `Tag ${markers[i]} was moved. Keep the tags in their order; to move tags, use the Trados Editor.` };
  }
  if (j < kept.length) {
    if (!markers.includes(kept[j])) return { error: `${kept[j]} is not a tag of this segment.` };
    return { error: `Tag ${kept[j]} appears more than once. Keep each tag once.` };
  }
  // The text between the target's tags, by slot of the target as it is; a source placeholder put back is at its place
  // in the text of its slot, and the slot after a deleted copy stays empty.
  const texts = Array.from({ length: markers.length + 1 }, () => '');
  const inserts: TagInsert[] = [];
  let slot = 0;
  let k = 0;
  let last = 0;
  for (const match of edited.matchAll(pattern)) {
    texts[slot] += edited.slice(last, match.index);
    last = match.index + match[0].length;
    const restored = restorable.find((r) => r.marker === match[0]);
    if (restored) inserts.push({ slot, at: texts[slot].length, tag: restored.id });
    else slot = keptAt[k++] + 1;
  }
  texts[slot] += edited.slice(last);
  const typed = (texts.join(' ').match(TAG_AS_TEXT) ?? []).find((t) => !before.has(t));
  if (typed) {
    const back = restorable.length > 0 ? ` Tags of the source missing here can be put back: ${restorable.map((r) => r.marker).join(' ')}.` : '';
    return { error: `“${typed}” is markup, not a tag of this segment: typed here it would be saved as plain characters.${back} To change or remove tags, use the Trados Editor.` };
  }
  return { texts, ...(inserts.length > 0 ? { inserts } : {}), ...(removes.length > 0 ? { removes } : {}) };
}
