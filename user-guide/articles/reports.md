---
title: Reports and export
summary: Create an Excel, CSV, HTML or PDF report of a check for your client, translator or project records.
related: review-findings, readiness, analytics, external-files
keywords: report, export, Excel, xlsx, CSV, HTML, PDF, share results, client report, download, output folder, generated reports
---

## What is this feature?

**Reports** turns a check into a file you can send or archive. Reports are written to a folder you choose, never into the Trados project.

| Format | Best for |
|---|---|
| **Excel (.xlsx)** | Project managers and reviewers: summary and issue sheets with filters. |
| **CSV (.csv)** | Spreadsheets, scripts or other QA tools. |
| **HTML (.html)** | Sharing by email: one self-contained page that opens in any browser. |
| **PDF (.pdf)** | Clients and delivery records (inside Trados). |

## When should I use it?

- To send the findings to the translator who will correct them.
- To give the client proof of the QA performed.
- To keep a record of each delivery.

## Before you begin

At least one completed check of the project.

## How to use it

1. Open **Reports** (<kbd>Ctrl</kbd>+<kbd>7</kbd>).
2. Choose the **format** (1).
3. Choose the **QA run** (2): the latest by default, or an earlier check.
4. Choose the **Issues to include** (3): *All except ignored* (default), *Open only* or *Everything*.
5. Choose the **Contents** (4): summary and statistics, per-file breakdown, issue list, source and translation, suggested corrections, reviewer notes.
6. Check the **Output folder** and **File name**.
7. Click **Generate … report** (5).

![The Reports screen: format (1), QA run (2), issues to include (3), contents (4) and Generate (5).](media/reports-annotated.png "Reports: choose, preview, generate.")

## What should I expect?

- **Report preview** shows the summary, the top categories and the files with most issues before you create the report.
- **Generated reports** lists every report you created; **Show in folder** opens it in Windows Explorer.
- An existing report is never overwritten: Fidelis adds *(2)*, *(3)* to the name.
- In the browser preview, reports are downloaded instead.

## Other exports

| What | Where |
|---|---|
| The findings currently listed | **QA Results → Export** |
| Analytics figures | **Analytics → Export** |
| Delivery Readiness Report | **Analytics → Readiness → Report** |
| External files findings | **QA Run → External files → Export** |

## What should I do next?

Send the report, and after corrections, run QA again and compare in [QA History](qa-history).

## Common mistakes

| Message | What to do |
|---|---|
| *Choose a full folder path* | Type a full path such as `C:\QA Reports`, or use the folder button. |
| *Drive X: does not exist* | Choose a folder on an existing drive. |
| Ignored findings are missing | Choose *Everything* under *Issues to include*. |
| PDF is not offered | PDF reports are created inside Trados only. |
