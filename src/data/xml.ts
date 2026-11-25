/**
 * Small non-validating XML parser for the well-formed files Trados and Excel
 * write (.sdlxliff, .sdlproj, .sdltpl, .sdlftsettings, OOXML parts).
 *
 * It keeps mixed content in document order (segment text interleaved with
 * inline tags), which is what the bilingual readers need. Runs unchanged in
 * the browser, WebView2 and Node.
 */

export interface XmlElement {
  /** Qualified name as written, e.g. "sdl:seg". */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export type XmlNode = XmlElement | string;

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body] ?? match;
  });
}

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTRIBUTE)) attrs[match[1]] = decodeEntities(match[2] ?? match[3] ?? '');
  return attrs;
}

/** Index of the ">" that closes the tag starting at `from`, skipping quoted attribute values. */
function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const ch = xml[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

export class XmlParseError extends Error {}

/** Parses a document and returns its root element. */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;

  const pushText = (text: string) => {
    if (!text) return;
    const parent = stack[stack.length - 1];
    const last = parent.children[parent.children.length - 1];
    if (typeof last === 'string') parent.children[parent.children.length - 1] = last + text;
    else parent.children.push(text);
  };

  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      pushText(decodeEntities(xml.slice(i)));
      break;
    }
    if (lt > i) pushText(decodeEntities(xml.slice(i, lt)));

    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end < 0 ? xml.length : end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      pushText(xml.slice(lt + 9, end < 0 ? xml.length : end));
      i = end < 0 ? xml.length : end + 3;
    } else if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end < 0 ? xml.length : end + 2;
    } else if (xml.startsWith('<!', lt)) {
      // DOCTYPE (with an optional internal subset).
      const bracket = xml.indexOf('[', lt);
      const close = xml.indexOf('>', lt);
      if (bracket >= 0 && bracket < close) {
        const end = xml.indexOf(']>', bracket);
        i = end < 0 ? xml.length : end + 2;
      } else {
        i = close < 0 ? xml.length : close + 1;
      }
    } else if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt);
      if (end < 0) throw new XmlParseError('Unterminated closing tag');
      const name = xml.slice(lt + 2, end).trim();
      // Tolerate a stray closing tag rather than failing the whole file.
      for (let depth = stack.length - 1; depth > 0; depth--) {
        if (stack[depth].name === name) {
          stack.length = depth;
          break;
        }
      }
      i = end + 1;
    } else {
      const end = tagEnd(xml, lt + 1);
      if (end < 0) throw new XmlParseError('Unterminated start tag');
      let body = xml.slice(lt + 1, end);
      const selfClosing = body.endsWith('/');
      if (selfClosing) body = body.slice(0, -1);
      const space = body.search(/\s/);
      const name = space < 0 ? body : body.slice(0, space);
      const element: XmlElement = { name, attrs: space < 0 ? {} : parseAttributes(body.slice(space)), children: [] };
      stack[stack.length - 1].children.push(element);
      if (!selfClosing) stack.push(element);
      i = end + 1;
    }
  }

  const documentElement = root.children.find((c): c is XmlElement => typeof c !== 'string');
  if (!documentElement) throw new XmlParseError('The file contains no XML element');
  return documentElement;
}

// ---------------------------------------------------------------- helpers

export function localName(name: string): string {
  const colon = name.indexOf(':');
  return colon >= 0 ? name.slice(colon + 1) : name;
}

export function isElement(node: XmlNode | undefined): node is XmlElement {
  return typeof node === 'object' && node !== null;
}

/** Element children, optionally filtered by local name. */
export function elements(parent: XmlElement | undefined, name?: string): XmlElement[] {
  if (!parent) return [];
  const result: XmlElement[] = [];
  for (const child of parent.children) {
    if (typeof child !== 'string' && (!name || localName(child.name) === name)) result.push(child);
  }
  return result;
}

export function child(parent: XmlElement | undefined, name: string): XmlElement | undefined {
  if (!parent) return undefined;
  for (const node of parent.children) {
    if (typeof node !== 'string' && localName(node.name) === name) return node;
  }
  return undefined;
}

/** Follows a path of local names, e.g. path(root, 'SettingsBundles', 'SettingsBundle'). */
export function path(parent: XmlElement | undefined, ...names: string[]): XmlElement | undefined {
  let current = parent;
  for (const name of names) current = child(current, name);
  return current;
}

/** All descendants with this local name, in document order. */
export function descendants(parent: XmlElement | undefined, name: string): XmlElement[] {
  const result: XmlElement[] = [];
  const visit = (element: XmlElement) => {
    for (const node of element.children) {
      if (typeof node === 'string') continue;
      if (localName(node.name) === name) result.push(node);
      visit(node);
    }
  };
  if (parent) visit(parent);
  return result;
}

/** Concatenated text content. */
export function textContent(element: XmlElement | undefined): string {
  if (!element) return '';
  let text = '';
  for (const node of element.children) text += typeof node === 'string' ? node : textContent(node);
  return text;
}

/** Attribute by qualified or local name. */
export function attr(element: XmlElement | undefined, name: string): string | undefined {
  if (!element) return undefined;
  if (name in element.attrs) return element.attrs[name];
  for (const key of Object.keys(element.attrs)) if (localName(key) === name) return element.attrs[key];
  return undefined;
}
