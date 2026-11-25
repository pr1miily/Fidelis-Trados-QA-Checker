// npm run guide:build: builds the Fidelis User Guide (user-guide/site/) from user-guide/articles/*.md and guide.json.
//
// Kept apart from the technical documentation in docs/: its own content, layout, styles, search and media.
// Output is plain static HTML that works from disk (file://) or any web server: one page per article, a home
// page, a search page and a search index loaded as a script (fetch is not allowed from file://).
// The build stops on a broken article link, a missing image, an article not listed in guide.json or a listed
// article that does not exist.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const guideDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const articlesDir = path.join(guideDir, 'articles');
const mediaDir = path.join(guideDir, 'media');
const outDir = path.join(guideDir, 'site');
const guide = JSON.parse(readFileSync(path.join(guideDir, 'guide.json'), 'utf8'));
const problems = [];

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const slugify = (text) => stripTags(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** "---" key: value lines "---" front matter; same shape as the legal documents (scripts/docs-pdf.mjs). */
function readArticle(slug) {
  const file = path.join(articlesDir, `${slug}.md`);
  const source = readFileSync(file, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`${slug}.md has no front matter (title, summary).`);
  // A value may be quoted ("…") when it contains a colon.
  const meta = Object.fromEntries(match[1].split(/\r?\n/).filter((line) => line.includes(':')).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim().replace(/^"(.*)"$/, '$1')]));
  if (!meta.title || !meta.summary) throw new Error(`${slug}.md needs a title and a summary in its front matter.`);
  const list = (value) => (value ? value.split(',').map((item) => item.trim()).filter(Boolean) : []);
  return { slug, title: meta.title, summary: meta.summary, related: list(meta.related), keywords: list(meta.keywords), body: match[2] };
}

// ---------- Articles, in the order of guide.json ----------

const articles = [];
for (const category of guide.categories) {
  for (const slug of category.articles) articles.push({ ...readArticle(slug), category });
}
const bySlug = new Map(articles.map((article) => [article.slug, article]));
for (const file of readdirSync(articlesDir).filter((name) => name.endsWith('.md'))) {
  if (!bySlug.has(file.slice(0, -3))) problems.push(`articles/${file} is not listed in any category of guide.json.`);
}

/** Links to a heading ("slug#heading", "#heading"), checked once every article is rendered and its heading ids known. */
const anchorLinks = [];

/** An article link: "slug" or "slug#heading"; anything with a scheme, a dot or a slash is left as it is. */
function resolveLink(href, from) {
  if (href.startsWith('#')) {
    anchorLinks.push({ from, slug: from.slice(0, -3), hash: href.slice(1) });
    return href;
  }
  if (/^[a-z]+:|^\/|\.|\//i.test(href)) return href;
  const [slug, hash] = href.split('#');
  if (!bySlug.has(slug)) {
    problems.push(`${from}: link to unknown article "${slug}".`);
    return href;
  }
  if (hash) anchorLinks.push({ from, slug, hash });
  return `${slug}.html${hash ? `#${hash}` : ''}`;
}

/** Display size: PNG screenshots are captured at 2x (capture.mjs), GIF demos at 1x. */
function imageSize(file) {
  const bytes = readFileSync(file);
  if (file.endsWith('.gif')) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  return { width: Math.round(bytes.readUInt32BE(16) / 2), height: Math.round(bytes.readUInt32BE(20) / 2) };
}

const CALLOUTS = {
  TIP: { title: 'Tip', icon: '💡' },
  NOTE: { title: 'Good to know', icon: 'ℹ️' },
  IMPORTANT: { title: 'Important', icon: '❗' },
  WARNING: { title: 'Be careful', icon: '⚠️' },
  TRADOS: { title: 'Do this in Trados Studio', icon: 'T' },
  EXAMPLE: { title: 'Example', icon: '📝' },
};

function render(article) {
  const toc = [];
  const used = new Set();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        let id = slugify(html) || 'section';
        while (used.has(id)) id += '-2';
        used.add(id);
        if (depth === 2 || depth === 3) toc.push({ id, depth, text: stripTags(html) });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${html}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const target = resolveLink(href, `${article.slug}.md`);
        const external = /^https?:/i.test(target);
        return `<a href="${escapeHtml(target)}"${title ? ` title="${escapeHtml(title)}"` : ''}${external ? ' target="_blank" rel="noopener"' : ''}>${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, title, text }) {
        const caption = title ? `<figcaption>${escapeHtml(title)}</figcaption>` : '';
        if (href === 'pending') {
          return `</p><figure class="figure pending" role="note"><div class="pending-box"><strong>Visual pending</strong><span>${escapeHtml(text)}</span></div>${caption}</figure><p>`;
        }
        const file = path.join(guideDir, href);
        if (!existsSync(file)) {
          problems.push(`${article.slug}.md: image ${href} does not exist.`);
          return '';
        }
        const animated = href.endsWith('.gif');
        const { width, height } = imageSize(file);
        return `</p><figure class="figure${animated ? ' animated' : ''}"><a class="zoom" href="${escapeHtml(href)}"><img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" width="${width}" height="${height}" loading="lazy"></a>${animated ? '<span class="figure-badge">Animated demo</span>' : ''}${caption}</figure><p>`;
      },
      blockquote({ tokens }) {
        const inner = this.parser.parse(tokens);
        const match = /^<p>\[!(\w+)\]\s*/.exec(inner);
        const kind = match && CALLOUTS[match[1].toUpperCase()];
        if (!kind) return `<blockquote>${inner}</blockquote>`;
        return `<aside class="callout callout-${match[1].toLowerCase()}"><div class="callout-title"><span class="callout-icon" aria-hidden="true">${kind.icon}</span>${kind.title}</div>${inner.replace(match[0], '<p>')}</aside>`;
      },
    },
  });
  // Figures are block content: drop the empty paragraphs the image renderer leaves around them.
  const html = marked.parse(article.body).replace(/<p>\s*<\/p>/g, '');
  article.ids = used;
  return { html, toc };
}

// ---------- Page layout ----------

const sidebar = (current) => `
<nav class="kb-sidebar" id="kb-sidebar" aria-label="User guide">
  <a class="kb-side-home${current === 'index' ? ' current' : ''}" href="index.html">Home</a>
  ${guide.categories
    .map(
      (category) => `<section class="kb-side-group">
    <h2>${escapeHtml(category.title)}</h2>
    <ul>${category.articles.map((slug) => `<li><a href="${slug}.html"${slug === current ? ' class="current" aria-current="page"' : ''}>${escapeHtml(bySlug.get(slug).title)}</a></li>`).join('')}</ul>
  </section>`,
    )
    .join('\n')}
</nav>`;

const page = ({ slug, title, description, body, toc = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · ${escapeHtml(guide.title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="icon" href="assets/icon.png">
<link rel="stylesheet" href="assets/guide.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="kb-header">
  <button class="kb-menu" type="button" aria-controls="kb-sidebar" aria-expanded="false"><span aria-hidden="true">☰</span><span class="sr">Menu</span></button>
  <a class="kb-brand" href="index.html"><img src="assets/icon.png" alt="" width="28" height="28"><span>${escapeHtml(guide.product)}</span><span class="kb-brand-sub">User Guide</span></a>
  <form class="kb-search" action="search.html" role="search">
    <label class="sr" for="kb-q">Search the user guide</label>
    <input id="kb-q" name="q" type="search" placeholder="Search the guide…" autocomplete="off" aria-controls="kb-results" aria-expanded="false">
    <kbd class="kb-search-key" aria-hidden="true">/</kbd>
    <div class="kb-results" id="kb-results" role="listbox" hidden></div>
  </form>
</header>
<div class="kb-layout${toc ? ' has-toc' : ''}">
${sidebar(slug)}
<main id="main" class="kb-main" tabindex="-1">
${body}
</main>
${toc}
</div>
<footer class="kb-footer">${escapeHtml(guide.footer)}</footer>
<script src="assets/search-index.js"></script>
<script src="assets/guide.js"></script>
</body>
</html>
`;

// ---------- Build ----------

rmSync(outDir, { recursive: true, force: true });
mkdirSync(path.join(outDir, 'assets'), { recursive: true });
mkdirSync(path.join(outDir, 'media'), { recursive: true });

const searchIndex = [];
articles.forEach((article, index) => {
  const { html, toc } = render(article);
  const { category } = article;
  const prev = articles[index - 1];
  const next = articles[index + 1];
  for (const slug of article.related) if (!bySlug.has(slug)) problems.push(`${article.slug}.md: related article "${slug}" does not exist.`);
  const related = article.related.filter((slug) => bySlug.has(slug)).map((slug) => bySlug.get(slug));
  const tocHtml = toc.length >= 2
    ? `<aside class="kb-toc" aria-label="On this page"><h2>On this page</h2><ul>${toc.map((item) => `<li class="toc-${item.depth}"><a href="#${item.id}">${escapeHtml(item.text)}</a></li>`).join('')}</ul></aside>`
    : '';
  const body = `
<nav class="kb-crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a><span aria-hidden="true">›</span><a href="index.html#${category.id}">${escapeHtml(category.title)}</a><span aria-hidden="true">›</span><span aria-current="page">${escapeHtml(article.title)}</span></nav>
<article class="kb-article">
<h1>${escapeHtml(article.title)}</h1>
<p class="kb-lead">${escapeHtml(article.summary)}</p>
${html}
</article>
${related.length ? `<section class="kb-related"><h2>Related articles</h2><ul>${related.map((item) => `<li><a href="${item.slug}.html"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.summary)}</span></a></li>`).join('')}</ul></section>` : ''}
<nav class="kb-pager" aria-label="Previous and next articles">
${prev ? `<a class="prev" href="${prev.slug}.html"><span>← Previous</span><strong>${escapeHtml(prev.title)}</strong></a>` : '<span></span>'}
${next ? `<a class="next" href="${next.slug}.html"><span>Next →</span><strong>${escapeHtml(next.title)}</strong></a>` : '<span></span>'}
</nav>`;
  writeFileSync(path.join(outDir, `${article.slug}.html`), page({ slug: article.slug, title: article.title, description: article.summary, body, toc: tocHtml }));
  searchIndex.push({
    slug: article.slug,
    title: article.title,
    category: category.title,
    summary: article.summary,
    keywords: article.keywords.join(' '),
    headings: toc.map((item) => item.text).join(' · '),
    sections: toc.map((item) => [item.id, item.text]),
    text: stripTags(html.replace(/<a class="anchor"[^>]*>#<\/a>/g, '')),
  });
});

for (const link of anchorLinks) {
  if (!bySlug.get(link.slug)?.ids?.has(link.hash)) problems.push(`${link.from}: link to "${link.slug}#${link.hash}", but that article has no such heading.`);
}
for (const goal of guide.goals) {
  if (!bySlug.has(goal.article.split('#')[0])) problems.push(`guide.json: goal "${goal.label}" links to unknown article "${goal.article}".`);
}
const home = `
<section class="kb-hero">
  <h1>${escapeHtml(guide.welcome.title)}</h1>
  <p>${escapeHtml(guide.welcome.text)}</p>
  <a class="kb-cta" href="${guide.categories[0].articles[0]}.html">New to ${escapeHtml(guide.product)}? Start here →</a>
</section>
<section class="kb-goals" aria-labelledby="goals-title">
  <h2 id="goals-title">What do you want to do?</h2>
  <ul>${guide.goals
    .map((goal) => {
      const [slug, hash] = goal.article.split('#');
      return `<li><a href="${slug}.html${hash ? `#${hash}` : ''}"><span class="goal-icon" aria-hidden="true">${goal.icon}</span><span class="goal-text">${escapeHtml(goal.label)}</span><span class="goal-to">${escapeHtml(bySlug.get(slug)?.title ?? '')}</span></a></li>`;
    })
    .join('')}</ul>
</section>
<section class="kb-categories" aria-label="All topics">
${guide.categories
  .map(
    (category) => `<section class="kb-category" id="${category.id}">
  <h2>${escapeHtml(category.title)}</h2>
  <p>${escapeHtml(category.description)}</p>
  <ul>${category.articles.map((slug) => `<li><a href="${slug}.html">${escapeHtml(bySlug.get(slug).title)}</a></li>`).join('')}</ul>
</section>`,
  )
  .join('\n')}
</section>`;
writeFileSync(path.join(outDir, 'index.html'), page({ slug: 'index', title: 'Home', description: guide.welcome.text, body: home }));
writeFileSync(
  path.join(outDir, 'search.html'),
  page({ slug: 'search', title: 'Search', description: 'Search the user guide.', body: '<h1>Search results</h1><p class="kb-lead" id="kb-search-summary">Type what you are looking for in the search box above.</p><ul class="kb-search-page" id="kb-search-page"></ul>' }),
);
writeFileSync(path.join(outDir, 'assets', 'search-index.js'), `window.GUIDE_INDEX = ${JSON.stringify(searchIndex)};\n`);
for (const file of ['guide.css', 'guide.js', 'icon.png']) copyFileSync(path.join(guideDir, 'theme', file), path.join(outDir, 'assets', file));
for (const file of readdirSync(mediaDir)) copyFileSync(path.join(mediaDir, file), path.join(outDir, 'media', file));

if (problems.length) {
  console.error(`\nThe user guide has ${problems.length} problem(s):\n- ${problems.join('\n- ')}\n`);
  process.exit(1);
}
console.log(`User guide: ${articles.length} articles in ${guide.categories.length} categories -> ${path.relative(process.cwd(), outDir)}${path.sep}index.html`);
