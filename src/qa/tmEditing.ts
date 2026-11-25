import type { TmEntry, TmFieldChange, TmFieldDefinition, TradosToken } from '../services/trados/types';

/*
 * Translation Memories screen: what an edited TM entry becomes, and what a save sends. The text of an entry is edited
 * like a segment (segmentEditing.ts: tags as markers, only the text between them changes); the plug-in writes the
 * slot texts back between the entry's own tags (TranslationMemoryManagement.cs WithTexts).
 */

/** The tokens with new text between the tags (the slot texts parseEditable gives): the entry as a save writes it. */
export function withTexts(tokens: TradosToken[], texts: string[]): TradosToken[] {
  const tags = tokens.filter((t) => t.t !== 'text');
  const out: TradosToken[] = [];
  texts.forEach((text, i) => {
    if (text) out.push({ t: 'text', v: text });
    if (i < tags.length) out.push(tags[i]);
  });
  return out;
}

const normalized = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort();

/** The custom fields whose values the draft changed (order and blanks aside): what a save sends; an empty list clears a field. */
export function fieldChanges(definitions: TmFieldDefinition[], entry: TmEntry, draft: Record<string, string[]>): TmFieldChange[] {
  return definitions.flatMap((definition) => {
    if (!(definition.name in draft)) return [];
    const before = normalized(entry.fields.find((f) => f.name.toLowerCase() === definition.name.toLowerCase())?.values ?? []);
    const after = normalized(draft[definition.name]);
    return before.join('\u0001') === after.join('\u0001') ? [] : [{ name: definition.name, values: after }];
  });
}

/** The values of each editable field of the TM, as the entry has them: where an edit starts. */
export function fieldDraft(definitions: TmFieldDefinition[], entry: TmEntry): Record<string, string[]> {
  return Object.fromEntries(definitions.filter((d) => d.type !== 'Unknown').map((d) => [d.name, entry.fields.find((f) => f.name.toLowerCase() === d.name.toLowerCase())?.values ?? []]));
}

/** A TMX file name for a TM: its name, language pair and the day, without characters Windows refuses in a file name. */
export function exportFileName(tm: string, source: string, target: string, date: Date): string {
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  // eslint-disable-next-line no-control-regex
  return `${`${tm} ${source}-${target} ${day}`.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim()}.tmx`;
}

/** A search result's identity: its TM and its translation unit (two entries with the same text stay two). */
export const entryKey = (entry: Pick<TmEntry, 'tm' | 'id' | 'guid'>) => `${entry.tm}\u0000${entry.id}\u0000${entry.guid}`;
