# Translation screen and segment editing

Fidelis can correct a translation without the Trados Editor, with the tags protected. Editing is available **inside Trados only**: the browser preview reads local test data and cannot write.

Screen: *Translation* (`Ctrl+3`): the findings table of QA Results with row selection, and the details and fixing actions of the selected finding in a resizable panel on the right. *Edit translation* in the panel opens the segment editor.
Source: [`src/screens/results/QaResultsScreen.tsx`](../../src/screens/results/QaResultsScreen.tsx) (`review`), [`src/screens/results/IssueInspector.tsx`](../../src/screens/results/IssueInspector.tsx), [`src/components/SegmentEditor.tsx`](../../src/components/SegmentEditor.tsx), [`src/qa/segmentEditing.ts`](../../src/qa/segmentEditing.ts), [`plugin/Studio2024/Martell.TradosPlugin/TradosDocuments.cs`](../../plugin/Studio2024/Martell.TradosPlugin/TradosDocuments.cs), [`plugin/Studio2024/Martell.TradosPlugin/BilingualFiles.cs`](../../plugin/Studio2024/Martell.TradosPlugin/BilingualFiles.cs).

## Translation screen

The same table, filters, search and sort as *QA Results* (see [QA results](qa-results.md#findings-table)), without the page header (run QA from the top bar or with `F5`; other runs are picked in QA Results), plus:

- **Row selection:** a checkbox per segment row, selecting all its findings (`Space`; `Ctrl+A` selects all visible findings) for the bulk actions *Mark reviewed*, *Ignore*, *Reopen*, *Set segment status* and *Fix with AI*.
- **Details panel:** the selected finding (`Enter` or a double-click), with review (`R`, `I`, `U`), *Edit translation*, *Fix with AI*, *Apply to matching segments*, *Ignore Rules* (*Add to Ignore Rules…*, *Manage Ignore Rules*), *Open in Trados Editor*. Drag the handle on its left edge (or focus it and use `←`/`→`) to resize it; the width is remembered. `Esc` closes it.
- **Several findings in one segment:** the segment is one row: source and translation once with all highlights, *Category* with a chip per category, *Issue* with up to four findings and *+N more*, *Severity* the highest, *Status* the common status or the count of each. Each finding stays its own record for filters (the row shows the findings that match), counts (*Showing X of Y findings, in N segments*), review, bulk actions and exports. In the details, the source and the translation show the highlights of all the segment's shown findings (filters apply; ignored ones are left out unless selected), and *N findings in this segment* lists them, each with its description, to switch between them. Where findings overlap, the text has one highlight in the highest severity (error, then warning, then info) with the number of findings; its tooltip names them. A click or `Enter` on a highlight selects its finding, or lists the findings on that text to choose one (`Esc` closes the list). The selected finding's ranges are outlined; the others stay highlighted. Highlights of different findings that meet keep a divider. Severity is shown by more than colour: errors have a solid underline, warnings a dashed one, info a dotted one. The text itself is never changed (the count is drawn by the style sheet). Source: [`highlightSpans`](../../src/lib/segmentText.ts), [`SegmentText`](../../src/components/SegmentText.tsx).
- **Where an edit goes:** a file open in the Trados Editor is edited in the Editor document, which stays unsaved until it is saved (*Save document* in the details, or in Trados); other files are written to the saved bilingual file, with a backup.
- *Open in Trados Editor* opens the file in the Editor and selects the segment (`EditorController.Open`, `IStudioDocument.SetActiveSegmentPair`).

*Projects → Files → Findings* opens the screen filtered to one file. In demo mode *Edit translation* changes the demo segments in memory only: nothing is written to any file and the findings are not re-checked.

## Filters menu

The bar above the table shows the search box and the filters chosen for it; **Filters** (with the number of active filters) lists every filter in one place: *Segment QA status*, *Same source*, *File*, *Finding status*, *Severity*, *Category*, *Origin* (when the run has AI findings) and *Segment numbers* (QA Results has the same, and *View full cell* too). Each has **Show in bar**; a filter not in the bar is set in the menu and keeps its value: hiding it does not reset or switch it off. **Reset filters** clears them all; **Default bar** shows *Segment QA status*, *Finding status*, *Severity* and *Category*, the default of both the Translation and the QA Results screen (the same framed bar on both). The choice is remembered on this computer, for each screen separately. The chips under the bar list every active filter, shown in the bar or not, each with its own remove button, so the reason for a short list is always visible. The bar wraps on narrow windows.

The filters, the sort, the selection, the details panel, checked rows and scroll stay while you work on other screens (Translation and QA Results stay open in the background), and each of the two screens has its own: a filter set in QA Results does not change Translation. A drill-down from the Dashboard, Analytics or a file's *Findings* (Projects) opens the screen on the findings asked for; *Open in Translation* (QA Results, History, Analytics) goes to the finding and clears only the filters that would hide it, with a notice. A new run or another project starts without filters.

## Optional columns

**Columns** (check boxes in the Filters menu, remembered on this computer) add optional columns to the table. They are not fixed: they come from the selected project's **Bilingual Excel file type settings**, read from the project as Trados has them, and from the workbook rows the QA run read:

- *Trados comments*: the segment's Trados comments (for Bilingual Excel files, also the comment columns Trados read), for any file type.
- Every column a setting of the project names, with its role and letter: *Comment (C)* for each comment information column, *New comments (G)*, *Length limit (F)* (`LengthLimitationColumn`), and any other column setting under the setting's own name (`ContextColumn` → *Context column*). Source and translation are the table's own columns. A project that names other letters (B/C, a length limit in H) gets those columns; nothing is assumed about positions.
- Columns the run found by their header (*Task ID*, *Category*, a review note, a length limit the settings do not name), with the header text and letter.

Each column header gives the letter, the header text of the workbook and where the column comes from (the Trados setting, or found by its header). A *Length limit* column shows the translation's length now against the row's limit (characters, tags left out), in red when it is over; a value that is not a number is shown as it is. A row without a workbook cell (a file not translated from Excel, a segment without findings) shows —. The line under the check boxes gives the project's column settings (*Source D · Translation E · Comment C · New comments G · Length limit F*), or says that the project has none. The values are those of the QA run's read of the workbook: runs before this version have no column values (their length limits still show). The full cell dialog (*View full cell*) lists the same columns for the selected segment.

## Translation memory and Termbase panels

Switched on in *Settings → Results & review* (in Trados; demo mode shows a fictional TM and termbase). Above the filters, for the selected finding or segment, searched with the same text as the QA run (the source without any of its tags, emoji tags such as `&#x274c;` and placeholder tags such as `{0}` included), so a *TM target inconsistency* shows the match it was found with: TM matches (70 % or more, or from the TM check's lower threshold, highest first; the source score, e.g. *Exact 100%*, and apart from it the target: *Target matches* or *Target differs*, comparing the translation without its tags as the check does (every character counts, quote marks and no-break spaces included), which shows the TM translation and the current translation side by side with the differing words highlighted; *Copy*, *Apply to editor* after a confirmation, which makes the match the draft of *Edit translation* and opens it in the details panel, the tags the match lacks kept at the end) and recognised terms, each laid out like a TM match (its status, *Used*, *Not in the translation* or *Forbidden term used*, and the termbase; the source with the term highlighted; the approved and forbidden targets with their field values; the definition; *Copy* and *Insert* at the editor cursor or into the draft, on the right). Read-only; *Refresh* searches again; a late answer for a segment no longer selected is dropped. Results are kept per source text: saving an edit does not search again (the panels keep their scroll); a change of the project's TMs or termbases does. Drag the line under both panels (or focus it and use `↑`/`↓`, `Home`/`End`) to set their height together (80–640 px, remembered).

## Translation context

**Translation context** (at the end of the filter bar, for any selected segment) opens one read-only dialog with everything about the segment, in tabs (the tab chosen is remembered; each tab keeps its scroll position). Every tab has the same layout: the band at the top (the segment's sheet, row, cells and languages, *Previous* / *Next segment*, the tabs) stays and the dialog keeps its size; below it, each tab says in one line what it shows, then its sections, divided by rules, with the same lists of rows, labels and values, and the same loading, empty, unavailable and error states:

| Tab | Shows |
|---|---|
| **Cell** | The whole Excel cell, source and translation, the segment highlighted (below), and the cells of the other segments the *Segments* tab shows, one after the other, each with its row and cell addresses; the selected segment's cell is marked, *Select segment N* selects another. Files not translated from Excel say so; the other tabs still apply |
| **Segments** | The segments around it in the file, three before and after, as they are now (status, locked, findings, the cell each belongs to), the other segments of its cell marked; a click selects one |
| **TM & terms** | The TM matches of its source in the project's own TMs (score, TM, source and target, whether the target matches the translation) and the termbase entries recognised in it (approved and forbidden terms, definition, whether the approved term is used or a forbidden one is), searched through Trados, read-only, with the same search and results as the Translation panels. When the lookups are off in *Settings → Results & review*, **Search this segment** searches once |
| **Details** | File, languages, segment and paragraph, the workbook's sheet, row and cells; the length limit of the row against the whole cell's translation now (tags left out, in red when over, with its column); the comments of the row's comment columns and the Trados comments of the segment; every workbook column with its role (the Trados setting that names it, or found by its header), header and value |
| **QA findings** | The findings of the run open in this segment and in the other segments of its cell: severity, check, status, what was detected, what is expected, **why it matters** (the check's description) and the suggested correction, never applied; a segment button selects another segment |
| **AI** | **Explain this segment** (with AI on in AI Settings): sends the segment with the segments around it, its cell and row, its findings, and the TM matches and terms found, to the AI connection once you allow it, and shows an explanation and, when the translation should change, a suggestion with *Copy suggestion*. Nothing is applied |

The **Cell** tab, for a file translated from Excel:

- **Which cell:** the cell the Bilingual Excel file type recorded for the segment's paragraph in the bilingual file (*Source cell*, *Target cell*), on the worksheet Trados recorded for it (*Sheet status*, the sheet's relationship id in the workbook). Without that record, the only sheet whose cell holds the segment's source, or the workbook's only sheet. Nothing is guessed from column letters alone.
- **Source and translation:** side by side (one above the other when the dialog is narrow), each with its language and cell address: the whole cell as Trados has it, all segments with the text between them (spaces, line breaks; the cell's own font formatting left out). Each segment of a split cell has its number; the selected segment is highlighted in both cells. The translation shows each segment's current translation: from the document open in the Trados Editor (unsaved edits included) or the file.
- **The workbook:** its file name under the title; worksheet, row, and source and translation cells in the bar above the cell; a table of the columns QA knows the role of (source, translation, task ID, category, note, length limit, the comment columns of the Bilingual Excel settings) with the header text and the row's value; the project's Bilingual Excel column settings under it. When the workbook's cell has other text than the bilingual file, a warning says the workbook was changed after Trados read it, and the workbook's text is shown under the cell.
- **Navigation:** the bar shows the segment and, in a split cell, its place (*2 of 3 in this cell*). *Previous* / *Next segment* (`Alt+↑` / `Alt+↓`, from the moment the dialog opens) move the selection in the table and the dialog follows; a click (or `Enter`) on another segment of the cell selects its row, or highlights it in the dialog when it has no row in the list. After a save the cell is read again in place: the scroll position stays. The review keys (`R`, `I`, `U`) do nothing while the dialog is open.
- **Size:** drag the corner to resize (the size is remembered) or *Maximize*; the content scrolls. `Esc` closes it and returns to the button.
- **Without the workbook:** when the source workbook is not in the project folder (a project on a shared drive without its `en-US` folder, a project created from a package), the cell is shown as Trados recorded it in the bilingual file: its whole source and translation, all segments, the row and cells. The worksheet, the workbook's own text and the columns need the workbook and are left out, with a note.
- **Not available,** with the reason: demo data, files not translated from an Excel workbook (the button is disabled), segments without a recorded cell, a workbook that cannot be read, a worksheet that cannot be told for certain.

The workbook is opened read-only (as for the QA run); the dialog writes nothing. A workbook checked directly (not through a Trados project) shows the row's source and translation cells, one segment each.

## Related segments

A consistency finding (*Inconsistent translation*, *Same translation for different sources*) lists in its details every occurrence of the group, this segment first (*This segment*): file, segment number (and ID when it differs), source, translation and, compared with this segment, *Same translation* / *Different translation* / *Not translated* (or *Same source* / *Different source*). Occurrences of an *Inconsistent translation* not translated yet are listed too (and counted in its description), without counting as another translation. A click opens that occurrence's finding (of the same check when it has one); when the filters hide it they are cleared, with a notice. An occurrence without a finding opens in *All segments* of its file. *Open in Trados Editor* is next to each. Findings of runs before 0.20.2 have no locations: run QA again to open them from here.

## Status filters

Selecting a finding, opening *Edit translation*, placing a TM match and ticking rows change no status. A saved edit marks the segment's open findings *Reviewed* (for a document open in the Trados Editor, once Trados saves it); in the *Open* filter that segment stays in the list, selected, until another segment is selected or the filters change. Bulk actions change the findings that are ticked; *Apply to matching segments* and *Fix with AI* mark only the segments that were written, and those written into an open Trados document only when Trados saves it.

## Segment QA status

*QA status* (*Segment QA status* in the Filters menu; at the start of the bar by default) chooses **segments**, never whole files, by the current run's result, each option with its number of segments in the selected files:

- *All segments* (Translation's default): every segment of the selected files, each once, in file and document order, whatever its findings or their review status. The finding filters (status, severity, category, origin) only choose which findings a row shows.
- *With QA findings*: the segments with an active finding (open or reviewed). Under status *All*, a segment whose findings are all ignored, or fixed by an edit, is not one of them; with *Open*, *Reviewed* or *Ignored* chosen, the segments with a finding of that status.
- *Without QA findings*: the segments the run checked that have no active finding (an ignored finding stays listed on its row, dimmed).

**Selected files:** the *File* filter (in the Filters menu; a file opened from *Projects → Files → Findings* or a related segment chooses it too, with a *File* chip to go back); none chosen means every file of the project. Choosing files never changes the QA status of their segments.

**Not scanned** is told apart from *No findings*: a segment of a file the run did not check (a run on selected files, a file it could not read, one added since), or outside the QA scope of the profile (segment status, locked, exact or perfect matches, repetitions), shows *Not scanned* and is counted neither with nor without findings. Each run records the segments it left out; runs before this version count every segment of their files as checked. A row whose findings the filters hide says *Findings hidden by the filters*.

The selected files are read once (the open Trados document's segments, unsaved edits included), then again only for a file that changed; while they are read, *All segments* shows the segments with findings. The line above the table counts the segments shown, the segments of the selected files, those with and without QA findings and those not scanned (*Showing 16 of 16 segments in 1 file · 5 with QA findings · 11 without*). Each segment is one row; its findings are in its details. Filtering never changes segment IDs, numbers, order or texts (tags, placeholders and Unicode as in the file). A search narrows *All* and *Without* to segments whose file name, source or translation has it (or a finding that has it); the segment number box applies to all three. The counts follow a new run, a re-check after an edit or a save, and ignoring or reopening findings. *Clear all filters* resets *QA status* to *All segments*.

QA Results has the same filter; there *With QA findings* is the default and lists every finding the other filters show (ignored ones too under status *All*): it is a list of findings.

## Same source

*Same source* (beside *QA status*) lists every segment of the project whose source text occurs more than once, at once and without a selected segment: grouped by source text (groups in the order of their first occurrence, each group in file and document order), each segment once, with or without findings. Repetitions are counted per target language (the same source in a French and a German file is no repetition); a source of numbers, symbols or tags only is not compared. The *Repeated source* column gives the group's occurrences and, when it is translated differently, its number of translations (*12 occurrences · 5 translations*, in the warning colour), and the row's translation against the group's most used one: *Same translation*, *Most used translation*, *Different translation* or *Not translated*. Groups translated differently have a warning bar on the left; every other group is shaded so groups read apart. The *Seg.* column adds the segment ID when it is not the number (a split segment). The line above the table counts the segments, repeated source texts, files and groups translated differently (*243 segments with 44 repeated source texts in 17 files · 42 translated differently*); the status counts are those of these segments.

Source texts are compared after Unicode normalization (NFC), with invisible format characters (soft hyphen, zero-width space, word joiner) dropped and every run of spaces (no-break and ideographic spaces too) read as one space; case, punctuation, digits and tags still count, so *Save*, *save* and *Save.* are three source texts. Translations are compared the same way.

Selecting a row only goes to that segment (its details, TM and termbase): the list stays. Every file of the project is read once, then again only when it changes (an edit, a save, a change in the Trados Editor), and the list follows without losing its scroll or selection; leaving Translation and coming back reads nothing. *QA status* applies to the occurrences (*All segments*: every occurrence; *With* / *Without QA findings*: as above), and the *File* filter, the segment number box and search narrow them; the group counts stay the project's. The chip *Same source: repeated source texts* or the button again goes back; a selected segment without findings then stays selected, in *All segments* of its file.

## Editing a segment

*Edit translation* (in a finding's details) opens the segment editor:

- Tags and placeholders are shown as themselves, as Fidelis shows the translation: HTML/XML tags such as `<b>…</b>` or `<cf bold="True">`, entities such as `&#x1f384;`, variables such as `{0}`. A tag is shown as a numbered marker (`⟨1⟩…⟨/1⟩` for a pair, `⟨2/⟩` for a standalone tag) only where its own text would be ambiguous: a tag without visible text (a space tag), text the segment also contains as plain text, text that is not markup, and locked content. The legend lists only those markers; they can be typed as `<1>`, `</1>`, `<2/>`. A placeholder that stands for a character can also be typed as that character (`🎄` for `&#x1f384;`).
- **Tags of the source missing from the translation** (placeholders: an emoji tag such as `&#x1f680;`, a variable such as `{0}`, a line break) are listed under the editor. Type one where it belongs, as it is shown (`&#x1f680;`, a numbered one as `<3/>`), type the character an emoji tag stands for (`🚀`), or put it at the cursor with its button: it is saved as the source's own Trados tag (same tag id), never as text. Tag pairs of the source and tags to remove are left to the Trados Editor.
- A character reference typed as text that is not such a tag (`&#x1f5a4;`) is the character it stands for (`🖤`): it is saved as that character, and Trados writes it in the file's own encoding (in the file, typed literally, `&#x1f5a4;` would be text, not the character). Other markup typed as text (`<b>`) is refused: it would be saved as plain characters, not as a tag.
- Only the text between the tags can change. The tags must stay, once each, in the same order; tags with the same text (such as the `<p1>…</p2>` pairs of Bilingual Excel) are told apart by their order. Otherwise the edit is refused with the reason (*Tag </b> is missing*, *was moved*, *appears more than once*, *is not a tag of this segment*) and nothing is written. Markup that is not a tag of the segment, typed as text, is refused too: it would be saved as plain characters, not as a tag.
- **Apply to matching segments** (details panel of any segment: a finding of any check, a segment without findings from *Same source* or *All segments*, a related segment; and after saving an edit): lists, in every file of the segment's target language, the segments whose source text is the same, for review before anything is written. The criteria do not depend on the filter or the finding the segment was opened from. *Same source text*: the same words, case, numbers and tags; spacing and end punctuation may differ. A source that differs only in case or tags is listed as *Review required* and not chosen. After an edit of a *Same translation for different sources* finding the default is *Same source with the previous translation* (a segment with that translation but another source is listed as skipped); either can be chosen. Each segment shows its status (*Ready to apply*, *Review required*, *Already correct*, *Skipped*) with the reason (locked, tracked changes, comments, other tags, named, not editable), the source, the translation and the proposal with the differences marked, changed spaces (· space, ° no-break space) and invisible characters (◦, ¬ soft hyphen) included. *Already correct* only when the translation is exactly the new one: every character, space, invisible character, case, punctuation mark and tag place; a *Ready* row whose words are the same says what else differs (for example *spacing only*, *case only*, *punctuation, spacing only*, *invisible characters only*, *tag positions only*); a proposal can be edited (its tags are checked). Only the chosen segments are written: each is read again first and skipped if it changed since, one verified write per closed file with a backup (each segment on its own when that write is refused), an open Trados document segment by segment (unsaved until saved in Trados); then re-checked. The result names what was applied, not applied and failed, and why.
- **Bulk Termbase Correction** (*Correct in the project…* on a *Termbase terms* finding, *Correct in project* on an entry of the Termbases screen): see [Termbase management](termbases.md#bulk-termbase-correction).
- A status is chosen next to the save button. The status chosen last is the default of the next edit. *Fix with AI* uses *Translated* for untranslated or draft segments.
- Text typed but not applied is kept as a draft when the user opens another finding, file or view, and offered again (*Resume editing*) as long as the segment has not changed in Trados. *Cancel* discards it.

What never changes: segment ids, segmentation, tags, placeholders, locked content, the source, and the translation origin.

Refused edits:

| Situation | Message |
|---|---|
| Locked segment | Fidelis cannot edit segment N because … Edit it in the Trados Editor. |
| Tracked changes not reviewed yet | *Edit translation* shows them to review first (see [Tracked changes](#tracked-changes)); a direct edit is refused: *… because it has tracked changes to review. Accept or reject its tracked changes first …* |
| Review feedback (TQA), comments or other markers in the segment | Fidelis cannot edit this segment because it contains review feedback / a comment / markers. Edit it in the Trados Editor. |
| The segment changed after editing started | Segment N changed in the file after you started editing. Reload it and edit it again. |
| The segment's tags changed in the open document | The tags of the segment changed. Reload the segment and edit it again. |

The plug-in compares a fingerprint of the segment's content taken when editing started with the current content; a mismatch refuses the edit.

## Tracked changes

A segment with tracked changes (made in the Trados Editor with *Track Changes* on, or by a reviewer) is not edited directly: changing text inside a change could merge it with the reviewer's text. *Edit translation* shows *Tracked changes · segment N* instead:

- The translation with its changes: inserted text underlined, deleted text struck through, each with its author and date on hover.
- Each change: *Inserted* or *Deleted*, its text, author and date, and **Accept** / **Reject**. *Accept all* and *Reject all* (with two or more changes) ask first. Nothing is accepted or rejected without a click; changes not chosen stay as they are, with their author and date.
- As in the Trados Editor: an accepted insertion or a rejected deletion keeps its text (and tags) without the change mark; a rejected insertion or an accepted deletion removes it. A change that holds another change is refused until the inner one is decided, so no change is dropped without a decision.
- When no change is left, the editor opens on the final text; the segment is edited and saved as any other.
- In a document open in the Trados Editor the review is one step of the document (*Undo* in the Trados Editor puts it back) and stays unsaved until Trados saves the document; in a file not open in the Editor it is written through Trados' file type framework, verified (the segment reads back exactly as reviewed, every other segment unchanged) and the previous version backed up. The segment's findings are re-checked; filters, selection and scroll stay.
- *Open in Trados Editor* is always there. Review feedback (TQA) is listed but accepted or rejected only in the Trados Editor: the Trados API offers no review of it to plug-ins.

The Trados API (Studio 2024) has no per-change accept or reject for plug-ins (only *Accept all tracked changes* of a whole document); Fidelis decides each change through Trados' bilingual object model, as Trados' own file types do, and never edits the .sdlxliff text. QA reads a segment with tracked changes as its translation would be with every change accepted (deleted text left out). Demo data has one segment with tracked changes (homepage, segment 3) to try the review in memory.

## How an edit is written

```mermaid
flowchart TD
  A[Save] --> B{File open in the Trados Editor?}
  B -- yes --> C[IStudioDocument.ProcessSegmentPair<br/>edit goes into the open document]
  C --> D[Shown as Unsaved<br/>Undo with Ctrl+Z in the Editor]
  D --> E[Save document → EditorController.Save]
  E --> F[documentSaved event → re-check]
  B -- no --> G[BilingualFiles.cs: write a new file next to the original<br/>with the File Type Support Framework]
  G --> H{Verify: same segments, sources,<br/>statuses and tags; other segments unchanged}
  H -- fails --> I[Temporary file deleted<br/>original untouched, error shown]
  H -- passes --> J[Back up the original<br/>%LOCALAPPDATA%\Martell.TradosPlugin\backups\project]
  J --> K[File.Replace in one step<br/>keeps creation time, attributes, permissions]
  K --> L[File re-read → re-check]
```

- **File not open in the Editor:** *Save to file* writes the edit with Trados' File Type Support Framework (`DefaultFileTypeManager.CreateInstance(true)`, `GetConverterToDefaultBilingual`). The new file is verified before it replaces the original: the number of segments, the segmentation, every segment other than the edited one, and the edited segment's exact text and tags. If any check fails the original file is not changed and the message ends with *The file was not changed*.
- **Backups:** the original is copied to `%LOCALAPPDATA%\Martell.TradosPlugin\backups\<project>\<yyyyMMdd-HHmmss-fff> <file name>` before it is replaced. The newest 20 backups per file are kept.
- **File open in the Editor:** the edit goes into the document (`ProcessSegmentPair`, `UpdateSegmentPairProperties` for the status). It is saved with *Save document* (`EditorController.Save`); the unsaved state clears only when Trados reports the document as saved (`Saved` / `SaveFailed` events). Fidelis never writes a file that is open in the Editor.

## Status changes in bulk

Select findings in *QA Results* and use *Set segment status*: one status-only write per closed file, or one update per segment in an open Editor document.

## Re-check after saving

A segment saved to the file is re-checked at once with the run's segment checks: fixed findings disappear, new ones are added (marked *New*), review status and notes are kept. An edit in an open Editor document is shown as not saved and re-checked when the document is saved. The saved segment is marked *Reviewed* in the Status column (kept with the run), and its findings still open are marked *Reviewed* too (the user checked the segment when saving it). Only findings the re-check finds because of this edit stay open, marked *New*, and show next to it (*Reviewed · 1 open · 1 new*). Only saved edits (*Edit translation*, *Apply to matching segments*) mark a segment; Fix with AI and status changes do not, and the Trados confirmation status is not changed by it. The table, the details and the TM and Termbase panels keep their scroll, selection, filters and sort: only the saved segment's row changes. Termbase and TM consistency findings are re-checked too (inside Trados); consistency and AI findings are updated by the next QA run. See [Re-check after an edit](qa-engine.md#re-check-after-an-edit).

Every segment corrected in Fidelis (edit or *Fix with AI*) is counted on the run: see [Corrected in QA](qa-results.md#corrected-in-qa).

## Unsaved changes in the Trados Editor

Fidelis follows every open Editor document (`IStudioDocument.ContentChanged`, `SegmentsConfirmationLevelChanged`, attached when a document opens, detached when it closes) and shows unsaved edits immediately, including edits made in the Trados Editor itself. Findings of the current run are marked *May be outdated* for changed segments. QA always checks the **saved** files.

## Verification

| What | How verified |
|---|---|
| Tag marker parsing and refusal reasons | Automated: `tests/segmentEditing.test.ts` |
| Apply to matching segments, Bulk Termbase Correction | Automated: `tests/bulkCorrection.test.ts` (matching criteria and statuses, whole-word term scan in Latin, Chinese and Thai text, AI answer checks, conservative replacement), `tests/applyCorrections.test.ts` (changed segments skipped, refused write retried per segment, open documents segment by segment); plug-in tests of verified file writes. Browser preview with demo data |
| Full Excel cell | Automated: `tests/excelCell.test.ts` (paragraphs of split cells, the recorded sheet, columns, a changed workbook, unavailable cases, current translations). On ten real projects (3,503 cells, read-only): every cell found on its recorded sheet, every segment at its place in the cell, no false *workbook changed*. Browser preview: dialog, highlighting, navigation, resize and maximize, keyboard. Not yet observed inside Trados. |
| Bridge calls for edits, signatures, bulk status | Automated: `tests/trados.test.ts` |
| File edit, verification, backup, prune to 20 | Automated against Trados' own assemblies: `plugin/Studio2024/Martell.TradosPlugin.Tests` (`npm run plugin:test`) |
| Edit written to a real project file in Trados | Verified in Trados once (diagnostic log, 2026-10-19 02:21, `editFile`) |
| Edit into an open Editor document, Save document | Harness only; not yet observed in a real Trados session |
