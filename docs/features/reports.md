# Reports

Screen: *Reports* (`Ctrl+7`). Source: [`src/screens/reports/ReportsScreen.tsx`](../../src/screens/reports/ReportsScreen.tsx), [`src/qa/reportFormatters.ts`](../../src/qa/reportFormatters.ts), [`src/lib/printToPdf.ts`](../../src/lib/printToPdf.ts), `HostBridge.cs` (`saveReport`, `printToPdf`).

![Reports (demo data)](../images/reports.png)

## Creating a report

| Field | Values | Default |
|---|---|---|
| QA run | any run of the project | the current run |
| Report format | Excel (`.xlsx`), CSV, HTML, PDF | *Settings → Reports → Default format* (Excel) |
| File name | editable; the extension follows the format | `<project>_QA_Run<N>` (`_open-issues` added for *Open only*) |
| Output folder (Trados) | any full path; *Choose folder* | *Settings → Reports → Default folder* (`%USERPROFILE%\Documents\Fidelis Reports`) |
| Contents | *Summary and statistics*, *Per-file breakdown*, *Issue list*, *Source and translation text*, *Suggested corrections*, *Reviewer notes* | all on |
| Issues to include | All except ignored, Open only, Everything | All except ignored |

*Report preview* shows the summary, *Top categories* and *Files with most issues* before the report is created.

## Formats

| Format | Content |
|---|---|
| **Excel** | Sheets *Summary* (item, value), *Files* (file, language, words, segments, errors, warnings, info, status) and *Issues*. Frozen header row, auto-filter, wrapped text, numbers as numbers. Written by Fidelis's own ZIP/XML writer (no external library). |
| **CSV** | The issue table, UTF-8 with BOM, CRLF line ends. |
| **HTML** | One self-contained page: header, summary, files, issues. |
| **PDF** | The HTML report printed A4 landscape by WebView2 (Trados, `printToPdf`). Not available in the browser preview. |

Issue table columns: *File, Segment, Target language, Category, Check, Severity, Origin, Status, Issue, Detail*, then *Source, Translation* (option), *Suggested correction* (option), *Reviewer note* (option). *Origin* is `Rule`, or `AI (provider · sign-in · model)`.

**Spreadsheet formula injection** is neutralised: in CSV, a cell that starts with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'`; in Excel every text is written as an inline string, never as a formula.

## Where reports go

- **Trados plug-in:** written to the output folder (`saveReport`). The name must be a plain file name with an allowed extension (`.csv .html .xlsx .pdf`; `.log .json .zip` for log exports). The folder must be a full path on an existing drive; it is created if needed. **An existing file is never overwritten**: `name (2).xlsx`, `name (3).xlsx`… is used instead. *Show in folder* opens Explorer on it; *Download* saves another copy.
- **Browser preview:** downloaded as a file.
- Reports are never written inside the project folder by default and never uploaded.

## Generated reports list

*Generated reports* lists every report created (run, format, file, date, size, issue count) with *Show in folder*, *Download* and *Remove from list* (removes the record only, not the file). Records are stored in `reports` in the app's local storage.

## Verification

| What | How verified |
|---|---|
| Excel, CSV, HTML content; filters; formula injection | Automated: `tests/reports.test.ts` |
| Saving in Trados, no overwrite, PDF printing | Harness (R group); `saveReport` code reviewed |
