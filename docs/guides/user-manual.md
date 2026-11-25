# User manual

Fidelis checks the translations of a whole Trados Studio project at once and helps you fix what it finds. This manual is for translators, reviewers and project managers who use Fidelis inside Trados Studio 2024.

Screenshots show demo data (fictional projects). Your screens show your own projects.

## 1. Before you start

- Fidelis is installed as a Trados Studio plug-in (see [Installation](installation.md)).
- **QA never changes your files.** Fidelis reads the project's files and checks afterwards that they are unchanged. Files change only when **you** edit a segment, change a status, use *Fix with AI* or run a Trados batch task.
- Test new workflows on a **copy** of a project first.

## 2. Open Fidelis

1. Start Trados Studio 2024.
2. Click **Fidelis** in the navigation pane (with Projects, Files, Editor…), or **Home → Quality Assurance → Fidelis** in the ribbon.
3. Fidelis opens the project selected in the Trados *Projects* view. It follows when you select another project in Trados.

Fidelis's menu is in the Trados navigation pane, above the view list. If the pane is collapsed, use `Ctrl+1` … `Ctrl+9` or `Ctrl+K`.

| Key | Screen |
|---|---|
| `Ctrl+1` | Dashboard |
| `Ctrl+2` | Projects |
| `Ctrl+3` | Translation |
| `Ctrl+4` | Termbases |
| `Ctrl+5` | QA Configuration |
| `Ctrl+6` | QA Results |
| `Ctrl+7` | Reports |
| `Ctrl+8` | AI Settings |
| `Ctrl+9` | Settings |

Press `?` at any time for all shortcuts.

## 3. Choose a project

![Projects](../images/projects.png)

- Click the project name in the top bar, or press `Ctrl+O`, and pick a project. *Selected in Trados* marks the project selected in Trados.
- *Projects* shows the files, word and segment counts, the translation memories and termbases, and earlier QA runs.
- If you changed something in Trados, click **Reload from Trados**.

## 4. Choose what to check

![QA Configuration](../images/qa-configuration.png)

Open **QA Configuration** (`Ctrl+5`).

- By default each project uses **its own Trados QA settings** (the QA Checker settings saved in the project). This profile is read-only.
- To change checks: **Save profile** as a copy, then switch checks on or off, change severities (*Error*, *Warning*, *Info*) and options.
- **Load profile** offers built-in profiles: *Default*, *Full QA (strict)*, *Quick check: tags, numbers & placeholders*, *Software / UI strings*.
- **Scope** decides which segments are checked (statuses, locked segments, 100% matches, repetitions, languages).
- **Custom checks**: add your own rules, for example a forbidden word or a brand name that must stay in English.
- **Project languages** shows the language rules Fidelis applies to the source and target languages (number format, script, direction, French spacing, Spanish ¿ ¡ …); *All Trados languages* lists every language Trados offers.

Every check is explained in the [QA rule reference](../features/qa-engine.md).

## 5. Run QA

Press **F5**, or click **Run QA Check** on the *QA Run* screen.

![QA Run](../images/qa-run.png)

- The *QA Run* screen shows each step. *Skipped* steps say why (for example *The project has no termbase*).
- To check some files only: select them in *Projects → Files*, then **Run QA on files**. *QA status* shows each file's state; **Recently updated** lists the files changed since their last scan.
- After corrections or a new delivery: **QA History** compares the latest run with the previous scan of each file, finding by finding (new, recurring, changed, persisting, resolved), shows which files changed and need QA again (**Re-QA**), and keeps every run for comparison. See [QA History](../features/qa-history.md).
- Over time: **Analytics** shows the quality of the project over its runs: findings per 1,000 segments, trends between comparable periods, breakdowns by delivery, language, file, category or rule, how fast findings are resolved and how often they come back, and hotspots; every figure lists its findings, and it exports to Excel, CSV, HTML or PDF. See [Translation quality analytics](../features/quality-analytics.md).
- Before a delivery: **Analytics → Risk** shows the files, language pairs and categories where problems are likely next (unresolved or repeated findings, changed files, missing termbases…), each with its evidence and a preventive action; the *QA Run* screen warns before a run. These are predictions, not findings. See [Predictive QA](../features/predictive-qa.md).
- To approve a delivery: **Analytics → Readiness** checks the delivery and each file against its quality gates (coverage, up-to-date results, open errors, predicted risk, missing TMs or termbases…) and shows *Ready*, *Ready with warnings*, *Needs review*, *Blocked* or *Not evaluated*, with the reasons. Approve or reject with your name and, for an exception or a rejection, a reason; a changed file, a new run or new gates make the decision outdated. Export the *Delivery Readiness Report*. See [Delivery readiness](../features/delivery-readiness.md).
- To check files that are not in the project with its configuration: **QA Run → External files**, drop SDLXLIFF files or bilingual workbooks (.xlsx), check the compatibility shown for each, then **Run QA on files**. The project's TMs and termbases are searched (read only); the findings show their TM match or termbase entry and suggested correction, never applied, and **Export** gives them in Excel, CSV, HTML or PDF for correction in the files' own translation environment. They are only read, never added to the project, and their findings stay apart from the project's. See [File selection and external files](../features/external-files.md).
- **Cancel run** stops the run. **Run in background** lets you use other screens meanwhile.
- The last step, *Verifying files are unchanged*, confirms that QA did not change any file.

QA checks the **saved** files. Save your work in the Trados Editor before running QA.

## 6. Review the results

![QA Results](../images/qa-results.png)

**QA Results** (`Ctrl+6`) lists every finding.

- Tiles at the top: files and segments checked, issues, errors, warnings, passed checks, duration. Click *Critical issues* or *Warnings* to filter.
- Filter by status (*Open*, *Reviewed*, *Ignored*), severity, category, file, origin (rule or AI), or segment numbers (`10-80`, or several separated by commas: `1, 4, 7, 10-80`). Search with `Ctrl+F`.
- Press `Enter` or double-click a finding to open it on the *Translation* screen: the same table, with the finding's details and fixing actions in the panel on the right. Drag the panel's left edge to make it wider or narrower; the width is remembered.

![Finding details on the Translation screen](../images/qa-results-details.png)

The details show the problem, the expected result, the source and translation with the problem highlighted, a suggested correction if there is one, and where the segment is (file, segment number, Excel cell, Task ID, review note).

For each finding, on the *Translation* screen:

| Action | Key | Effect |
|---|---|---|
| Mark reviewed | `R` | You checked it; it stays in the list as *Reviewed* |
| Ignore | `I` | Not a problem; hidden from *Open* and from reports by default |
| Reopen | `U` | Back to *Open* |
| Ignore Rules → Add to Ignore Rules | | Ignore this check from now on for this segment, text, file or project |
| Ignore Rules → Manage Ignore Rules | | Opens *QA Configuration* at the list of ignore rules |
| Edit translation | | Correct the segment (see 7) |
| Open in Trados Editor | | Opens the file at the segment |

On the *Translation* screen, select several findings (their checkbox, or `Space`) to act on all of them, including **Set segment status**.

**Translation context** (at the end of the filter bar) shows everything about the selected segment in one dialog, in tabs: the whole Excel cell with the segment highlighted (*Cell*), the segments around it (*Segments*), its TM matches and terms (*TM & terms*), the row's sheet, cells, columns, comments and length limit (*Details*), the QA findings of its cell with why they matter (*QA findings*), and on request an AI explanation with a suggestion (*AI*). `Alt+↑` / `Alt+↓` go to the previous or next segment; drag the corner to resize; `Esc` closes it. It only reads: nothing changes the translation, the workbook, the TMs or the termbases. For files not translated from Excel, the *Cell* tab says so and the other tabs still apply.

Suggested corrections are **never applied automatically**. You decide.

## 7. Correct a translation

Click **Edit translation** in the finding's details on the **Translation** screen (`Ctrl+3`).

- Tags appear as themselves, such as `<b>…</b>`, `{0}` or `&#x1f384;`; only tags without visible text (for example a space tag) appear as numbered markers such as `⟨1/⟩`. Change only the text around the tags. Do not delete, move or duplicate a tag; Fidelis refuses the edit if you do.
- Choose the segment status next to the save button.
- **File not open in the Trados Editor:** *Save to file* writes the change into the file. Fidelis checks the new file first and keeps a backup of the old one.
- **File open in the Trados Editor:** the change goes into the open document. Save it with **Save document** in the finding's details (or in Trados). Undo with `Ctrl+Z` in the Editor.
- Locked segments and segments with tracked changes or comments must be edited in the Trados Editor.
- The segment is checked again as soon as the change is saved. Fixed findings are marked *Reviewed* with the note *Fixed by edit*; the *Corrected* tile of QA Results counts the edited segments.

*Corrected in QA* on *QA Results* lists the files you corrected. To update the translation memory and create the target files, use **Update TM & generate targets** (it asks for confirmation first).

## 8. Maintain the termbases

Open **Termbases** (`Ctrl+4`). It shows the termbases of the project, local and GroupShare, as the Trados Editor opens them.

- Choose the termbase and the language, type a term and press **Search**. An empty search lists the entries (the first 200). If the termbase has a *Status* field, filter by it.
- Select an entry to see it in full: its fields, each language with its terms and their fields, and who created and changed it.
- **Add entry** (local and GroupShare): type the term (and its translation, if you like) and click **Check for duplicates**. If the term is already there, add the translation to that entry instead, or add a new entry anyway. **Add in Trados editor** opens Trados' own termbase editor with the term filled in: complete the entry, click **Save to termbase**, then **Close**. Fidelis reads the termbase again and shows the entry only once it is really there.
- **Edit**: in a local termbase, Fidelis's editor (change a term, add or remove a term in a language the entry has, set text or picklist fields; **Save to termbase**). In a GroupShare termbase, Trados' termbase editor, with Trados' GroupShare login and your rights on the termbase. If the entry was changed in the meantime, the save is refused (Fidelis's editor) or reported (Trados' editor), and the entry is read again.
- **Delete entry** removes the whole entry, in all its languages, after a confirmation (to remove one term only, use **Edit**). In a GroupShare termbase it goes through Trados' GroupShare connection with your rights on the termbase, and is refused when your rights do not allow removing terms; Fidelis cannot back up a GroupShare termbase.
- Fidelis copies a local termbase to its backups folder before its first change in a Trados session.
- If your GroupShare rights allow reading only, Fidelis says so and offers search and view only.
- **Import & synchronize**: drop terminology files (.sdltb, .xlsx, .xls, .csv, .tbx, MultiTerm XML), check what each column holds, choose the mode (*Add only*, *Add & update*, *Full synchronization*) and whether the file is a partial update or complete, then **Compare (dry run)**. Review every change and its action (nothing is removed unless you choose it), then **Apply**: Fidelis asks first, backs up a local termbase, and shows what was really saved. Save a change report before and after.
- **Download / export**: choose the termbase and the format (a copy of the .sdltb file for local termbases; MultiTerm XML, TBX, Excel or CSV terminology data for any termbase), the languages, fields and filters, check the preview and download. The termbase is not changed.
- **Saved profiles**: keep your column mapping, mode, rules and export settings for a client or termbase, and make one the default. Profiles hold no terminology and no login.

A change is used at once by the Termbase panel of the Translation screen and by the next QA run. Translations are never changed.

## 9. Create a report

![Reports](../images/reports.png)

1. Open **Reports** (`Ctrl+7`).
2. Choose the QA run, the format (Excel, CSV, HTML, PDF), the file name and the folder.
3. Choose the contents and which issues to include (by default all except ignored).
4. Click **Create report**. *Show in folder* opens it in Explorer.

An existing report with the same name is never overwritten; Fidelis adds `(2)`, `(3)`.

## 10. AI review (optional)

If your organisation allows it, AI can review meaning and propose corrections. See [AI setup](ai-setup.md). With AI on:

- each QA run has an extra step, *Running AI-assisted checks*;
- AI findings carry an **AI** badge, the model name and a confidence;
- **Fix with AI** writes a corrected translation (tags unchanged) and offers **Undo**.
- **Suggest corrections** (finding details, *AI suggestions*) says whether the finding is likely a real error here and offers up to three alternatives, each with why and a confidence; **Use in editor** puts one into *Edit translation* after asking, and nothing is saved until you save the edit.

Without AI, the finding details also say **why it was flagged** (the rule, *Definite error* or *Potential issue*, and the evidence), and **Mark as false positive** ignores a finding that is not an error, with an optional note: later runs ignore it again until its segment or message changes.

Before the first request to a provider, Fidelis asks whether segment text may be sent to it. Answer according to your organization's and the content owner's policy.

## 11. Settings

![Settings](../images/settings.png)

*Settings* (`Ctrl+9`): default QA profile, language display, theme (18 themes), table density, review behaviour, report defaults, keyboard shortcuts, demo data, diagnostics and logs, and the version (*About*).

## 12. When something goes wrong

- A red banner *Trados Studio is not answering*: Fidelis retries every 10 seconds. QA and edits are paused until Trados answers.
- Every error message has a **reference** (8 characters). Give it to support together with a diagnostic report: *Settings → Diagnostics & Logs → Export diagnostic report*.
- See [Troubleshooting](troubleshooting.md).

## Glossary

| Term | Meaning |
|---|---|
| Finding / issue | One problem found by a check in one segment |
| Check | One rule, for example *Missing numbers* |
| Profile | A set of checks with their settings |
| Severity | Error, Warning or Info |
| Scope | Which segments a run checks |
| Ignore rule | A rule that hides a check's findings in future runs |
| Segment status | Trados confirmation status (Draft, Translated, Approved …) |
| Bilingual file | The `.sdlxliff` file Trados translates in |
