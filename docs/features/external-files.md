# File selection and external files

Screens: *Projects → Files* (registered project files) and *QA Run → External files*. Source: [`src/qa/fileScan.ts`](../../src/qa/fileScan.ts), [`src/qa/externalFiles.ts`](../../src/qa/externalFiles.ts), [`src/state/externalStore.ts`](../../src/state/externalStore.ts), [`src/screens/run/ExternalFilesPanel.tsx`](../../src/screens/run/ExternalFilesPanel.tsx), `ExternalFiles.cs` (`convertExternalWorkbook`), [`src/services/local/localQaEngine.ts`](../../src/services/local/localQaEngine.ts) (`QaRunRequest.source`).

## Project files: what to check again

*Projects → Files* (the project open in Fidelis) shows each file's **QA status** from the newest completed run that covered it:

| Status | Meaning |
|---|---|
| Not scanned | No completed run has checked the file |
| Changed since last scan | The file's SHA-256 now differs from the one the run read: it was saved, updated from a return package or changed otherwise since. Not the modification date |
| Passed | The run found nothing |
| Findings detected | The run found findings (their number) |
| Scan failed | The run could not read the file (its reason in the tooltip) |

Each run records the SHA-256 of every file it read (and the files it could not read); when the Files card opens, Fidelis fingerprints the files again through the same read-only path the run uses. A run made before fingerprints were recorded cannot tell a change, so those files show their result until the next run.

- **All files / Recently updated**: *Recently updated* lists the files changed since their last scan.
- The check box in the header selects or deselects every file shown; **Run QA on files** checks the selected files only, as before.

## External files

Files that are **not in the selected project**, from any project, checked with the **selected project's configuration**. Open **QA Run** in the sidebar, choose **External files**, then drop the files or use **Browse files**.

### The configuration profile

The first file added (or **Use / Take again**) copies the selected project's configuration into a profile: its languages, the active QA profile (with its checks, Trados QA Checker settings, custom rules and language scope), the project's ignore rules, its termbases and translation memories, the file types of its files, and whether it has Bilingual Excel file type settings. The copy does not change when the project, the QA configuration or the files change; **Take again** makes a new copy and checks every file against it again. When another project is selected meanwhile, the panel says which project the files are checked with.

### Compatibility checks

Each file is checked before it can be run, and checked again just before the run (same SHA-256 as when it was added, same profile copy):

| File | Accepted when | Refused with the reason when |
|---|---|---|
| SDLXLIFF | Trados' SDLXLIFF structure (the SDL XLIFF namespace, well-formed XML), segmented content, its source language is the project's and its target language one of the project's (and in the QA profile's language scope). The project it came from does not matter | Any of these does not hold; the reason names it (for example *Its target language ja-JP is not a target language of …*) |
| Bilingual Excel workbook (.xlsx) | The project uses the Bilingual Excel file type; Trados converts the workbook with **Trados' own Bilingual Excel file type and the project's file type settings** (source and translation columns, embedded content) and the result passes the SDLXLIFF checks with at least one row to translate | The project has no Bilingual Excel settings; Trados cannot read it; it gives no rows with the project's columns (*not a bilingual workbook for this project*). An arbitrary workbook is never read as a bilingual file |
| .xls, .xliff, other files | — | Always, with what to do (save as .xlsx; use the SDLXLIFF Trados makes) |
| The same file twice | — | Same SHA-256 as a file already in the list |

A file type the project does not use is accepted with a note: settings the project has for that file type do not apply; QA reads the bilingual content as Trados wrote it. A workbook in a project with several target languages asks for its target language.

The conversion runs in the plug-in: the workbook is written to a folder of its own in `%TEMP%`, converted by Trados' file type manager (`IFileTypeManager.SettingsBundle` set to the project's settings, `GetConverterToDefaultBilingual` with the Bilingual Excel file type), and the folder is deleted. The user's workbook and the project are not touched.

### The run

**Run QA on N files** (in the header, beside the *Project files* / *External files* switch, as for a project run) runs the same QA engine as a project run, with the profile's configuration and ignore rules, on the files' own bytes (`QaRunRequest.source`): the project folder is not read for them. While it runs, the screen shows the same progress, steps, live findings and activity log as a project run; **Cancel run** stops it. A project run and an external run never run at the same time. A file that cannot be read is reported as not checked; the others are still checked.

- **Translation memories:** only when the QA profile's *TM consistency* check is on. Every segment is looked up in the profile's project TMs (the enabled ones), through Trados with the project's connection, read only. A 100% match of the same source with another target is a *TM target inconsistency* (with the TM's target as the suggested correction when the segment has no tags); a fuzzy match at or above the check's minimum is a difference to check. Each finding keeps its match: TM name, match %, the TM's source and target.
- **Termbases:** only when the profile's *Termbase* check is on. Every source is searched in the project's termbases: a recognised term whose approved translation is not used (*Termbase term not used*), a term marked forbidden (*Forbidden term used*); inconsistent translations of the same source are the *Inconsistent translation* check. Each finding keeps its entry: termbase name, source term, approved terms, forbidden terms, definition.
- **AI review:** as for a project run, when the QA profile has AI checks and AI Settings has a connection: the sign-in is chosen, and segment text is sent only once sending it to that provider is allowed. AI findings are suggestions to review.
- **Not checked, never replaced:** a TM or termbase that cannot be opened or signed in to, a check that is off in the QA profile, an AI review that failed, a file that could not be read: each is listed under *Not checked* (on the screen and in every report), never counted as passed, and no other resource is used instead.

### Results and details (read only)

The run's results are laid out as on QA Results: figures (*Files checked*, *Segments*, *Findings*, *Verified findings*, *Suggestions to review*, *Suggested corrections*, *Not checked*), the list of what was not checked, a filter bar (search, *Type*, *Severity*, *Category*, *File*) and the findings table with its details panel. The details show the source and translation, the detected issue, the expected behaviour, the TM match or termbase entry, and the suggested correction, marked *Suggestion only · not applied*. There is no edit, apply, replace or insert: nothing is written to the files, TMs, termbases or the project.

**Verified finding** (a rule established it: a 100% TM match with another target, a termbase entry, a tag, number, spacing or other rule-based check) is told apart from **Suggestion to review** (an AI finding, or a difference from a fuzzy TM match, which translates another text), in the table (*Type*), the details and the reports.

### Reports

**Export** gives Excel (.xlsx), CSV, HTML and PDF (PDF inside Trados), built from the run's record only (the files are not opened for it):

- every finding with the file name, its SHA-256, the language pair, the segment number and reference (segment ID, Excel sheet and cell for workbooks), the finding type, severity, category, check, finding, detail, expected behaviour, source, target, the suggested correction (*not applied*), the resource type and name, match %, the reference source and target or approved terms, forbidden terms, definition, origin (rule, or AI with its model and confidence), status, configuration profile and run date;
- (Excel, HTML, PDF) the files with their result, the profile's TMs and termbases and the AI connection; and what was not checked, with the reason.

A reviewer or translator can correct the files in their own translation environment from the report; Fidelis never changes them.

### Kept apart from the project

- External files are never added to the Trados project and are only read.
- Their findings have file ids of their own (`ext_…`) and are kept in a history of their own (the last 10 runs, on this computer): never with the project's runs, review statuses or file statuses.

## Tests

- `tests/fileScan.test.ts`: the five states, a later run on some files only, cancelled runs, runs without fingerprints, unknown current fingerprints.
- `tests/externalFiles.test.ts`: TM and termbase findings keep their match or entry; verified findings and suggestions; every report column (corrections, references, origin, what was not checked), HTML escaping, reports that change nothing; the segments a run leaves out of the QA scope; the profile copy is not changed by later changes; an SDLXLIFF from another project accepted; source, target, scope, structure, XML and segmentation refusals; a file type the project does not use; file kinds; SHA-256; the report columns; an engine run from the files' own bytes that never reads the project folder, keeps the run number of its own history, and reports an unreadable file while checking the others.
- `ExternalFilesTests.cs` (`npm run plugin:test`): a bilingual workbook converted by Trados' Bilingual Excel file type gives SDLXLIFF with its source and translation; a workbook without those columns gives no segments; bytes that are not an .xlsx are refused; no temporary folder is left.
