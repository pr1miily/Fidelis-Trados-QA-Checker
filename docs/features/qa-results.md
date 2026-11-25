# QA run and QA results

Screens: *QA Run* (progress, shown while a run is active), *QA Results* (`Ctrl+6`).
Source: [`src/screens/run/QaRunScreen.tsx`](../../src/screens/run/QaRunScreen.tsx), [`src/screens/results/`](../../src/screens/results), [`src/qa/issueFilters.ts`](../../src/qa/issueFilters.ts), [`src/qa/runSummary.ts`](../../src/qa/runSummary.ts), [`src/qa/runStats.ts`](../../src/qa/runStats.ts).

## Starting a run

- `F5` or `Ctrl+Enter`, *Run QA Check* on the QA Run, Dashboard, Projects or Reports screen, or the command palette (`Ctrl+K`). The top bar shows a run in progress.
- *Projects → Files*: select files and *Run QA on files* to check only those. The run records `fileScope` (checked n of N files).
- A run is refused while Trados does not answer (red *Trados Studio is not answering* banner).
- When AI assistance is on with a ChatGPT sign-in that cannot be used and *fallback* is on, Fidelis asks before the run whether to use the OpenAI API key instead. *Cancel* runs QA without AI.

## QA Run screen

![QA Run (demo data)](../images/qa-run.png)

- **Steps:** each stage of the run with its status (*Pending*, *Running*, *Done*, *Skipped* with the reason) and issue count. See [How a run works](qa-engine.md#how-a-run-works).
- **Overall progress**, files and segments processed in the current step, current file and check.
- **Activity log:** the run log (newest 300 lines): files opened read-only and fingerprinted, segments outside the scope, each category's result, skipped stages, errors with their reference, the read-only check, the total.
- **Latest findings / Live feed:** findings as they are found.
- **Cancel run** stops between slices and aborts an AI request in progress. **Run in background** returns to the other screens; the sidebar shows the progress.

## QA Results screen

![QA Results (demo data)](../images/qa-results.png)

### Header and tiles

- Run selector (*Run #N · date · issues*); earlier runs of the project can be opened. *Export* goes to *Reports*.
- Tiles: *Files checked* (with errors), *Segments checked* (words), *Total issues* (open, reviewed), *Critical issues* (error severity), *Warnings* (info count), *Passed checks* (*View all checks*), *QA duration*, and *Corrected* when segments were corrected after the run. Clicking *Critical issues* or *Warnings* filters by that severity.

### Corrected in QA

Every segment corrected in Fidelis after the run (edit or *Fix with AI*) is recorded on the run (`QaRun.corrections`). The *Corrected in QA* section lists per file: segments corrected, the last correction, findings resolved, and whether a target file was generated after the last correction. When it was not, *Update TM & generate targets* is offered (inside Trados). The batch-task card says how many corrected files received a new target.

### Issues and Checks summary

- **Issues** tab: the findings table.
- **Checks summary** tab: every check that ran, its severity, issue count and *Passed* / failed. Checks that could not run are not listed as passed.

### Filters

| Filter | Values |
|---|---|
| Status tabs | All, Open, Reviewed, Ignored (with counts) |
| Search (`Ctrl+F`) | Source, translation, issue text, file name |
| Severity | Error, Warning, Info |
| Category | the 13 categories |
| Check | set by clicking a check in *Checks summary*; shown as a removable chip |
| File | target files |
| Origin | Rule, AI |
| Segment | numbers and ranges separated by commas, e.g. `7`, `10-80` or `1, 4, 7, 10-80` (also applied to the segments without findings of *All segments*) |

*Clear filters* resets them. Filters are kept while the user moves between screens.

### Findings table

Columns: severity, file, segment, category and check, issue, source and translation with the problem highlighted, status. Rows are virtualized, so large runs (tens of thousands of findings) scroll smoothly. Every text is shown in full. `Enter` or a double-click opens the finding on the *Translation* screen: the same table, with row selection for bulk actions and the details and fixing actions in a side panel. QA Results itself has no selection column and no review keys.

### Issue details

![Finding details on the Translation screen (demo data)](../images/qa-results-details.png)

Shown on the *Translation* screen in a panel on the right of the table, for the finding opened with `Enter` or a double-click (in QA Results or in Translation). Drag the handle between the table and the panel (or focus it and use `←`/`→`) to resize the panel; the width is remembered. *Previous* / *Next* (or `↑`/`↓` in the table) move through the findings in the order of the table; `R`, `I` and `U` set the review status; `Esc` closes the panel.

| Section | Content |
|---|---|
| Detected issue | Title, detail, severity, check, origin (*AI finding* with model and confidence) |
| Expected behavior | What the translation should do |
| Why it was flagged | **Definite error** (a rule-based technical check the segment does not meet, a 100% TM match with another translation, a termbase entry, a custom rule) or **Potential issue** (to judge in context: AI findings, fuzzy TM matches, inconsistencies, untranslated or partly untranslated text, capitalization, repeated words), with the reason; the rule and its description; the evidence the finding holds: the highlighted text, the TM match (TM, score, source and target), the termbase entry (approved and forbidden terms, definition), the other translations of the same source, the row's length against its limit (tags left out), the comments, the AI model and confidence. Nothing is guessed: evidence a finding does not hold is not shown. **Not an error? Mark as false positive** (see [False positives](#false-positives)) |
| Source / Translation | With the problem highlighted (all findings of the segment combined); whitespace markers when *Show whitespace* is on; *Copy* on each (or `C`, `Shift+C`) |
| Suggested correction | The corrected translation, if the rule produced one (*Suggestion only · not applied*), or *Fix with AI* when AI is connected. **Use in editor** (inside Trados) puts the suggestion into *Edit translation* after asking, when it fits the segment's tags |
| AI suggestions | With AI on in AI Settings: **Suggest corrections** sends the segment, the finding, the other findings of the segment, the segments before and after, the evidence, and the TM matches and terms found to the AI connection, once you allow it. The answer: whether the finding is *Likely a real error*, *Likely not an error here* or *Not sure*, with why; up to three alternative translations, best first, each with why it may be better and the model's confidence; labelled *AI-generated · not verified* with the provider, sign-in and model. The model is told to use only the terms, TM matches and rules given. Alternatives that change the segment's tags or placeholders, or the same as the translation, cannot be put in the editor (*Copy* only). **Use in editor** asks first, puts the alternative into *Edit translation*, and nothing is saved until you save the edit there |
| Related segments | For consistency findings: every occurrence, this segment first, with file, segment, source, translation and *Same* / *Different*; a click opens it (see [Related segments](translation-editor.md#related-segments)) |
| Location | File and path, segment number and id, paragraph unit, segment status (locked, match information), Excel source cell, Task ID, Length limit, Review note, Trados comments |
| Reviewer note | Saved with the finding. The status is not shown in the panel: it is in the table's *Status* column and set with the actions below. |

Actions: *Mark reviewed* (`R`), *Ignore* (`I`), *Reopen* / *Un-ignore* (`U`), *Ignore Rules* (menu: *Add to Ignore Rules…*; *Manage Ignore Rules*, which opens *QA Configuration* at the *Ignore rules* panel), *Edit translation*, *Fix with AI*, *Apply to matching segments* (consistency findings, after an edit), *Save document* (after an edit into a document open in the Trados Editor), *Open in Trados Editor*. *Settings → Results & review → Move to the next issue after reviewing* (on by default) advances automatically.

#### Assisted resolution

Suggestions are never applied automatically. *Use in editor* (a rule's suggested correction or an AI alternative) asks first, reads the segment again from Trados, checks that the text keeps the segment's tags and placeholders, and opens *Edit translation* with it, with the segment status the editor would set. You check it and save it there: saving goes through Trados as any edit (or into the document open in the Trados Editor), the segment is re-checked, its findings are updated and marked *Reviewed* as after any edit, and the correction is recorded on the run (*Corrected in QA*) for QA History. A segment changed since, locked, or with tracked changes is not filled in.

#### False positives

*Not an error? Mark as false positive* (in *Why it was flagged*) ignores the finding, with an optional note on why (kept as its reviewer note), and keeps the feedback on this computer. A later run of the project that reports the same finding again (same file, check, source, translation tags aside, and message) has it ignored at once, marked *False positive*; a changed translation, source or rule message shows it again. *Un-ignore* withdraws the mark. Ignore Rules work as before and are separate. QA rules never change because of the feedback. *Settings → QA history → False-positive feedback* shows how many there are, exports them (JSON, with the segment texts and notes) and clears them.

### Bulk actions

On the *Translation* screen, with findings selected: *Mark reviewed*, *Ignore*, *Reopen*, *Set segment status* (one write per closed file, or the open Editor document), *Fix with AI* (one request per segment, stoppable with *Stop*; the segment in progress finishes and corrections received are written).

### Keyboard

QA Results: `Ctrl+F` search · `↑`/`↓` previous / next finding · `PgUp`/`PgDn`/`Home`/`End` · `Enter` open in Translation · `C` / `Shift+C` copy source / translation.

Translation: the same, and `Enter` open details · `R` reviewed · `I` ignore · `U` reopen · `Space` select · `Esc` close details.

## Review state

Review status and notes are stored with the run in the app's local storage (`runs`). They survive restarts and re-checks (a finding found again keeps its id, status and note).

## Edits after a run

See [Translation screen and segment editing](translation-editor.md). Findings of changed segments are marked *May be outdated* until the segment is saved and re-checked.

## Verification

| What | How verified |
|---|---|
| Filters, search, segment range | Automated (`tests/reports.test.ts` covers report filtering; UI filters through the harness) |
| Re-check, review state kept | Automated: `tests/recheck.test.ts` |
| Results screen, issue details, bulk actions | Harness (simulated Trados host, 158 checks) and demo mode |
| QA run #3 on a real project in Trados | Verified in Trados (diagnostic log) |
