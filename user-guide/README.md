# Fidelis User Guide (source)

The user-facing knowledge base for translators, reviewers and project managers. It is separate from the technical documentation in `docs/`: its own articles, navigation, design, search and media. Nothing here is used by `docs/` or by the app.

```
user-guide/
  guide.json        categories (with the order of their articles) and the home page's "What do you want to do?" goals
  articles/*.md     one article per file (front matter + Markdown)
  media/            screenshots (.png, captured at 2x) and GIF demos (.gif, 1x)
  theme/            the site's CSS, script and icon
  tools/build.mjs   builds the site into user-guide/site/ (not committed)
  tools/capture.mjs captures the screenshots and GIFs; tools/shots.mjs lists them
```

## Build and view

```
npm run guide:build
```

Open `user-guide/site/index.html` in a browser, or put the `site` folder on any web server or shared folder. The build stops with a list of problems when a link, an anchor (`article#heading`), an image or a related article does not exist, or when an article is not listed in `guide.json`.

## Add a guide

1. Create `articles/<slug>.md`:

   ```
   ---
   title: Checking something
   summary: One sentence that says what the reader can do.
   related: run-qa, review-findings
   keywords: words people may search for, synonyms
   ---

   ## What is this feature?
   …
   ```

2. Add `<slug>` to a category in `guide.json` (the position sets the sidebar order and Previous / Next).
3. Optionally add a goal to `guide.json`.
4. `npm run guide:build`.

Feature guides follow the same sections: *What is this feature?*, *When should I use it?*, *Before you begin*, *How to use it*, *What should I expect?*, *What should I do next?*, *Common mistakes*.

## Writing conventions

- Plain language, second person, short sentences. Explain a term the first time it appears; add it to `articles/glossary.md`.
- Button and screen names exactly as in the app, in **bold**. Keys as `<kbd>Ctrl</kbd>+<kbd>K</kbd>`.
- Numbered lists are rendered as steps.
- Link to another article with its slug: `[Running a QA check](run-qa)` or `[…](run-qa#check-only-some-files)`.
- Callouts: `> [!TIP]`, `> [!NOTE]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!EXAMPLE]`, and `> [!TRADOS]` for what the user does in Trados Studio rather than in Fidelis.
- Images: `![What the image shows](media/name.png "Caption")`. GIFs get an *Animated demo* badge.
- A visual that cannot be captured: `![What it will show](pending "Why it is pending")`. Never draw or mock up the app.
- Document only what the app does now; say plainly what it does not do.

## Screenshots and GIFs

They come from the real Fidelis UI in the browser preview, in **demo mode** (fictional projects, so no client data can appear).

1. `npm run dev` (keep it running).
2. `npm run guide:capture` for all of them, or `npm run guide:capture -- qa-history history` for some.

Needs Microsoft Edge, and Python 3 with Pillow for GIFs (`py -m pip install pillow`). Each shot in `tools/shots.mjs` starts from a fresh app and finds buttons by their visible text, so a renamed button makes the capture fail instead of leaving an outdated picture. Numbered orange markers are drawn on the page with `annotate`.

To replace one picture by hand, save it under the same name in `media/` (PNG at 2x pixel density: a 1280 × 800 window gives 2560 × 1600).

Screens that need a real Trados project (Termbases, Translation Memories, External files) are marked *Visual pending* in the articles.
