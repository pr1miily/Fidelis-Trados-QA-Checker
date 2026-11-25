# Fidelis: QA checker for Trados Studio 2024

Fidelis runs QA checks across **all files of a Trados Studio project at once**, read-only. It is built as a **Trados Studio 2024 plugin** (`Fidelis.sdlplugin`); the same interface can also run as a standalone Windows app.

**Supported version:** Trados Studio 2024 (Studio18; the plug-in manifest accepts 18.0 to 18.9), on Windows 10 or 11 with the WebView2 runtime that ships with Trados.

**Main functionality:** QA of every file of a project (numbers, spacing by target language, punctuation, tags and placeholders, special characters, capitalization, repeated words, length, untranslated and partly untranslated text, consistency, termbase terms, custom and Trados regular-expression rules), review and filtering of the findings, editing translations with tags protected, Trados batch tasks (Update TM, Generate Targets) on selected files, Excel, CSV, HTML and PDF reports, optional AI review with your own provider key, and a diagnostic log.

In the browser preview (`npm run dev`), Fidelis works on **local test data** in two folders next to `package.json`. They are **not part of the repository** (they hold client projects); create them and put your own Trados projects in them:

- **`Reference Files`**: Trados projects (`.sdlproj`), their source workbooks (`.xlsx`), bilingual files (`.sdlxliff`), task reports and packages. QA runs on the target bilingual files, and each segment is joined to its row in the source workbook (Task ID, Review Note, Length Limit).
- **`Settings & Templates`**: Trados project templates (`.sdltpl`) and Bilingual Excel file type settings (`.sdlftsettings`). The QA Checker settings stored in each project (regular-expression rules, wrong word pairs, severities) become a read-only QA profile.

Inside Trados Studio, Fidelis works on **the projects in Trados Studio** and the documents open in the Trados Editor (see [Inside Trados Studio](#inside-trados-studio)). Demo data (fictional) is shown only when it is switched on in *Settings*, or in a preview that has no access to project files, and a banner marks it. The optional AI layer (see [AI review and Fix with AI](#ai-review-and-fix-with-ai)) needs the Trados plug-in, which keeps the API key; the browser preview cannot send AI requests.

> **QA is read-only.** A QA run never modifies `.sdlproj`, `.sdlxliff` or `.xlsx` files: it fingerprints its input files (SHA-256) before and after checking and logs the result. Inside Trados, `.sdlxliff` files change only when the user edits a segment, changes a status, uses *Fix with AI* or runs a Trados batch task (each verified, with a backup of the previous file). The browser preview's file bridge (`scripts/localData.cjs`) can only list, read and hash files inside the two data folders. Reports go to a separate folder.

**Documentation:** the full documentation (architecture, every QA rule, user manual, developer guide, audit) is in [`docs/`](docs/index.md); PDF versions are in [`docs/pdf/`](docs/pdf).

## Build the Trados Studio plugin

Requirements on the build PC: **Trados Studio 2024**, **Visual Studio 2022 or later** (or the Build Tools, for MSBuild) and **Node.js 20+**. Run the commands from this folder (`martell`):

```powershell
npm install              # first time only
npm run plugin:build     # creates release\Fidelis.sdlplugin
npm test                 # unit and integration tests: QA rules, parsers, bridge client, AI, reports, logs
npm run plugin:test      # plugin edit logic against Trados' own bilingual object model
```

Install it with one of these:

- double-click `release\Fidelis.sdlplugin` (opens the Trados plugin installer), or
- close Trados Studio and run `npm run plugin:install`, which copies it into your Trados Studio 2024 plugins folder (it refuses while Trados runs and keeps the replaced package in `release\previous\`).

Then restart Trados Studio. Fidelis appears as a **"Fidelis"** view in the navigation pane (next to Projects, Files, Editor… and as a **Fidelis** button in the **Quality Assurance** group of the **Home** ribbon tab. Inside Trados, Fidelis's sidebar is in the navigation pane above the view list, not in the view: it follows the view (screen, issue count, QA run progress, theme) and its clicks go to the view. With the pane collapsed, click *Fidelis* in it, or use `Ctrl+1`–`8` and `Ctrl+K`.

Notes:

- The plugin hosts the Fidelis UI in WebView2, which ships with Trados Studio 2024 and Windows 11.
- It is not signed by the RWS AppStore, so Trados treats it as a third-party plugin.
- The plugin keeps its UI data in `%LOCALAPPDATA%\Martell.TradosPlugin` and its diagnostic log in `%LOCALAPPDATA%\Martell.TradosPlugin\logs` (see [Diagnostics and error logs](#diagnostics-and-error-logs)).

## Inside Trados Studio

- **Projects:** every project Trados Studio knows (`ProjectsController.GetAllProjects`; `GetProjects` would only return the projects that pass the Projects view's filter). The list follows Trados: projects added or removed there (`ProjectsChanged`) appear or disappear in Fidelis, and the project selected in the Trados Projects view is marked *Selected in Trados*. Fidelis opens that project at start and switches when another one is selected in Trados (after a running QA check). Selecting a project in Fidelis reads it in Fidelis only; it does not change the selection in Trados.
- **What is read:** project metadata, languages and files through the Trados Project Automation API (`FileBasedProject.GetProjectInfo`, `GetTargetLanguageFiles`, `GetSourceLanguageFiles`), then the saved `.sdlproj`, `.sdlxliff` and source workbooks in the folder of the project opened in Fidelis, read-only. The bridge refuses paths outside that project's folder and the Trados project templates.
- **Translation:** the findings table of QA Results with row selection for bulk actions, and the selected finding's details and fixing actions in a resizable side panel (drag its left edge). Segments of files open in the Trados Editor are read from the Editor document, unsaved edits included; other files from the saved bilingual file. *Open in Trados Editor* opens the file in the Editor and selects the segment (`EditorController.Open`, `IStudioDocument.SetActiveSegmentPair`).
- **Editing (no Editor needed):** targets can be edited in Fidelis (*Edit translation* in a finding's details). The edit replaces only the text between the segment's tags, which are shown as locked markers (⟨1⟩…⟨/1⟩, ⟨2/⟩) and must stay in place. Segment ids, segmentation, tags, placeholders, locked content, the source, the confirmation status and the translation origin are not changed. Fidelis refuses an edit when the segment changed after editing started, when tags were moved or removed, and for locked segments or segments with tracked changes or comments (edit those in the Trados Editor). Text typed but not applied is kept as a draft when you open another finding, file or view, and offered again (*Resume editing*) as long as the segment has not changed in Trados; *Cancel* discards it.
  - *File not open in the Trados Editor:* *Save to file* writes the edit straight into the `.sdlxliff` with Trados' File Type Support Framework (`DefaultFileTypeManager`, `GetConverterToDefaultBilingual`, `BilingualFiles.cs`). The new file is written next to the original and checked first (same segments, sources, statuses and tags; every other segment unchanged); only then is the original copied to `%LOCALAPPDATA%\Martell.TradosPlugin\backups\<project>` and replaced in one step (`File.Replace`, which keeps the file's creation time, attributes and permissions). If any check fails, the file is not changed.
  - *File open in the Trados Editor:* the edit goes into the open document (`IStudioDocument.ProcessSegmentPair`, undo with Ctrl+Z in the Editor) and is saved with *Save document* (`EditorController.Save`); the unsaved state clears only when Trados reports the document as saved. Fidelis does not write a file that is open in the Editor.
- **Unsaved changes:** Fidelis follows every open Editor document (`IStudioDocument.ContentChanged` and `SegmentsConfirmationLevelChanged`, attached when a document opens, detached when it closes) and shows unsaved edits at once, also edits made in the Trados Editor. Findings of the current run are marked as possibly outdated for changed files and segments. QA always checks the **saved** files.
- **Translation resources:** translation memories, translation providers (MT) and termbases are listed from the project configuration with their location. Local TM and termbase files are checked for existence only; server (GroupShare), cloud and plug-in resources are marked *Not checked*. QA does not look up translation memories.
- **Termbase check:** inside Trados, QA searches the project's enabled termbases, GroupShare included, through Trados' terminology providers (`TerminologyProviderManager`, provider URI built as Trados builds it, e.g. `sdltb.https://server/\%\Termbase`) with the login Trados has stored. Each source segment is searched like Trados' term recognition (whole segment, `SearchMode.Fuzzy`, the project's minimum match value and search depth). A finding is reported when a recognised term's approved translation is not in the target (case-insensitive; a word also matches when it shares the first three quarters of the term's word, so plurals count). If a termbase cannot be opened or searched, the run says so and the check is reported as not checked. Nothing is written to termbases. Termbase search needs one server request per segment, so runs on large projects take longer.
- **Trados batch tasks:** *Update TM & generate targets* (Projects) runs *Update Main Translation Memories*, then *Generate Target Translations*, on all translatable target files with the project's own task settings (`FileBasedProject.RunAutomaticTasks`, then the project is saved, as Trados' batch processing does). Fidelis asks for confirmation, refuses to start while a file has unsaved changes in the Trados Editor (the tasks use the saved files), and shows progress and, per task, its status, errors, warnings and messages (information messages included). Afterwards it checks the outputs itself: each expected target file (the bilingual file's path without `.sdlxliff`) must have been written during the run; missing ones are listed and the run is reported as finished with missing targets, not as a success. Trados' task reports are saved as HTML in `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>` and can be opened from the run card. Translation units go to the TMs set as *update* in the project (a GroupShare TM is updated on the server; read-only providers such as word lists are not).
- **Bridge security:** the plug-in answers only requests from the Fidelis page itself (`https://martell.local`); the view cannot navigate away from it.
- **Connection:** every bridge request has a time limit. When Trados does not answer, a red banner says so and the last loaded state stays on screen, marked with the time it was loaded. QA runs are refused (also by the QA engine itself), and edits and saves are disabled. Fidelis retries every 10 seconds and returns to normal after it has read the project list and the open project again. Errors that Trados reports for a request are shown as errors, not as a lost connection.
- **QA is read-only:** a QA run opens files with read access only and compares SHA-256 fingerprints of its input files before and after checking. AI changes a translation only when the user clicks *Fix with AI*.
- **Spaces and tags:** file types can turn a space into a placeholder tag (Bilingual Excel embedded content: `<ph> " "</ph>` with `OriginalEmbeddedContent " "`). Fidelis treats such space tags as spaces, not markup: the tag checks ignore them, and the spacing checks see them as the spaces they produce. Line-break and tab tags, tags with markup and placeholders stay strict. Spacing follows the target language: Chinese, Japanese, Thai, Khmer, Lao, Burmese and Tibetan need no spaces between words (Latin names such as “Apple Watch” keep theirs); Korean, Arabic, Hebrew and the European languages do; French needs no-break spaces before : ; ! ? % and inside « » (Canadian and Swiss French: before : and % only). Non-breaking spaces of the source (characters or tags) are checked in languages written with spaces.
- **Severities:** the QA profile built from a project's QA Checker settings uses the severity stored for each check. The Trados QA Checker (`Sdl.Verification.QAChecker.dll`, `QAHelper.GetSeverity`) maps the stored values as 0 = Error, 1 = Warning, 2 = Note, 3 = Unspecified (anything else = Error). Fidelis maps Error to *error*, Warning to *warning*, and Note and Unspecified to *info* (`tradosSeverity` in `src/qa/tradosQaSettings.ts`). Severities can be changed per check after saving a copy of the profile.

## AI review and Fix with AI

- **Providers:** OpenAI, Google Gemini, Anthropic Claude, xAI Grok, Alibaba Qwen (Model Studio), DeepSeek, Moonshot Kimi, Azure OpenAI and any OpenAI-compatible endpoint (`/models`, `/chat/completions`). xAI, Qwen, DeepSeek and Kimi use their official OpenAI-compatible APIs (chat completions, bearer key).
- **API key:** stored per provider, encrypted with Windows data protection (DPAPI), by the Trados plug-in (`%LOCALAPPDATA%\Martell.TradosPlugin\ai\<provider>.key`, `AiGateway.cs`). The UI never receives the key, only a hint such as `sk-…1234`. The host adds the key to each request and sends requests only to the provider's own HTTPS address (for Azure and custom endpoints: the address saved with the key).
- **Models:** no model is built into Fidelis. *AI Settings* asks the provider which models the stored key can use (`GET /v1/models` and the equivalents; Azure lists deployments where the resource allows it, otherwise the deployment name is typed), newest first, with *Refresh*. When a provider retires the chosen model, *AI Settings* says it is no longer offered and the QA run reports the AI step as not run with that reason; choose another model from the list. New models appear without a Fidelis update.
- **AI step of a QA run:** the segments in scope (or only those flagged by the rule-based checks, the default) are sent in batches (source, translation and, optionally, the neighbouring translations) with the AI checks of the QA profile. Findings carry the check, an explanation, a suggested correction and a confidence. Limits: segments per run, requests per minute and a monthly token budget (counted on this computer). Rate limits (429) and overloaded or failing servers (408, 5xx, 529) are asked again twice (after 2 s and 8 s); a rejected key, an empty balance (402, quota) and a cancelled run are not. Each request has a time limit (*Usage limits*, 300 s by default); cancelling the QA run stops the request in progress in the host too. Answers are validated before they are shown: a known segment and check, a problem in words, a correction that differs from the translation, a confidence between 0 and 1. Each AI finding records the provider, sign-in and model that produced it (details panel, report *Origin* column). If the provider cannot be reached or rejects the key, the AI checks are reported as not run, never as passed; a failure after some batches keeps the findings already received and says where it stopped.
- **Fix with AI:** sends the segment with its tag markers, legend and findings, and asks for a corrected translation. Fidelis applies it only when every tag marker is unchanged and in order (`parseEditable`); otherwise the segment is left as it is and the reason is shown. The correction is written like a manual edit (status: the one chosen last, otherwise *Translated* for untranslated or draft segments), one write per file or into the open Editor document; the segment is re-checked and its AI findings are marked *Reviewed*. *Undo* writes the previous text and status back (Trados refuses it if the segment changed since). A bulk fix can be stopped (*Stop*): the segment in progress finishes, corrections already received are written, the rest is not sent.
- **Costs:** billed by the provider for the key's account. Fidelis shows tokens and requests, not prices.

### AI connections: API key or account

*AI Settings → AI assistance* is the one place for AI: the on/off switch, then the provider settings. Its *Provider* list shows every provider with what is set up ("DeepSeek (default) · key stored"). Choosing one shows its settings:
- *Sign in with* (OpenAI only: API key or ChatGPT account, with *Continue with ChatGPT* / *Disconnect*);
- region or endpoint, model, reasoning (where supported);
- API key with *Remove key*;
- *Test connection* with its result or error;
- *Set as default*;
- *Withdraw text sharing*.

Providers without an account sign-in show only the API key.

Several providers can be set up at once. Each keeps its own sign-in, model, region and reasoning setting, and its key stays stored when another provider becomes the default.

The default connection (provider + sign-in) processes every AI request. The QA run names it (for example *DeepSeek · API key · deepseek-flash*), and so does the Fix with AI confirmation. An API key never needs an account, and an account never needs an API key; both can be set up for the same provider.

Before the first AI request to a provider, Fidelis asks whether segment text may be sent to it (organization and content owner policy). The answer is kept per provider and can be withdrawn in the *AI assistance* card.

| Provider | API key | Account sign-in | Models | Reasoning setting |
|---|---|---|---|---|
| OpenAI | yes | **Sign in with ChatGPT** with ChatGPT plan usage, OpenAI's documented flow for locally hosted apps ([developers.openai.com/siwc](https://developers.openai.com/siwc/token-sharing-open-source)). Plus and Pro; Business, Enterprise and Edu when the workspace admin allows it. | `GET /v1/models` (key) or the plan's catalog | model default |
| Google Gemini | yes | not offered: no Google sign-in lets other apps use a Google AI Pro / Gemini subscription; Gemini API OAuth bills a Google Cloud project like a key and needs the organisation's own OAuth client | `GET /v1beta/models` | model default |
| Anthropic Claude | yes | not offered: Anthropic does not allow third-party apps to use Claude.ai sign-in or Claude plans ([Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)) | `GET /v1/models` | model default |
| xAI Grok | yes (`api.x.ai`, US `us.api.x.ai`) | not offered: signing in with X or xAI only identifies the user; SuperGrok and X Premium do not pay for API requests | `GET /v1/language-models` (with each model's efforts) | `reasoning_effort`, the levels the model lists |
| Alibaba Qwen | yes, per region: Singapore, US (Virginia), Hong Kong, Beijing; optional workspace domain `{WorkspaceId}.<region>.maas.aliyuncs.com` | not offered: Qwen OAuth ended on 15 April 2026; Coding Plan keys (`sk-sp-`) may only be used in interactive coding tools and are refused | `GET /compatible-mode/v1/models` (chat models) | `enable_thinking` on / off |
| DeepSeek | yes | not offered (keys and prepaid balance only) | `GET /models` (with each model's effort levels) | `thinking` off, or on with `reasoning_effort` |
| Moonshot Kimi | yes, international (`api.moonshot.ai`, platform.kimi.ai keys) or China (`api.moonshot.cn`, platform.kimi.com keys) | not offered: Kimi sign-in is for Kimi's own apps; Kimi Code membership keys are for coding agents | `GET /v1/models` (reasoning and image support marked) | model default |
| Azure OpenAI, custom endpoint | yes | not built in (Entra ID needs an app registration in your tenant) | deployments / `/models` | model default |

Reasoning text (`reasoning_content`) is never read as the answer. Models that refuse JSON mode are asked again once without it. Keys go only to each provider's official origins (`AiGateway.cs`), with a bearer header for xAI, Qwen, DeepSeek and Kimi.

- **Sign in with ChatGPT (Trados plug-in, `ChatGptAccount.cs`):** *Continue with ChatGPT* opens OpenAI's sign-in page in the browser: authorization code with PKCE, a `127.0.0.1` loopback redirect, `dynamic_agent_client` registration (the issued `oaiapp_…` client is reused), scopes `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`, resource `https://api.openai.com/v1`. The ID token is checked against OpenAI's keys (signature, issuer, audience, expiry, nonce), and plan usage only counts when the plan-usage scope was granted. Tokens are encrypted with DPAPI (`%LOCALAPPDATA%\Martell.TradosPlugin\ai\openai.account`), refreshed near expiry (rotating refresh token, one refresh at a time), never sent to the page and sent only to `GET /v1/models` and `POST /v1/responses` (streamed, `store: false`). *Disconnect* revokes the refresh token at OpenAI and deletes it here; if OpenAI does not confirm, Fidelis says so. Plan usage errors are explained: usage limit (with *Manage usage*, chatgpt.com/settings/usage), not eligible, expired sign-in. None is retried, except "temporarily unavailable" (twice).
- **Fallback:** off by default. When it is on and the ChatGPT plan cannot be used (not signed in, expired, plan usage not allowed), Fidelis asks before the run or fix whether to use the OpenAI API key for it (billed to the API account). Cancel runs QA without AI. Fidelis never switches by itself, and a usage limit hit during a run stops the AI step without switching.
- **Browser preview:** no AI requests; keys and account sign-in are in the Trados plug-in.
- **Eligibility:** OpenAI documents the self-serve flow for open-source and locally hosted apps; paid or remotely hosted apps go through OpenAI's interest form. Whether a workspace allows plan usage is decided by OpenAI and the workspace admin: Fidelis reports OpenAI's answer.
- **MCP:** not used. It would let an AI client call Fidelis as a tool; it is not a way to authenticate to or pay for a model, and the AI review does not need it.

## Diagnostics and error logs

- **What is logged:** start-up and shutdown of the plug-in and the page, Trados API failures, project detection and switching, file reading, Editor edits and saves, QA runs (start, end, every failed check and unreadable file), termbase and GroupShare failures, AI requests that fail, are rate limited or time out, batch tasks, settings changes, report and log exports, and unhandled exceptions. Every error shown in Fidelis is logged with an **error reference** (8 characters, also shown in the message); the plug-in's entry and the page's entry of the same failure share it.
- **Entry:** local time with UTC offset, level (DEBUG, INFO, WARNING, ERROR, FATAL), component (`startup`, `shutdown`, `sdk`, `projects`, `files`, `bilingual`, `parser`, `editor`, `qa`, `termbase`, `batch`, `ai`, `reports`, `settings`, `diagnostics`, `bridge`, `unhandled`, `ui`, `app`), source (`plugin`, `ui`), description, exception type, message and stack trace, context values (ids, counts, file names) and the reference.
- **Where:** one JSON object per line, `fidelis-yyyyMMdd.jsonl` (`martell-…` of earlier versions are still read), a new part (`-2`, `-3`…) when a file reaches the size limit:
  - Trados plug-in: `%LOCALAPPDATA%\Martell.TradosPlugin\logs` (`MartellLog.cs`; the page's entries arrive through the bridge methods `logWrite`, `logRead`, `logStatus`, `logClear`, `logSettings`, `logOpenFolder`, `diagnosticInfo`). The plain-text `.log` files of earlier versions are read too.
  - Browser preview: the browser's local storage (newest 3,000 entries).
- **Limits:** kept 30 days and at most 5 MB per file by default; both and the lowest level written are set in *Settings → Diagnostics & Logs* (stored in `logs\logging.json`). Older files are deleted once a day.
- **Never blocks or breaks work:** entries are queued and written by a background thread (plug-in); the page sends them in batches and keeps them while Trados does not answer. A failing QA check is logged and reported as not run; the other checks go on. Logging errors are never passed on.
- **When the folder cannot be written:** the log goes to `%TEMP%\Martell.TradosPlugin\logs`, and if that fails too the latest 2,000 entries stay in memory, are shown in *Diagnostics & Logs* with the reason, and are written as soon as a folder can be written again. Failures before the view starts (WebView2 missing, UI files missing) are logged as FATAL and shown in the view with their reference and the log folder.
- **Privacy:** before an entry is stored, API keys (`sk-…`, `AIza…`), bearer tokens, `Authorization`, `x-api-key` and `api-key` headers, passwords, tokens and secrets are replaced with `[redacted]`, the user profile path with `%USERPROFILE%` and other user names in `C:\Users\…` paths with `…`. Entries hold ids, counts, check ids and file names, never source or target text, translation memory or termbase content, or document content. AI failures log the provider, host, HTTP status and timing, not the request or reply. Exports are written only where the user chooses and are never uploaded.
- **Settings → Diagnostics & Logs:** location, size, latest event, retention settings; a table of the entries (newest 20,000 of the chosen dates, virtualized) with search (messages, references, errors), severity, component and date filters, and the details of an entry (context, exception, stack trace). *Download logs* (`.log`, the entries shown), *Export JSON*, *Export diagnostic report* (`.zip`: `manifest.json` with Fidelis, plug-in and Trados versions and build identifiers, `system.json` with Windows, .NET and WebView2 versions and the state of each component, `summary.json` with errors grouped by component and message, and the log of the chosen dates as `martell.log` and `martell.json`), *Open logs folder*, *Clear logs* (after a confirmation) and *Record a test error* (the host fails on purpose, nothing is changed; the reference appears in the message and in the table). Inside Trados the exports are saved in a folder you pick; elsewhere they are downloaded.

## Browser preview

`npm run dev` opens the interface at http://127.0.0.1:5173 on the local data folders, for development and testing (no Windows file dialog, no AI requests, no editing).

## Try the workflow

In the browser preview, Fidelis lists the Trados projects it finds in `Reference Files` (inside Trados: the projects of Trados Studio).

1. **Select a project:** top bar or `Ctrl+O`. Opening a project also selects the default QA profile of *Settings → General*: by default the project's own Trados QA settings (a profile built from the QA settings stored in the project), or one profile for every project.
2. **Projects:** languages, translation memory, MT provider, termbase, the template the project was created from, and its Trados reports and packages. Each file shows its source workbook (sheet, rows × columns).
3. **Configure checks:** *QA Configuration*. The Trados profiles are read-only; save a copy to change them. *Target markets* shows the language rules applied to each target market (number format and script from the locale data; French spacing, Spanish ¿ ¡, Greek ;, Arabic/Urdu/Bengali/Armenian punctuation, Thai full stops, Georgian without capitals, Turkish İ).
4. **Run QA:** `F5`. To check only some files, select them in *Projects → Files* and use *Run QA on files*; *Update TM & generate targets* there runs the Trados batch tasks on the selected files only. The progress screen shows each step, including the read-only check at the end.
5. **Review results:** filter, search, open an issue (`Enter` or a double-click): it opens on the *Translation* screen, in the details panel beside the same table. The details show the Excel cell, Task ID, Review Note and Trados match information of the segment. Mark it reviewed (`R`), ignore it (`I`) or add an ignore rule. The table shows every text in full.
6. **AI review (optional):** in *AI Settings*, choose the provider, save your API key and *Test connection*; then pick a model from the list the provider returns for that key. With AI assistance on, each QA run adds the AI step and its findings carry an AI badge with a confidence. See [AI review and Fix with AI](#ai-review-and-fix-with-ai).
7. **Fix a finding:** in the finding's details (Translation screen), *Edit translation* opens the segment with its tags locked; *Save to file* writes it with the status chosen next to it (or, when the file is open in the Trados Editor, it goes into the open document). The status chosen last is the default of the next edit. To change only the status of many segments, select their findings and use *Set segment status*: one write per file, or the open Editor document. QA Results and *Translation* show the same edit: a segment saved to the file is re-checked at once with the run's segment checks (fixed findings go, new ones are added, review status and notes are kept); an edit in an open Editor document is shown as not saved and re-checked when the document is saved. Consistency and termbase findings are updated by the next QA run. The details panel on the *Translation* screen can be made wider by dragging its left edge. With AI connected, *Fix with AI* (issue details, or the selection bar for many findings) writes a corrected translation; the change is shown above the findings with *Undo*.
   Every segment corrected in Fidelis (edit or *Fix with AI*) is counted on the run: QA Results shows a *Corrected* tile and a *Corrected in QA* section per file with the findings resolved and whether each file has a target generated after its last correction (with *Update TM & generate targets* when one does not); the batch-task card and its message say how many corrected files got a new target.
8. **Reports:** Excel (Summary, Files and Issues sheets), CSV, HTML and PDF (A4 landscape, printed by WebView2 inside Trados). Inside Trados the report is saved in the output folder (*Show in folder* opens it); *Download* saves another copy.
9. **Settings → Local data:** folder paths, what was found, *Rescan folders*, the templates in `Settings & Templates` and the file type settings.
10. **Settings → Appearance:** 18 color themes, light and dark. The command palette (`Ctrl+K`, type *theme*) switches them too. *About* shows the developer.

Projects in other folders: put the project folder (`.sdlproj` with its language folders) under `Reference Files` and rescan. Excel workbooks that are not part of a project are listed per folder and checked from their source and translation columns. The folders can be moved with the environment variables `MARTELL_REFERENCE_DIR` and `MARTELL_SETTINGS_DIR`. Press `?` for all keyboard shortcuts.

### What the QA checks look at

Numbers, spacing (double, leading/trailing, French spacing, spaces before punctuation), punctuation (end marks with locale equivalents such as `។`, `៖`, `。`, repeated marks, unpaired brackets), tags and placeholders (`{0}`, `#{0}`, `<p1>`… from the bilingual file), special characters and symbols, capitalization, repeated words, length (measured in visible characters), empty, identical and partly untranslated segments, consistency across all files, and the custom rules of the profile (including the Trados regular-expression rules and wrong word pairs). Outside Trados the termbase check is skipped: termbases are searched through Trados' terminology providers.

## Architecture

The UI depends only on typed service interfaces. The mock implementations can be replaced without UI changes.

```
src/                        Fidelis UI (React + TypeScript): the plug-in view and the browser preview
  models/                   Data contracts: project, QA configuration, results, progress, AI, reports
  data/                     Read-only parsers: ZIP, XML, XLSX, SDLXLIFF, SDLPROJ/SDLTPL, SDLFTSETTINGS, task reports
  qa/                       Domain logic: check catalog, profiles, filters, statistics, ignore rules, report formatters
    engine/                 Rule-based checks (per segment, per project, custom rules)
    tradosQaSettings.ts     Trados QA Checker / Tag Verifier settings -> Fidelis configuration
  services/
    types.ts                Service interfaces (projects, QA engine, results, profiles, AI, reports, settings, platform)
    index.ts                Composition root: Trados services in the plugin, local services in the desktop
                            app and browser preview, demo data only when switched on or without a data source
    platform.ts             Host integration: Trados plugin (WebView2) or browser
    local/                  Live services on the local data folders:
                              ReferenceFileService, ProjectTemplateService, TradosSettingsService,
                              QaDataService, LocalProjectService, LocalQaEngine, stores
    trados/                 The same live services fed by the plugin bridge, restricted to the active Trados project
    ai/                     AI providers (models listed from the provider, no fixed list), AI review and Fix with AI
    mock/                   Mock implementations and demo data (fictional content)
  state/, screens/, components/, layout/
plugin/
  Martell.TradosPlugin/     Trados Studio 2024 plugin (C#, .NET Framework 4.8)
    MartellViewController   "Fidelis" view, plus the sidebar copy in the navigation pane (index.html?pane=sidebar)
    MartellRibbon           Home ribbon button that opens the view
    MartellHostControl      WebView2 host that loads the UI from the plugin's ui folder
    HostBridge              Read-only request/response channel between the UI and Trados, plus project/Editor events
    AiGateway               Encrypted API keys and AI provider requests (only to the provider's own address)
    TradosProjectReader     Describes the active project through the Project Automation API (no changes)
    ReadOnlyFileAccess      Lists, reads and hashes files in the active project folder only
    MartellLog              Daily log in %LOCALAPPDATA%\Martell.TradosPlugin\logs
    pluginpackage.manifest.xml, PluginResources.resx (names and icon)
  tools/Pack-MartellPlugin.ps1   Builds the .sdlplugin with RWS' plugin build libraries
scripts/                    Build, test and docs scripts; localData.cjs (read-only local data for
                            the browser preview, mounted in the Vite dev server)
```

How the plugin package is built: `npm run plugin:build` builds the UI into `plugin/Studio2024/Martell.TradosPlugin/ui/` and then runs MSBuild. The project uses RWS' NuGet package `Sdl.Core.PluginFramework.Build` to generate the plugin manifest and the package. Plugin resources are compiled by MSBuild itself, because RWS' MSBuild task requires `ResGen.exe` from the Windows SDK.

### Plugging in the real backend

- **Local data (done):** `src/services/local` implements the service interfaces on the files in `Reference Files` and `Settings & Templates`. The UI never reads files directly.
- **In the plugin (done):** `HostBridge.cs` exposes the project list (`listProjects`, `getProject`), Editor documents (`getDocumentSegments`, `updateSegment`, `saveDocument`, `openInEditor`; `TradosDocuments.cs`), a project folder (`getRoots`, `listFolder`, `readFile`, `fingerprint`) and Trados events; `src/services/trados` runs the same local services on it.
- The check catalog (`src/qa/checkCatalog.ts`) lists every check id. The engine reports progress as `QaProgress` and returns a `QaRun` plus `QaIssue[]`.

## Notes

- Fidelis's own data (run history, review state, ignore rules, saved profiles) is stored in the app's local storage and IndexedDB, never in the project folders. *Settings → Local data → Reset app data* clears it.
- Demo data: *Settings → Local data (Data source in Trados) → Show demo data* switches it on; the banner's *Exit demo* switches it off. Its state is stored the same way, and *Settings → Demo data → Reset demo data* restores it.

## Known limitations

- Translation memories are looked up only inside Trados Studio, and only when the *Translation memory consistency* check is on (off by default: every segment is searched in every TM).
- In Korean and other languages written with spaces, a missing space between two words cannot be detected (word boundaries are unknown).
- A plain decimal that could also be a date (e.g. 4.5 without a unit) is not reported by the number-format check.
- Termbase checks need Trados Studio (its terminology providers and GroupShare login); they do not run in the browser preview.
- *Stop* ends a bulk Fix with AI after the segment in progress (cancelling a QA run stops its AI request at once).
- Qwen in Tokyo is not offered (it has a workspace domain only); Qwen models that only answer in streaming mode are not supported.
- xAI, Qwen, DeepSeek and Kimi are tested against mocked answers built from their documentation, not yet with real keys.
- AI review and Fix with AI need an API key or, for OpenAI, a ChatGPT plan that allows plan usage; requests and costs are the provider's.
- Sign in with ChatGPT is tested against a local server that follows OpenAI's documentation (`ChatGptAccountTests.cs`). Two attempts with a real ChatGPT account in Trados timed out; 0.18.0 adds *Cancel* and logs each stage of the sign-in to find the cause. Use an API key until it is confirmed.
- The plug-in is not signed by the RWS AppStore; Trados treats it as a third-party plug-in.
- The browser preview reads local test data only; editing translations and batch tasks need the Trados plug-in.
