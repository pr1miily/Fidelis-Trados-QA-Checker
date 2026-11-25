import type { SegmentConfirmationLevel } from '../models';
import { attr, child, descendants, elements, localName, parseXml, textContent, type XmlElement, type XmlNode } from './xml';

/**
 * Read-only reader for Trados Studio bilingual files (.sdlxliff).
 *
 * Segment text is rendered as plain text in which inline tags appear as their
 * original markup (e.g. "{0}", "<p1>"), and the position of every tag is
 * recorded so checks can tell markup from translatable text.
 */

export type InlineTagKind = 'start' | 'end' | 'standalone';

export interface InlineTag {
  /** tag-defs id; Trados uses the same id in source and target. */
  id: string;
  kind: InlineTagKind;
  /** Text shown for the tag, e.g. "{0}", "<p1>", "</cf>". */
  text: string;
  start: number;
  end: number;
  /** True for formatting tag pairs (bold, font...), false for embedded markup and placeholders. */
  formatting: boolean;
  /** A piece of a tag pair Trados split at segment boundaries (SDL:AutoCloned): its pieces share the id. */
  cloned?: boolean;
}

export interface SegmentText {
  text: string;
  tags: InlineTag[];
}

export interface XliffSegment {
  /** mrk mid: the segment number shown in the Trados editor. */
  id: string;
  /** trans-unit id (paragraph unit). */
  paragraphUnitId: string;
  source: SegmentText;
  target: SegmentText;
  confirmation: SegmentConfirmationLevel;
  locked: boolean;
  origin?: string;
  originSystem?: string;
  percent?: number;
  /** Structure contexts of the paragraph, innermost last (e.g. the Excel cell). */
  contextIds: string[];
  commentIds: string[];
  /** sdl:value metadata of the translation (created_by, modified_on...). */
  values: Record<string, string>;
}

export interface XliffContext {
  id: string;
  type?: string;
  name?: string;
  props: Record<string, string>;
}

export interface XliffComment {
  text: string;
  severity?: string;
  user?: string;
  date?: string;
}

export interface XliffTagDef {
  id: string;
  startText?: string;
  endText?: string;
  placeholderText?: string;
  name?: string;
  formatting: boolean;
  cloned: boolean;
}

/** A whole paragraph unit (in Bilingual Excel files: one cell), with where each of its segments is. */
export interface ParagraphText {
  /** The text between the segments too (spaces, line breaks); formatting of the whole cell is left out. */
  text: string;
  tags: InlineTag[];
  segments: { id: string; start: number; end: number }[];
}

export interface XliffParagraph {
  source: ParagraphText;
  target: ParagraphText;
  /** Structure contexts of the paragraph, innermost last (e.g. the Excel cell). */
  contextIds: string[];
}

export interface XliffDocument {
  original?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  fileTypeId?: string;
  fileId?: string;
  createdAt?: string;
  segments: XliffSegment[];
  /** Translatable paragraph units by trans-unit id. */
  paragraphs: Map<string, XliffParagraph>;
  contexts: Map<string, XliffContext>;
  comments: Map<string, XliffComment[]>;
  /** Number of paragraph units (translatable and structure). */
  paragraphUnits: number;
}

export const CONFIRMATION: Record<string, SegmentConfirmationLevel> = {
  Unspecified: 'notTranslated',
  Draft: 'draft',
  Translated: 'translated',
  RejectedTranslation: 'translationRejected',
  ApprovedTranslation: 'translationApproved',
  RejectedSignOff: 'signOffRejected',
  ApprovedSignOff: 'signedOff',
};

function values(container: XmlElement | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const value of elements(container, 'value')) {
    const key = attr(value, 'key');
    if (key) result[key] = textContent(value);
  }
  return result;
}

function readTagDefs(header: XmlElement | undefined): Map<string, XliffTagDef> {
  const defs = new Map<string, XliffTagDef>();
  for (const tag of descendants(header, 'tag')) {
    const id = attr(tag, 'id');
    if (!id) continue;
    const bpt = child(tag, 'bpt');
    const ept = child(tag, 'ept');
    const ph = child(tag, 'ph') ?? child(tag, 'st');
    const props = { ...values(child(tag, 'bpt-props')), ...values(child(tag, 'props')) };
    const name = attr(bpt ?? ph, 'name');
    const embedded = 'OriginalEmbeddedContent' in props;
    defs.set(id, {
      id,
      name,
      startText: bpt ? textContent(bpt) : undefined,
      endText: ept ? textContent(ept) : undefined,
      placeholderText: ph ? textContent(ph) : undefined,
      formatting: Boolean(bpt) && !embedded && (props.ContentFormattingTagPairTypeKey === 'True' || name === 'cf'),
      cloned: props['SDL:AutoCloned'] === 'True',
    });
  }
  return defs;
}

function readContexts(header: XmlElement | undefined): Map<string, XliffContext> {
  const contexts = new Map<string, XliffContext>();
  for (const def of descendants(header, 'cxt-def')) {
    const id = attr(def, 'id');
    if (id) contexts.set(id, { id, type: attr(def, 'type'), name: attr(def, 'name'), props: values(child(def, 'props')) });
  }
  return contexts;
}

function readComments(root: XmlElement): Map<string, XliffComment[]> {
  const comments = new Map<string, XliffComment[]>();
  for (const def of descendants(root, 'cmt-def')) {
    const id = attr(def, 'id');
    if (!id) continue;
    comments.set(
      id,
      descendants(def, 'Comment').map((c) => ({ text: textContent(c).trim(), severity: attr(c, 'severity'), user: attr(c, 'user'), date: attr(c, 'date') })),
    );
  }
  return comments;
}

class SegmentRenderer {
  text = '';
  tags: InlineTag[] = [];
  commentIds: string[] = [];
  /** Paragraph mode: where each segment (mrk mtype="seg") is in the text. */
  segments: { id: string; start: number; end: number }[] = [];
  private inSegment = 0;

  constructor(
    private readonly defs: Map<string, XliffTagDef>,
    /** A whole paragraph: formatting tags outside the segments (the cell's font) are left out. */
    private readonly paragraph = false,
  ) {}

  private addTag(id: string, kind: InlineTagKind, text: string, formatting: boolean) {
    if (this.paragraph && this.inSegment === 0 && formatting) return;
    const start = this.text.length;
    this.text += text;
    this.tags.push({ id, kind, text, start, end: this.text.length, formatting, ...(kind !== 'standalone' && this.defs.get(id)?.cloned ? { cloned: true } : {}) });
  }

  private pairText(id: string, kind: 'start' | 'end'): { text: string; formatting: boolean } {
    const def = this.defs.get(id);
    if (def?.formatting) {
      const name = def.name || 'g';
      return { text: kind === 'start' ? `<${name}>` : `</${name}>`, formatting: true };
    }
    const raw = kind === 'start' ? def?.startText : def?.endText;
    return { text: raw || (kind === 'start' ? `<g${id}>` : `</g${id}>`), formatting: false };
  }

  render(nodes: XmlNode[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') {
        this.text += node;
        continue;
      }
      const name = localName(node.name);
      const id = attr(node, 'id') ?? attr(node, 'rid') ?? '';
      switch (name) {
        case 'g': {
          const open = this.pairText(id, 'start');
          this.addTag(id, 'start', open.text, open.formatting);
          this.render(node.children);
          const close = this.pairText(id, 'end');
          this.addTag(id, 'end', close.text, close.formatting);
          break;
        }
        case 'x': {
          const def = this.defs.get(id);
          this.addTag(id, 'standalone', def?.placeholderText || `<x${id}/>`, false);
          break;
        }
        case 'bx':
          this.addTag(id, 'start', this.pairText(id, 'start').text, this.defs.get(id)?.formatting ?? false);
          break;
        case 'ex':
          this.addTag(id, 'end', this.pairText(id, 'end').text, this.defs.get(id)?.formatting ?? false);
          break;
        case 'ph':
        case 'bpt':
        case 'ept':
        case 'it':
          this.addTag(id, name === 'bpt' ? 'start' : name === 'ept' ? 'end' : 'standalone', textContent(node), false);
          break;
        case 'mrk': {
          const type = attr(node, 'mtype');
          // Deleted text (a tracked change, or TQA feedback) is not part of the translation.
          if (type === 'x-sdl-deleted' || type === 'x-sdl-feedback-deleted') break;
          if (type === 'x-sdl-comment') {
            const cid = attr(node, 'cid');
            if (cid) this.commentIds.push(cid);
          }
          if (type === 'seg' && this.paragraph) {
            const start = this.text.length;
            this.inSegment++;
            this.render(node.children);
            this.inSegment--;
            this.segments.push({ id: attr(node, 'mid') ?? '', start, end: this.text.length });
            break;
          }
          this.render(node.children);
          break;
        }
        default:
          this.render(node.children);
      }
    }
  }
}

/** All mrk mtype="seg" elements below an element, in document order. */
function segmentMarkers(element: XmlElement | undefined): XmlElement[] {
  return descendants(element, 'mrk').filter((m) => attr(m, 'mtype') === 'seg');
}

function renderSegment(marker: XmlElement | undefined, defs: Map<string, XliffTagDef>): { text: SegmentText; commentIds: string[] } {
  const renderer = new SegmentRenderer(defs);
  if (marker) renderer.render(marker.children);
  return { text: { text: renderer.text, tags: renderer.tags }, commentIds: renderer.commentIds };
}

function renderParagraph(container: XmlElement | undefined, defs: Map<string, XliffTagDef>): ParagraphText {
  const renderer = new SegmentRenderer(defs, true);
  if (container) renderer.render(container.children);
  return { text: renderer.text, tags: renderer.tags, segments: renderer.segments };
}

function readTransUnit(unit: XmlElement, contextIds: string[], defs: Map<string, XliffTagDef>, out: XliffSegment[], paragraphs: Map<string, XliffParagraph>): void {
  if (attr(unit, 'translate') === 'no') return;
  const paragraphUnitId = attr(unit, 'id') ?? '';
  paragraphs.set(paragraphUnitId, { source: renderParagraph(child(unit, 'seg-source'), defs), target: renderParagraph(child(unit, 'target'), defs), contextIds });
  const sourceMarkers = segmentMarkers(child(unit, 'seg-source'));
  const targetMarkers = new Map(segmentMarkers(child(unit, 'target')).map((m) => [attr(m, 'mid') ?? '', m]));
  const segDefs = new Map(descendants(child(unit, 'seg-defs'), 'seg').map((s) => [attr(s, 'id') ?? '', s]));
  const unitComments = elements(unit, 'cmt').map((c) => attr(c, 'id') ?? '').filter(Boolean);

  for (const marker of sourceMarkers) {
    const id = attr(marker, 'mid') ?? String(out.length + 1);
    const def = segDefs.get(id);
    const source = renderSegment(marker, defs);
    const target = renderSegment(targetMarkers.get(id), defs);
    const percent = attr(def, 'percent');
    out.push({
      id,
      paragraphUnitId,
      source: source.text,
      target: target.text,
      confirmation: CONFIRMATION[attr(def, 'conf') ?? 'Unspecified'] ?? 'notTranslated',
      locked: attr(def, 'locked') === 'true',
      origin: attr(def, 'origin'),
      originSystem: attr(def, 'origin-system'),
      percent: percent !== undefined ? Number(percent) : undefined,
      contextIds,
      commentIds: [...unitComments, ...source.commentIds, ...target.commentIds],
      values: def ? values(def) : {},
    });
  }
}

function walkBody(element: XmlElement, inherited: string[], defs: Map<string, XliffTagDef>, document: XliffDocument, counter: { units: number }): void {
  for (const node of elements(element)) {
    const name = localName(node.name);
    if (name === 'group') {
      const own = descendants(child(node, 'cxts'), 'cxt').map((c) => attr(c, 'id') ?? '').filter(Boolean);
      walkBody(node, [...inherited, ...own], defs, document, counter);
    } else if (name === 'trans-unit') {
      counter.units++;
      readTransUnit(node, inherited, defs, document.segments, document.paragraphs);
    }
  }
}

/** Parses an .sdlxliff document (text already decoded). */
export function readSdlXliff(xml: string): XliffDocument {
  const root = parseXml(xml);
  const comments = readComments(root);
  const result: XliffDocument = { segments: [], paragraphs: new Map(), contexts: new Map(), comments, paragraphUnits: 0 };
  const counter = { units: 0 };

  for (const file of elements(root, 'file')) {
    const header = child(file, 'header');
    const defs = readTagDefs(header);
    for (const [id, context] of readContexts(header)) result.contexts.set(id, context);
    const info = values(child(header, 'file-info'));
    result.original ??= attr(file, 'original');
    result.sourceLanguage ??= attr(file, 'source-language');
    result.targetLanguage ??= attr(file, 'target-language');
    result.fileTypeId ??= textContent(descendants(header, 'filetype-id')[0]).trim() || undefined;
    result.fileId ??= info['SDL:FileId'];
    result.createdAt ??= info['SDL:CreationDate'];
    const body = child(file, 'body');
    if (body) walkBody(body, [], defs, result, counter);
  }
  result.paragraphUnits = counter.units;
  return result;
}

/**
 * The worksheet of an Excel cell context: Trados records the sheet's relationship id ("Sheet status", e.g. rId1)
 * on the first cell of each sheet, so a cell belongs to the last one recorded before it.
 */
export function cellSheetRelation(document: XliffDocument, contextIds: string[]): string | undefined {
  const cell = [...contextIds].reverse().find((id) => document.contexts.get(id)?.props['Source cell']);
  return cell ? sheetRelations(document).get(cell) : undefined;
}

const relationsByDocument = new WeakMap<XliffDocument, Map<string, string | undefined>>();

/** The sheet relation of every cell context, in one pass over the contexts (document order). */
function sheetRelations(document: XliffDocument): Map<string, string | undefined> {
  let relations = relationsByDocument.get(document);
  if (!relations) {
    relations = new Map();
    let relation: string | undefined;
    for (const [id, context] of document.contexts) {
      if (context.props['Sheet status']) relation = context.props['Sheet status'];
      relations.set(id, relation);
    }
    relationsByDocument.set(document, relations);
  }
  return relations;
}

/** Excel cell references of a segment's paragraph, when the file came from a Bilingual Excel file type. */
export function cellContext(document: XliffDocument, segment: Pick<XliffSegment, 'contextIds'>): { sourceCell?: string; targetCell?: string; sheetStatus?: string } {
  for (let i = segment.contextIds.length - 1; i >= 0; i--) {
    const context = document.contexts.get(segment.contextIds[i]);
    if (context?.props['Source cell'] || context?.props['Target cell']) {
      return { sourceCell: context.props['Source cell'], targetCell: context.props['Target cell'], sheetStatus: context.props['Sheet status'] };
    }
  }
  return {};
}
