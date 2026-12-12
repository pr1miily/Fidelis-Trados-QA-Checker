# Feature inventory

Every user-facing feature of version 0.20.0, where it runs and how it was verified. Verification levels are defined in the [documentation conventions](../index.md#conventions-used-in-these-documents):

- **Trados**: observed in a real Trados Studio 2024 (18.1.4.6694) session; evidence in the plug-in's diagnostic log of 2026-10-18/19.
- **Automated**: a test in this repository (`npm test`, `npm run plugin:test`).
- **Harness**: the simulated Trados host used during development (not part of the repository; see [Test strategy](../testing/test-strategy.md#end-to-end-harness)).
- **Mocked**: tested against fake provider answers.
- **Unverified**: not observed working.

Hosts: **T** Trados plug-in, **B** browser preview, **M** demo mode.

## Projects and files

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| F-01 | List every Trados project, follow add/remove | T | Implemented | Trados (`listProjects`, 36 log entries), Automated (`trados.test.ts`) | [Projects](projects.md) |
| F-02 | Follow the project selected in Trados | T | Implemented | Trados, Harness | [Projects](projects.md) |
| F-03 | Read project metadata, files, statistics, workbooks | T B | Implemented | Trados (`getProject`), Automated | [Projects](projects.md) |
| F-04 | Translation resources list with availability | T | Implemented | Trados (screenshot from the user), Harness | [Resources](project-resources.md) |
| F-05 | Trados reports and packages list | T | Implemented | Harness | [Projects](projects.md) |
| F-06 | Dashboard | all | Implemented | Harness, demo | [Projects](projects.md#dashboard) |
| F-07 | Connection loss banner, retry, read-only state | T | Implemented | Automated (`trados.test.ts`), Harness | [UI reference](ui-reference.md) |

## QA

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| Q-01 | QA run on all files, read-only, SHA-256 verify | T B | Implemented | Trados (runs #1, #3, #4: 33–34 files, 220–502 segments, 0 failed checks, 0 unreadable files), Automated | [QA engine](qa-engine.md) |
| Q-02 | 28 per-segment checks | T B | Implemented | Automated (`segmentChecks`, `whitespace`, `markets`, `catalog` tests), multilingual probe | [Rule reference](qa-engine.md#rule-summary) |
| Q-03 | Consistency checks | T B | Implemented | Automated | [QA engine](qa-engine.md#terminology-and-consistency) |
| Q-04 | Maximum length (workbook limit) | T B | Implemented | Automated | [QA engine](qa-engine.md#lengthmaxcharacters--maximum-length) |
| Q-05 | Termbase check through Trados providers | T | Implemented | Trados (seen working in real Trados against a GroupShare termbase in an earlier version (user screenshot, before 0.17); not re-checked on 0.18.0), Automated (fake lookup), Harness | [Resources](project-resources.md#termbases) |
| Q-06 | Custom rules | T B | Implemented | Automated | [QA configuration](qa-configuration.md#custom-rules) |
| Q-07 | Trados QA settings import (QA Checker, regex rules, word lists, Tag/Terminology Verifier) | T B | Implemented | Automated, Trados (projects opened with their profile) | [QA engine](qa-engine.md#trados-qa-settings-import) |
| Q-08 | Built-in profiles, user profiles | all | Implemented | Harness | [QA configuration](qa-configuration.md) |
| Q-09 | Scope (statuses, locked, repetitions, exact matches, languages) | all | Implemented | Automated, Harness | [QA engine](qa-engine.md#scope) |
| Q-10 | Run on selected files | T | Implemented | Harness | [QA results](qa-results.md) |
| Q-11 | Cancel run (including AI request) | all | Implemented | Harness | [QA results](qa-results.md) |
| Q-12 | Language rules for every Trados language (889, from the SDK registry) | all | Implemented | Automated (`markets.test.ts`: all languages; `languages.test.ts`: representative cases) | [QA engine](qa-engine.md#language-rules), [language compatibility](../testing/language-compatibility.md) |
| Q-13 | Translation memory consistency check (off by default) | T | Implemented (0.20.0) | Automated (`translationMemory.test.ts`, fake lookup) | [QA engine](qa-engine.md) |
| Q-14 | Forbidden termbase terms reported | T | Implemented (0.20.0) | Automated (`translationMemory.test.ts`) | [Resources](project-resources.md#termbases) |
| Q-15 | Every error of a segment as its own finding; identical duplicates dropped | all | Implemented (0.20.0) | Automated (`multipleFindings.test.ts`, `segmentChecks.test.ts`), multilingual probe (18 languages) | [QA engine](qa-engine.md) |

## Results and review

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| R-01 | Findings table, filters, search, segment range | all | Implemented | Harness, demo | [QA results](qa-results.md) |
| R-02 | Issue details with location, workbook row, comments | all | Implemented | Harness | [QA results](qa-results.md#issue-details) |
| R-03 | Review states, notes, bulk actions | all | Implemented | Harness | [QA results](qa-results.md) |
| R-04 | Ignore rules (4 scopes) | all | Implemented | Automated (`ignoreRules` via recheck), Harness | [QA configuration](qa-configuration.md#ignore-rules) |
| R-05 | Re-check after an edit | T | Implemented | Automated (`recheck.test.ts`), Harness | [QA engine](qa-engine.md#re-check-after-an-edit) |
| R-06 | Corrected in QA tracking | T | Implemented | Harness; seen in the user's screenshot | [QA results](qa-results.md#corrected-in-qa) |
| R-07 | Keyboard operation | all | Implemented | Harness | [UI reference](ui-reference.md#keyboard-shortcuts) |
| R-08 | Overlapping highlights of a segment's findings, findings list in the details | all | Implemented (0.20.0) | Automated (`segmentText.test.ts`), browser preview (demo) | [Translation editor](translation-editor.md) |
| R-09 | File dropdown with counters by severity and segments with several findings (removed after 0.20.2; the *File* filter is back in the Filters menu); segment-level *QA status*: *All segments*, *With* / *Without QA findings*, *Not scanned* | all | Implemented (0.20.0, per segment after 0.20.2) | Automated (`multipleFindings.test.ts`, `sameSource.test.ts`, `externalFiles.test.ts`), browser preview (demo) | [Translation editor](translation-editor.md#segment-qa-status) |

## Editing and Trados actions

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| E-01 | Translation screen: findings table, bulk actions, details panel (Editor document or saved file) | T | Implemented | Harness | [Translation editor](translation-editor.md) |
| E-02 | Edit a closed file with verify, backup, replace | T | Implemented | Trados (2 edits, 2026-10-19 02:21 and 04:18, backups written), Automated (plug-in tests) | [Translation editor](translation-editor.md#how-an-edit-is-written) |
| E-03 | Edit an open Editor document, *Save document* in the finding details | T | Implemented | Harness, Automated (bridge); not observed in Trados | [Translation editor](translation-editor.md) |
| E-04 | Bulk status change | T | Implemented | Automated (`trados.test.ts`), Harness | [Translation editor](translation-editor.md#status-changes-in-bulk) |
| E-05 | Open in Trados Editor at the segment | T | Implemented | Harness | [Translation editor](translation-editor.md) |
| E-06 | Batch tasks: Update TM, Generate Targets, output check | T | Implemented | Automated (events), Harness; not run in Trados during the audit | [Resources](project-resources.md#trados-batch-tasks) |
| E-07 | Edit backups pruned to 20 per file | T | Implemented (0.18.0) | Automated (`PrunesBackups`) | [Translation editor](translation-editor.md) |
| E-08 | Apply to matching segments, from any segment (any finding, Same source, segments without findings), reviewed before writing | T | Reworked (0.22.0) | Automated (`bulkCorrection.test.ts`, `applyCorrections.test.ts`), browser preview (demo); not observed in Trados | [Translation editor](translation-editor.md#editing-a-segment) |
| E-08b | Bulk Termbase Correction: one termbase entry through the project, AI or conservative proposals, review, apply | T | Implemented (0.22.0) | Automated (`bulkCorrection.test.ts`, `applyCorrections.test.ts`), browser preview (demo, without AI); not observed in Trados, AI path not run against a provider | [Termbase management](termbases.md#bulk-termbase-correction) |
| E-09 | TM and Termbase panels: matches and terms of the selected segment, *Copy*, *Apply to editor*, *Insert* | T M | Implemented (0.20.0) | Automated (C# build against the Trados TM API), browser preview (demo, fictional TM and termbase) | [Translation editor](translation-editor.md#translation-memory-and-termbase-panels) |
| E-10 | Termbases screen: search the project's termbases (local and GroupShare), view entries in full, filter by status | T | Implemented | Automated (`TermbaseManagementTests.cs`: Trados' provider on a copy of MultiTerm's sample; `termbaseEntries.test.ts`), browser preview (screen with a stand-in service); not observed in Trados | [Termbase management](termbases.md) |
| E-11 | Edit and delete entries of local termbases in Fidelis's editor (terms, text and picklist fields), with backup and a check for changes since | T | Implemented | Automated (`TermbaseManagementTests.cs`: MultiTerm object model on copies of `Sample.sdltb`); not observed in Trados | [Termbase management](termbases.md#editing-an-entry-in-fidelis-local-termbases) |
| E-12 | Add entry (local and GroupShare) after a duplicate check, add a term to an existing entry, edit GroupShare entries: Trados' own termbase editor, read back from the termbase before success is shown | T | Implemented | Browser preview (stand-in service); not observed in Trados | [Termbase management](termbases.md#adding-and-editing-in-trados-editor) |
| E-13 | *Translation context* (was *View full cell*): the Excel cell (also without the source workbook, from the bilingual file), the segments around it, TM matches and terms, row details (columns, comments, length limit), the QA findings of the cell with why they matter, an AI explanation on request; read-only | T | Implemented | Automated (`excelCell.test.ts`); not observed in Trados | [Translation editor](translation-editor.md) |
| E-14 | Termbase import: drag and drop of .sdltb, .xlsx, .xls, .csv, .tbx, MultiTerm XML; header detection and column mapping | T | Implemented | Automated (`termExchange.test.ts`; `.sdltb` upload in `TermbaseManagementTests.cs`), browser preview (CSV); `.xls` (Excel conversion) not verified | [Termbase management](termbases.md#import-and-synchronization) |
| E-15 | Termbase synchronization: Add only, Add & update, Full synchronization; review, bulk actions, change reports, apply with backup, skip of changed entries, read-back | T | Implemented | Automated (`termExchange.test.ts`, `TermbaseManagementTests.cs` on a copy of the sample termbase), browser preview; not observed in Trados; new entries through Trados' import not confirmed (it adds nothing outside Trados) | [Termbase management](termbases.md#import-and-synchronization) |
| E-16 | Termbase download / export: native .sdltb copy (local), MultiTerm XML, TBX, Excel, CSV with languages, fields, filters and columns | T | Implemented | Automated (export through Trados' provider, the copy), browser preview (Excel); GroupShare export not observed | [Termbase management](termbases.md#download--export) |
| E-17 | Saved synchronization profiles: create, edit, duplicate, delete, import, export, defaults per project and termbase | T | Implemented | Automated (`termExchange.test.ts`: sanitizing), browser preview | [Termbase management](termbases.md#saved-profiles) |
| E-18 | Optional columns in the Translation and QA Results tables: Trados comments and every column of the project's Bilingual Excel settings (comments, new comments, length limit, other settings), plus columns found by their header; never fixed positions | T M | Implemented | `tests/excelCell.test.ts`, browser preview (demo data) | [Translation editor](translation-editor.md#optional-columns) |
| E-19 | Project origin (created, received package, GroupShare, Trados Cloud) in the project details | T | Implemented | Type check; not observed in Trados | [Projects](projects.md#what-is-read-about-a-project) |
| E-20 | GroupShare termbase export (MultiTerm XML, TBX, Excel, CSV): every entry read through Trados' provider, checked against Trados' count | T | Implemented | Plug-in test (the same path on a local copy matches Trados' export); in Trados on a GroupShare termbase (298 of 298 entries, four formats) | [Termbases](termbases.md#download--export) |
| E-21 | GroupShare entry deletion through Trados' own provider, with rights check and read-back | T | Implemented | Plug-in test (guards only: the delete runs only in Trados); not observed on a GroupShare server | [Termbases](termbases.md#what-fidelis-can-and-cannot-change) |
| E-22 | Termbases screen kept while away, one loader, refresh, failures keep what was read | T M | Implemented | Browser preview with a stand-in service; in Trados (GroupShare termbase) | [Termbases](termbases.md#loading-refresh-and-kept-state) |
| E-23 | Filters menu of the findings table: every filter, Show in bar, active count, Reset, remembered | T M | Implemented | Browser preview (demo data); `tests/filterBar.test.ts`; in Trados | [Translation editor](translation-editor.md#filters-menu) |
| E-24 | Per-file QA status by SHA-256 (not scanned, changed since last scan, passed, findings, scan failed) and *Recently updated* | T M | Implemented | `tests/fileScan.test.ts` | [File selection and external files](external-files.md#project-files-what-to-check-again) |
| E-25 | External files: QA with the selected project's configuration, compatibility checks, Trados Bilingual Excel conversion, read-only TM and termbase lookups with their references, AI review per AI Settings, verified findings vs suggestions, read-only details, separate history, Excel / CSV / HTML / PDF reports with corrections and references | T | Implemented | `tests/externalFiles.test.ts`, `ExternalFilesTests.cs` | [File selection and external files](external-files.md#external-files) |
| E-26 | QA History: each run compared finding by finding with the previous successful scan of each file (new, recurring, changed, persisting, resolved, not compared), file changes by SHA-256, Re-QA of the files that need it, run timeline and comparison of two runs, a finding's history in Translation, per-project retention and cleanup | T M | Implemented | `tests/history.test.ts` | [QA History](qa-history.md) |
| E-29 | Predictive QA and risk detection: rule-based levels (critical, high, moderate, low, insufficient data) for files, language pairs, categories, the project and the latest delivery, with evidence, the findings they rest on and preventive actions; early warning on QA Run; optional AI summary; assessments kept with feedback, actions taken and outcomes against the next scans | T M | Implemented | `tests/risk.test.ts` | [Predictive QA](predictive-qa.md) |
| E-30 | Delivery readiness and quality gates: Ready, Ready with warnings, Needs review, Blocked or Not evaluated for the delivery and each file, from configurable, versioned gates (coverage, up-to-date results, failed scans, open errors and warnings, density, mandatory categories, predicted risk, resources, carried-over findings, approval); append-only approvals with the reviewer name as entered, exceptions and rejections with reasons, conflicts and duplicates refused, invalidation when the evidence or the gates change; Delivery Readiness Report (xlsx, csv, html, pdf) | T M | Implemented | `tests/readiness.test.ts` | [Delivery readiness](delivery-readiness.md) |
| E-28 | Translation quality analytics (QA results, not linguistic quality, stated): project choice, run / language pair / file / category / severity filters, overview with the QA indicator (segments without findings) and coverage, trends by run / day / week / month with comparability checks, legends and new-vs-resolved, breakdowns (project, delivery, language pair, file, worksheet, category, rule, severity, status), resolution time, rate and recurrence, unresolved across deliveries, hotspots on sufficient evidence, drill-down to the findings and into Translation / QA Results, export (Excel, CSV, HTML, PDF); read only, from the QA history | T M | Implemented | `tests/analytics.test.ts` | [Analytics](quality-analytics.md) |
| E-27 | Explainable QA: why a finding was flagged (rule, definite error or potential issue, evidence: TM, termbase, consistency, length, comments, AI), AI suggestions (verdict, up to three alternatives with rationale and confidence, provider and model, tags validated), *Use in editor* after confirmation (saved only through *Edit translation*), false-positive feedback (ignored again in later runs while the finding is unchanged, export, clear) | T M | Implemented | `tests/explain.test.ts`, `tests/ai.test.ts` | [Issue details](qa-results.md#issue-details) |

## AI

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| A-01 | AI review step | T | Implemented | Mocked (all providers), Harness; Trados: OpenAI API-key request reached `api.openai.com` and the provider's *no credit* answer (HTTP 429) was reported correctly as *AI review not run*. No successful review observed. | [AI integration](ai-integration.md) |
| A-02 | Fix with AI, Undo | T | Implemented | Mocked, Harness | [AI integration](ai-integration.md#fix-with-ai) |
| A-03 | Nine providers, model lists from the provider | T | Implemented | Mocked; **Unverified** with real keys except the OpenAI connection path above | [AI providers](../integrations/ai-providers.md) |
| A-04 | API keys encrypted (DPAPI), origin checks, no redirects | T | Implemented | Automated (`AiGatewayTests`, `aiProviders.test.ts`) | [Authentication](authentication.md) |
| A-05 | Sign in with ChatGPT | T | Implemented | Automated against a local stand-in server; **Unverified** with OpenAI: two real attempts timed out (DEF-03) | [Authentication](authentication.md#sign-in-with-chatgpt-openai-trados-plug-in) |
| A-06 | Cancel ChatGPT sign-in | T | Implemented (0.18.0) | Automated (`CancelWhileWaiting`) | [Authentication](authentication.md) |
| A-07 | Content approval per provider | T | Implemented | Trados (log: *Sending segment text to an AI provider allowed*), Harness | [AI integration](ai-integration.md#content-approval) |
| A-08 | Usage limits, budget, retries, time limit | T | Implemented | Automated (`ai.test.ts`) | [AI integration](ai-integration.md) |

## Reports, diagnostics, settings

| ID | Feature | Hosts | Status | Verification | Doc |
|---|---|---|---|---|---|
| P-01 | Excel, CSV, HTML reports | all | Implemented | Automated (`reports.test.ts`), Harness | [Reports](reports.md) |
| P-02 | PDF report | T | Implemented | Harness | [Reports](reports.md) |
| P-03 | Save to folder without overwriting | T | Implemented | Harness, code review | [Reports](reports.md#where-reports-go) |
| L-01 | Diagnostic log with references, redaction, rotation | T B | Implemented | Trados (real log read), Automated | [Diagnostics](diagnostics.md) |
| L-02 | Diagnostics & Logs screen, exports, test error | all | Implemented | Trados (*Logs cleared from Settings* entry), Automated, Harness | [Diagnostics](diagnostics.md) |
| S-01 | Settings, 18 themes | all | Implemented | Harness, demo | [UI reference](ui-reference.md#settings-sections) |
| S-02 | Demo mode | all | Implemented | Demo screenshots | [UI reference](ui-reference.md) |
| S-03 | Command palette, shortcuts | all | Implemented | Harness | [UI reference](ui-reference.md) |

## Not implemented

| Item | Note |
|---|---|
| Writing to TMs outside the two batch tasks | By design |
| Bulk changes to GroupShare termbase entries (synchronization) | One at a time with Edit and Delete entry, or in MultiTerm: the Trados SDK has no update, and MultiTerm's object model needs the user's GroupShare password: [Termbase management](termbases.md#what-fidelis-can-and-cannot-change) |
| Trados Live (cloud) projects | Only file-based projects |
| MCP for users | Evaluated, not built; a development-only MCP server drives Trados for live testing: [MCP](../integrations/mcp.md) |
| Account sign-in for providers other than OpenAI | Not offered by those providers for third-party apps: [AI providers](../integrations/ai-providers.md#account-sign-in) |
| RWS AppStore signing | The plug-in is a third-party plug-in |
