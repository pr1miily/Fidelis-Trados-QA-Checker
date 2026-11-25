---
title: Checking files from outside the project
summary: Check SDLXLIFF files or bilingual Excel workbooks that are not in the project, with the project's checks, TMs and termbases.
related: run-qa, reports, choose-checks
keywords: external files, outside project, sdlxliff, xlsx, bilingual excel, workbook, vendor files, return files, third party, drop files
---

## What is this feature?

**External files** lets you check translated files that are **not part of the selected project**, for example files a vendor sent back, using the selected project's configuration: its QA profile, ignore rules, TMs and termbases.

The files are **only read**. They are never added to the project, and their findings are kept apart from the project's results and history.

## When should I use it?

- A freelancer returns files you want to check before importing them.
- You receive an SDLXLIFF from another project in the same language pair.
- A client sends a bilingual Excel workbook to review.

## Before you begin

- Fidelis runs **inside Trados Studio**, with a real project selected. (It cannot run on demo data: there is no real configuration to lend.)
- The files are **SDLXLIFF** (from Trados), or **bilingual Excel workbooks (.xlsx)** when the project uses Trados' Bilingual Excel file type.
- Their source language is the project's, and their target language is one of the project's.

## How to use it

1. Open **QA Run** and choose **External files** (top right).
2. Drop the files on the screen, or click **Browse files**.
3. Fidelis checks each file first and says whether it can be checked, and why not if it cannot (for example *Its target language ja-JP is not a target language of …*).
4. Click **Run QA on files**.
5. Review the findings on the same screen. **Export** saves them as Excel, CSV, HTML or PDF.

![Pending: the External files screen with dropped files.](pending "External files needs a real Trados project; the fictional demo data used for this guide's screenshots has no configuration to lend.")

## What should I expect?

- The same progress screen as a project check.
- Findings are split into **Verified findings** (established by a rule, a 100% TM match or a termbase entry) and **Suggestions to review** (AI findings, or differences from close TM matches).
- Each finding shows its TM match or termbase entry and a suggested correction, which is **never applied**: you correct the files in their own translation environment, using the report.
- What could not be checked (a TM that could not be opened, a check that is off) is listed under **Not checked**, never counted as passed.

## What should I do next?

Send the exported report to whoever corrects the files. When the corrected files come back, check them again.

## Common mistakes

| Problem | Solution |
|---|---|
| A file is refused | Read the reason shown for it: usually a language that does not match the project, or a file type that is not supported. |
| An .xls or .xliff file is refused | Save Excel files as .xlsx; for XLIFF, use the SDLXLIFF Trados makes. |
| The same file is refused twice | It is already in the list (same content). |
| Expecting the findings in QA History | External files have a history of their own and never mix with the project's. |
