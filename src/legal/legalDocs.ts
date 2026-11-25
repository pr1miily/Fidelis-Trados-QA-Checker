/**
 * The legal, privacy and compliance documents (docs/legal/*.md). The files are the single source: the About
 * section shows them and scripts/docs-pdf.mjs builds the PDF from them. Each file starts with front matter:
 *
 *   ---
 *   id: privacy
 *   order: 1
 *   title: Privacy Policy
 *   version: 0.1
 *   revised: 2026-10-19
 *   status: Project document — not legal advice
 *   ---
 */
export interface LegalDoc {
  id: string;
  order: number;
  title: string;
  version: string;
  revised: string;
  status: string;
  /** Markdown without the front matter and without the title line. */
  body: string;
}

/** The consolidated PDF built from the same files (npm run docs:pdf); the plug-in ships it as ui/legal.pdf. */
export const LEGAL_PDF_NAME = 'Fidelis — Legal, Privacy & Compliance Documentation.pdf';

export function parseLegalDoc(source: string): LegalDoc {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error('Legal document without front matter');
  const meta = Object.fromEntries(
    match[1].split(/\r?\n/).map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );
  for (const key of ['id', 'order', 'title', 'version', 'revised', 'status']) {
    if (!meta[key]) throw new Error(`Legal document ${meta.id ?? '?'} has no "${key}"`);
  }
  return {
    id: meta.id,
    order: Number(meta.order),
    title: meta.title,
    version: meta.version,
    revised: meta.revised,
    status: meta.status,
    body: match[2].replace(/^\s*# .*\r?\n/, ''),
  };
}

/** Approved documents carry a status starting with "Approved"; everything else is shown as a draft. */
export const isApproved = (doc: LegalDoc) => /^approved\b/i.test(doc.status);
