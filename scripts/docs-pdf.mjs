// npm run docs:pdf: builds the four documentation PDFs and the ZIP in docs/pdf/ from the Markdown in docs/.
//
// 1. Markdown -> one HTML file per document (marked): numbered headings, a table of contents, cross-references
//    rewritten to in-document links, Mermaid blocks left for the browser to draw, screenshots captioned.
// 2. The installed Microsoft Edge prints each HTML file twice (scripts/docs-pdf-print.mjs): the first PDF's outline
//    gives the page of every heading, which is written into the table of contents before the final print.
// 3. The four PDFs are zipped.
// Every link and anchor is checked first; the build stops on a broken one.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Marked } from 'marked';
import { printDocuments } from './docs-pdf-print.mjs';

const root = process.cwd();
const docsDir = path.join(root, 'docs');
const outDir = path.join(docsDir, 'pdf');
const buildDir = path.join(outDir, '.build');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const DOC_VERSION = '1.0';
// Local date (toISOString would give the UTC date).
const today = new Date().toLocaleDateString('sv-SE');
const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const commit = git('rev-parse', '--short', 'HEAD');
const dirty = git('status', '--porcelain', '--', 'src', 'plugin', 'scripts', 'docs', ':!docs/pdf') !== '';

const ALL = [
  'index.md',
  'architecture/overview.md', 'architecture/system-diagrams.md', 'architecture/modules.md',
  'features/feature-inventory.md', 'features/projects.md', 'features/translation-editor.md', 'features/qa-engine.md',
  'features/qa-configuration.md', 'features/qa-results.md', 'features/project-resources.md', 'features/termbases.md', 'features/external-files.md', 'features/qa-history.md', 'features/quality-analytics.md', 'features/predictive-qa.md', 'features/delivery-readiness.md', 'features/ai-integration.md',
  'features/authentication.md', 'features/reports.md', 'features/diagnostics.md', 'features/ui-reference.md',
  'integrations/trados-sdk.md', 'integrations/ai-providers.md', 'integrations/groupshare.md', 'integrations/mcp.md',
  'development/setup.md', 'development/codebase-reference.md', 'development/data-models.md', 'development/configuration.md',
  'development/extending-the-plugin.md', 'development/build-and-packaging.md', 'development/live-testing.md',
  'guides/user-manual.md', 'guides/installation.md', 'guides/ai-setup.md', 'guides/troubleshooting.md',
  'security/security-and-privacy.md',
  'testing/test-strategy.md', 'testing/test-results.md', 'testing/compatibility-matrix.md', 'testing/language-compatibility.md',
  'audit/product-audit.md', 'audit/defect-register.md', 'audit/feature-verification.md', 'audit/release-readiness.md',
  'release-notes.md',
];

// The legal documents are also shown in the plug-in's About section (src/screens/settings/LegalSettings.tsx).
const LEGAL = [
  'legal/README.md', 'legal/privacy-policy.md', 'legal/terms-of-use.md', 'legal/ai-usage-policy.md', 'legal/data-retention-policy.md',
  'legal/security-policy.md', 'legal/third-party-licenses.md', 'legal/acceptable-use-policy.md', 'legal/disclaimer.md',
];

/** Front matter ("---" key: value lines "---") of the docs/legal files; same format as src/legal/legalDocs.ts. */
function readDoc(file) {
  const source = readFileSync(path.join(docsDir, file), 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) return { meta: null, body: source };
  const meta = Object.fromEntries(match[1].split(/\r?\n/).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]));
  return { meta, body: match[2] };
}
const legalControl = readDoc('legal/README.md').meta;

const DOCUMENTS = [
  {
    file: 'Fidelis — Complete Application Documentation.pdf',
    title: 'Complete Application Documentation',
    subtitle: 'Architecture, features, integrations, development, guides, security, testing and audit',
    files: ALL,
  },
  {
    file: 'Fidelis — User Manual.pdf',
    title: 'User Manual',
    subtitle: 'Installing, configuring and using Fidelis in Trados Studio 2024',
    files: [
      'guides/user-manual.md', 'guides/installation.md', 'features/projects.md', 'features/qa-configuration.md',
      'features/qa-results.md', 'features/translation-editor.md', 'features/termbases.md', 'features/external-files.md', 'features/qa-history.md', 'features/quality-analytics.md', 'features/reports.md', 'guides/ai-setup.md',
      'features/ui-reference.md', 'guides/troubleshooting.md', 'features/qa-engine.md',
    ],
  },
  {
    file: 'Fidelis — Technical & Developer Guide.pdf',
    title: 'Technical & Developer Guide',
    subtitle: 'Architecture, code, data models, integrations, build, security and tests',
    files: [
      'architecture/overview.md', 'architecture/system-diagrams.md', 'architecture/modules.md',
      'development/setup.md', 'development/codebase-reference.md', 'development/data-models.md', 'development/configuration.md',
      'development/extending-the-plugin.md', 'development/build-and-packaging.md', 'development/live-testing.md',
      'integrations/trados-sdk.md', 'integrations/ai-providers.md', 'integrations/groupshare.md', 'integrations/mcp.md',
      'features/qa-engine.md', 'features/translation-editor.md', 'features/project-resources.md', 'features/termbases.md', 'features/external-files.md', 'features/qa-history.md', 'features/quality-analytics.md', 'features/ai-integration.md',
      'features/authentication.md', 'features/diagnostics.md', 'security/security-and-privacy.md', 'testing/test-strategy.md',
    ],
  },
  {
    file: 'Fidelis — Product Audit Report.pdf',
    title: 'Product Audit Report',
    subtitle: 'Audit, remediation and release readiness of version ' + version,
    files: [
      'audit/product-audit.md', 'audit/release-readiness.md', 'audit/defect-register.md', 'audit/feature-verification.md',
      'features/feature-inventory.md', 'testing/test-results.md', 'testing/test-strategy.md', 'testing/compatibility-matrix.md', 'testing/language-compatibility.md',
      'security/security-and-privacy.md', 'integrations/ai-providers.md', 'release-notes.md',
    ],
  },
  {
    file: 'Fidelis — Legal, Privacy & Compliance Documentation.pdf',
    title: 'Legal, Privacy & Compliance Documentation',
    subtitle: 'Privacy, terms of use, AI usage, data retention, security, licences, acceptable use and disclaimer',
    files: LEGAL,
    docVersion: legalControl.version,
    headerRight: legalControl.status,
    coverRows: [
      ['Revision date', legalControl.revised],
      ['Status', legalControl.status],
      ['Applies to', 'The Fidelis software; each deploying organization assesses its own legal and compliance obligations'],
    ],
    note: 'Generated from docs/legal by npm run docs:pdf. The About section of Fidelis shows the same files. These documents describe the software, are not legal advice and claim no compliance with any law, regulation or certification.',
    // The documentation package ZIP holds the four product documents only.
    zip: false,
  },
];

// ------------------------------------------------------------------ helpers

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const plain = (html) => decode(html.replace(/<[^>]+>/g, ''));
/** GitHub's heading anchors: lower case, punctuation removed, spaces to hyphens. */
const slug = (text) => text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
const keyOf = (file) => file.replace(/\.md$/, '').replace(/[\\/]/g, '-');
const titleOf = (file) => /^# (.+)$/m.exec(readDoc(file).body)?.[1].replace(/[`*]/g, '').trim() ?? file;

/** Anchors of every Markdown file, for link checking: GitHub slugs with -1, -2 for repeats. */
const anchors = new Map();
for (const file of [...ALL, ...LEGAL]) {
  const seen = new Map();
  const ids = new Set();
  let fence = false;
  for (const line of readDoc(file).body.split(/\r?\n/)) {
    if (/^```/.test(line)) fence = !fence;
    const heading = !fence && /^(#{1,6}) (.+)$/.exec(line);
    if (!heading) continue;
    const text = new Marked().parseInline(heading[2]);
    const base = slug(plain(text));
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    ids.add(n === 0 ? base : `${base}-${n}`);
  }
  anchors.set(file, ids);
}

const problems = [];

// ------------------------------------------------------------------ one document

function buildDocument(doc) {
  const included = new Set(doc.files);
  const headings = [];
  let figure = 0;
  let chapterNo = 0;
  const chapters = doc.files.map((file) => {
    const { meta, body } = readDoc(file);
    // A file with order 0 (the legal document control) is an unnumbered chapter, so the policies keep the numbers 1-8 of the About section.
    const numbered = meta?.order !== '0';
    const chapter = numbered ? ++chapterNo : 0;
    const num = (n) => (numbered ? n : '');
    // Legal documents number their own sections ("1. Scope"), as the About section shows them: no second number.
    const subNum = (n) => (numbered && !meta?.version ? n : '');
    const prefix = keyOf(file);
    const dir = path.posix.dirname(file);
    const counters = [chapter, 0, 0];
    const seen = new Map();
    let first = true;
    let section = '';

    const resolveLink = (href) => {
      if (/^(https?:|mailto:)/i.test(href)) return { external: href };
      const [target, hash = ''] = href.split('#');
      if (!target) {
        if (!anchors.get(file).has(hash)) problems.push(`${file}: anchor #${hash} not found`);
        return { internal: `#${prefix}--${hash}` };
      }
      const resolved = path.posix.normalize(path.posix.join(dir, target));
      if (resolved.endsWith('.md') && anchors.has(resolved)) {
        if (hash && !anchors.get(resolved).has(hash)) problems.push(`${file}: link to ${href} (anchor not found)`);
        if (!included.has(resolved)) return { elsewhere: titleOf(resolved) };
        return { internal: hash ? `#${keyOf(resolved)}--${hash}` : `#${keyOf(resolved)}` };
      }
      // Source files and folders of the repository: shown as text, checked for existence.
      const onDisk = path.join(docsDir, ...resolved.split('/'));
      if (!existsSync(onDisk)) problems.push(`${file}: link to ${href} (file not found)`);
      return { text: true, repoPath: path.posix.normalize(`docs/${resolved}`) };
    };

    const marked = new Marked({
      gfm: true,
      renderer: {
        heading({ tokens, depth }) {
          const html = this.parser.parseInline(tokens);
          section = plain(html).replace(/^\d+\.\s*/, '');
          const base = slug(plain(html));
          const n = seen.get(base) ?? 0;
          seen.set(base, n + 1);
          const id = `${prefix}--${n === 0 ? base : `${base}-${n}`}`;
          if (depth === 1 && first) {
            first = false;
            const number = num(String(chapter));
            headings.push({ id: prefix, level: 1, number, text: plain(html) });
            // Legal documents: version, revision date and approval status under the title, as in the About section.
            const docMeta = meta?.version
              ? `<table class="doc-meta"><tr><th>Version</th><td>${escapeHtml(meta.version)}</td><th>Revised</th><td>${escapeHtml(meta.revised)}</td><th>Status</th><td>${escapeHtml(meta.status)}</td></tr></table>\n`
              : '';
            return `<h1 class="chapter" id="${prefix}">${number ? `<span class="hnum">${number}</span> ` : ''}${html}</h1><a id="${id}"></a>\n${docMeta}`;
          }
          if (depth === 2 || depth === 3) {
            const level = depth - 1;
            counters[level]++;
            for (let i = level + 1; i < counters.length; i++) counters[i] = 0;
            const number = subNum(counters.slice(0, level + 1).join('.'));
            headings.push({ id, level: depth, number, text: plain(html) });
            return `<h${depth} id="${id}">${number ? `<span class="hnum">${number}</span> ` : ''}${html}</h${depth}>\n`;
          }
          return `<h${Math.min(depth, 6)} id="${id}">${html}</h${Math.min(depth, 6)}>\n`;
        },
        link({ href, tokens }) {
          const text = this.parser.parseInline(tokens);
          const link = resolveLink(href);
          if (link.external) return `<a class="ext" href="${escapeHtml(link.external)}">${text}</a>`;
          if (link.internal) return `<a href="${escapeHtml(link.internal)}">${text}</a>`;
          if (link.elsewhere) return `${text} <span class="xref">(see “${escapeHtml(link.elsewhere)}” in the Complete Application Documentation)</span>`;
          // Repository files: the path is shown when the link text does not already name it.
          const name = link.repoPath.replace(/\/$/, '').split('/').pop();
          return plain(text).includes(name) ? text : `${text} <span class="xref">(<code>${escapeHtml(link.repoPath)}</code>)</span>`;
        },
        image({ href, text }) {
          const src = path.join(docsDir, ...path.posix.normalize(path.posix.join(dir, href)).split('/'));
          if (!existsSync(src)) problems.push(`${file}: image ${href} not found`);
          return `<img src="${pathToFileURL(src).href}" alt="${escapeHtml(text)}">`;
        },
        paragraph({ tokens }) {
          // A paragraph that is only an image becomes a numbered figure.
          if (tokens.length === 1 && tokens[0].type === 'image') {
            figure++;
            const img = this.parser.parseInline(tokens);
            return `<figure class="shot">${img}<figcaption>Figure ${figure}. ${escapeHtml(tokens[0].text)}. Screenshot of the real application in demo mode (fictional data).</figcaption></figure>\n`;
          }
          return `<p>${this.parser.parseInline(tokens)}</p>\n`;
        },
        code({ text, lang }) {
          if (lang === 'mermaid') {
            figure++;
            return `<figure class="diagram"><pre class="mermaid">${escapeHtml(text)}</pre><figcaption>Figure ${figure}. Diagram: ${escapeHtml(section)}.</figcaption></figure>\n`;
          }
          return `<pre class="code"><code>${escapeHtml(text)}</code></pre>\n`;
        },
      },
    });
    return `<section class="doc" data-source="docs/${file}">\n${marked.parse(body)}</section>`;
  });

  const toc = headings
    .filter((h) => h.level <= 2)
    .map((h) => `<li class="toc-${h.level}"><a href="#${h.id}"><span class="toc-num">${h.number}</span><span class="toc-text">${escapeHtml(h.text)}</span><span class="toc-page" data-num="${h.number}" data-text="${escapeHtml(h.text)}">000</span></a></li>`)
    .join('\n');

  const header = `Fidelis — ${doc.title}`;
  const css = readFileSync(path.join(root, 'scripts', 'docs-pdf.css'), 'utf8')
    .replaceAll('%HEADER%', header.replace(/"/g, '\\"'))
    .replaceAll('%VERSION%', doc.headerRight ?? `Version ${version} · document ${DOC_VERSION}`)
    .replaceAll('%DATE%', `Generated ${today}`);
  const mermaidUrl = pathToFileURL(path.join(root, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js')).href;
  const source = commit ? `git ${commit}${dirty ? ' + working-tree changes' : ''}` : 'working tree';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(header)}</title><style>${css}</style>
<script src="${mermaidUrl}"></script></head>
<body>
<section class="cover">
  <div class="cover-brand">Fidelis</div>
  <h1 class="cover-title">${escapeHtml(doc.title)}</h1>
  <p class="cover-subtitle">${escapeHtml(doc.subtitle)}</p>
  <table class="cover-meta">
    <tr><th>Product</th><td>Fidelis for Trados Studio 2024</td></tr>
    <tr><th>Application version</th><td>${escapeHtml(version)}</td></tr>
    <tr><th>Document version</th><td>${escapeHtml(doc.docVersion ?? DOC_VERSION)}</td></tr>
    ${(doc.coverRows ?? []).map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('\n    ')}
    <tr><th>Generated</th><td>${today}</td></tr>
    <tr><th>Source</th><td>${escapeHtml(source)}</td></tr>
    <tr><th>Classification</th><td>Internal</td></tr>
  </table>
  <p class="cover-note">${doc.note ? escapeHtml(doc.note) : 'Generated from the Markdown documentation in <code>docs/</code> by <code>npm run docs:pdf</code>. Screenshots show the real application in demo mode with fictional data. Examples use synthetic content.'}</p>
</section>
<nav class="toc"><h1 class="toc-title">Contents</h1><ol>${toc}</ol></nav>
${chapters.join('\n')}
<script>
  window.__ready = (async () => {
    const errors = [];
    if (window.mermaid) {
      // Diagrams are scaled to the page width: long sequence messages wrap so the text stays readable in print.
      mermaid.initialize({
        startOnLoad: false, theme: 'neutral', securityLevel: 'strict', fontFamily: 'Segoe UI, sans-serif',
        themeVariables: { fontSize: '15px' },
        flowchart: { htmlLabels: true, useMaxWidth: true, wrappingWidth: 170 },
        sequence: { useMaxWidth: true, wrap: true, width: 130, actorMargin: 20, messageMargin: 28, boxMargin: 6, mirrorActors: false, messageFontSize: 14, actorFontSize: 14, noteFontSize: 13 },
      });
      // Each diagram is parsed first, so a broken one is reported with its document and the parser's message.
      for (const pre of document.querySelectorAll('pre.mermaid')) {
        try {
          await mermaid.parse(pre.textContent);
        } catch (error) {
          errors.push((pre.closest('section.doc')?.dataset.source ?? '') + ': ' + String(error?.message ?? error).split('\\n').slice(0, 3).join(' '));
        }
      }
      if (errors.length === 0) await mermaid.run({ querySelector: 'pre.mermaid' });
    }
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })));
    return { images: [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src), diagrams: document.querySelectorAll('pre.mermaid svg').length, diagramErrors: errors };
  })();
</script>
</body></html>`;
}

// ------------------------------------------------------------------ build

// npm run docs:pdf -- --only legal: prints only the documents whose title contains the word; the package ZIP is left as it is.
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? (process.argv[onlyAt + 1] ?? '').toLowerCase() : null;
const selected = only === null ? DOCUMENTS : DOCUMENTS.filter((doc) => doc.title.toLowerCase().includes(only));
if (selected.length === 0) {
  console.error(`No document title contains "${only}".`);
  process.exit(1);
}
rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });
const jobs = selected.map((doc, i) => {
  const html = path.join(buildDir, `doc-${i + 1}.html`);
  writeFileSync(html, buildDocument(doc));
  return { html, pdf: path.join(outDir, doc.file), title: doc.title, zip: doc.zip !== false };
});
if (problems.length > 0) {
  console.error(`\n${[...new Set(problems)].join('\n')}\n\n${new Set(problems).size} broken link(s) or missing file(s). Nothing was printed.`);
  process.exit(1);
}
console.log(`> ${jobs.length} documents converted, all links and anchors resolved`);

try {
  await printDocuments(jobs, root);
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}\n\nPrinting failed.`);
  process.exit(1);
}

if (only !== null) {
  rmSync(buildDir, { recursive: true, force: true });
  process.exit(0);
}
const zip = path.join(outDir, 'Fidelis — Complete Documentation Package.zip');
rmSync(zip, { force: true });
// Windows PowerShell 5.1 reads its command line in the ANSI code page, which loses the "—" of the file names:
// the paths travel in environment variables instead.
const zipEnv = { ...process.env, DOCS_ZIP: zip, DOCS_PDFS: jobs.filter((j) => j.zip).map((j) => j.pdf).join('|') };
const zipped = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Compress-Archive -LiteralPath ($env:DOCS_PDFS -split '\\|') -DestinationPath $env:DOCS_ZIP -CompressionLevel Optimal"], { stdio: 'inherit', env: zipEnv });
if (zipped.status !== 0 || !existsSync(zip)) {
  console.error('\nThe ZIP could not be created.');
  process.exit(1);
}
rmSync(buildDir, { recursive: true, force: true });
console.log(`> ${path.relative(root, zip)}`);
