# Test results (0.18.0)

All results below were produced on 2026-10-19 on the development PC (Windows 11 Pro 10.0.26200, Node.js 24.15.0, Trados Studio 2024 18.1.4.6694 installed, Visual Studio Build Tools / MSBuild), from the code of this release. Nothing here is estimated.

## Summary

| Suite | Command | Result |
|---|---|---|
| TypeScript typecheck | `npm run typecheck` | 0 errors |
| Unit and integration tests | `npm test` | **132 / 132 passed**, 0 skipped, about 4.5 s |
| Plug-in tests (Trados assemblies, 32-bit) | `npm run plugin:test` | **56 / 56 passed** |
| Plug-in build | `npm run plugin:build` | `release\Martell.sdlplugin`, 1,206,795 bytes |
| End-to-end harness (simulated Trados host) | not in the repository | see [Harness](#harness) |
| Dependency audit | `npm audit` | 0 vulnerabilities |
| Accuracy probe: false positives | scratch script | 2 findings on 35 correct translations (both true positives) |
| Accuracy probe: false negatives | scratch script | 18 / 18 seeded errors caught |

## Harness

158 checks in 20 groups on the built 0.18.0 UI:

| Group | Area | Checks |
|---|---|---|
| A | Start-up, project sync with Trados | 6 |
| F | Resources table, file selection | 9 |
| C | QA runs and corrections | 10 |
| G | Files not open in the Editor | 4 |
| W | Layout of notes and warnings | 2 |
| B | Editor documents: live reading, edits, Save document | 8 |
| D | Changes made in Trados, outdated edits refused | 4 |
| H | Batch tasks | 4 |
| T | Termbase and translation filters | 6 |
| R | Reports, re-check after edits | 14 |
| U | Navigation-pane sidebar, inspector editing | 5 |
| S | Segment status | 8 |
| DR | Drafts of unapplied edits | 3 |
| E | Connection loss | 7 |
| P | QA profiles | 3 |
| L | Diagnostic log | 13 |
| AI | AI review and Fix with AI (fake provider) | 20 |
| CG | ChatGPT sign-in and plan (fake OpenAI) | 16 |
| PV | Providers (fake answers) | 15 |
| Z | Project copies unchanged except intended edits (SHA-256, 337 files) | 1 |

Before the warnings removal: 158 / 158 passed (log of 2026-10-19 04:09). After the removal, checks D1 and W2 (which looked for the removed *changed in Trados after run* warning) were changed to verify that the warning is gone; the result of the re-run is recorded in the [product audit](../audit/product-audit.md#regression).

## QA engine accuracy

| Probe | Before fixes | After fixes |
|---|---|---|
| Correct translations flagged (35 cases, 22 target locales) | 8 | 2 (both *Translation identical to source* on deliberately identical brand strings: correct) |
| Seeded errors missed (18 cases) | 0 | 0 |

False positives fixed (with regression tests): French `%` of placeholders (`%d`, `%1$s`) required a space; full-width `％ ＋` counted as different symbols; German `die die` / Dutch `dat dat` reported as repeated words; Swiss `1’299.00` read as two numbers.

## Performance

**Engine benchmark** (`LocalQaEngine`, default profile, synthetic en-US → fr-FR files with 250 segments each, no file I/O, no termbase, no AI; Node 24.15.0):

| Files | Segments | Findings | Time | Segments per second | Heap growth |
|---|---|---|---|---|---|
| 20 | 5,000 | 3,124 | 1.18 s | 4,254 | 6 MB |
| 200 | 50,000 | 31,250 | 7.70 s | 6,495 | 66 MB |
| 400 | 100,000 | 62,500 | 19.63 s | 5,094 | 93 MB |

The time includes the minimum display time of 60 ms per step (lowered from 160 ms in 0.18.0, about 1.5 s less per run).

**Real Trados runs** (diagnostic log; whole run including file reading through the bridge and termbase search):

| Run | Files | Segments | Duration |
|---|---|---|---|
| Project A, run #3 | 34 | 502 | 120 s |
| Project A, run #4 (with a failed AI step) | 34 | 502 | 124 s |
| Project B, run #1 | 33 | 220 | 63 s |

The rule-based checks take well under a second for these sizes (see the benchmark), so almost all of the real run time is spent outside the checks: reading the files through the bridge and, on these projects, searching a GroupShare termbase (one server request per distinct source text). The split was not measured per stage. See PERF-01 in the [defect register](../audit/defect-register.md).

**Sizes:** UI bundle `app.js` 865,532 bytes (259,660 gzip), `app.css` 94,600 bytes; plug-in DLL 150,016 bytes; package 1,206,795 bytes.

## Not tested

- Any AI provider with a working paid key (OpenAI's path reached the provider; the account had no credit).
- Sign in with ChatGPT with a real account (two time-outs).
- Batch tasks, open-document edits and reports in a real Trados session; the termbase check on 0.18.0 (it worked on GroupShare in an earlier version).
- Trados Studio versions other than 18.1.4.6694.
- Windows 10, high-DPI and multi-monitor setups.
- Screen readers.

## 0.21.0 production readiness audit (2026-11-11)

| Suite | Command | Result |
|---|---|---|
| TypeScript typecheck | `npm run typecheck` | 0 errors |
| Unit and integration tests | `npm test` | **323 / 323 passed** |
| Plug-in tests (Trados assemblies, 32-bit) | `npm run plugin:test` | **99 / 99 passed** (TM search, update, conflict, alternative, fields, export, browse, filters, delete, read-only, cancel, duplicates, backup on temporary TMs) |
| Plug-in build and install | `npm run plugin:build`, `npm run plugin:install` | `release\Fidelis.sdlplugin`, 3,316,956 bytes, SHA-256 of the installed package `bf4f0748422cfc6719fda6b55af9722ba44e8a4e5b2bda9d07d3e494fd732c1e`; Trados asked *Unsigned Trados Studio Plug-in Found*, then loaded plug-in 0.21.0.0 (181 projects, TMs per pair in 3.8 s, a 100-entry GroupShare TM page in 1.7 s, no log error) |
| Package contents | unpacked and read | Manifest *Fidelis* 0.21.0.0, Trados Studio 18.0 to 18.9; assembly 0.21.0.0, strong-named (token `42711a9ca372ea4a`); 28 referenced assemblies, all public Trados, WebView2 or .NET assemblies (none of Trados' internal `…Impl` assemblies, DEF-68) |
| Dependency audit | `npm audit` | 0 vulnerabilities |

**Engine benchmark** (all 28 segment checks with default options and the two project-wide consistency checks; synthetic en-GB segments with tags, placeholders and numbers into de-DE, fr-FR, pl-PL, ja-JP, ar-SA and zh-CN; Node 24.15.0): 50,000 segments, segment checks 6.9 s, consistency checks 0.7 s, heap 114 MB. Slowest checks: length deviation 1.4 s, missing numbers 1.2 s.

**Sizes:** `app.js` 1,661,441 bytes (464,312 gzip), `app.css` 149,337 bytes, plug-in DLL 294,912 bytes.

**Live sessions, read-only:** Trados Studio 18.1.4.6694 with the 0.21.0 code installed before the last two fixes (DEF-73, DEF-74), `npm run trados:debug`; client projects and TMs (names not recorded). No edit, save, delete, status change or batch task in a real project, TM or termbase.

- **Multilingual project, 19 target languages** (sk, lt, ro, pl, da, fi, cs, nl, sv, hu, hr, lv, et, sl, fr, it, es, de, nb): 27 files, 4,085 segments read through the bridge in 20.7 s (slowest file 1.25 s); every language's text with its diacritics intact. Its TMs listed per language pair in 7.8 s: each pair has its own TM; the project TMs without that pair are shown as unavailable with the reason (UX-14).
- **Multilingual project, 4 target languages:** the four files kept apart by language (13 segments each, French, Portuguese and Spanish accents intact); TMs per pair in 4.6 s; the pair without a TM shows none.
- **GroupShare TM of 147,644 entries:** browse 5 pages of 100 entries, all distinct, about 2 s a page; a text filter gave 999 entries, the same count as the filtered TMX export; export of 50,835 entries in 30 s, a filtered export, *Cancel*, and refusal to overwrite an existing file; search capped at 99 results (DEF-69); duplicate scan 113 duplicate entries (50 groups) in 30 s, cancelled in 0.5 s; backup of 5 entries to a scratch folder verified and re-imported 5 / 5; the delete dialog opened and cancelled.

**Not tested in this audit:** TM writes on real or GroupShare TMs (VER-06); installation for all users through Company Portal (VER-07); OpenAI's sign-in page after DEF-72; closing Trados during a TM operation (DEF-73 is covered by a plug-in test only); AI review (VER-01); Trados versions other than 18.1.4.6694, Windows 10, high-DPI, screen readers.

## 0.20.2 audit (2026-10-25)

| Suite | Command | Result |
|---|---|---|
| TypeScript typecheck | `npx tsc -b` | 0 errors |
| Unit and integration tests | `npm test` | **213 / 213 passed** |
| Plug-in tests (Trados assemblies) | `npm run plugin:test` | **59 / 59 passed** |
| Plug-in build | `npm run plugin:build` | `release\Martell.sdlplugin`, 2,221,045 bytes, manifest 0.20.2.0 |
| Dependency audit | `npm audit` | 0 vulnerabilities |

**Browser preview (local reference copy, read-only):** every screen in five themes at 1024 px, and at 1440 and 800 px: no cut text, no page-level sideways scrolling. Text contrast in all 18 themes: every text token at least 4.5:1; the current related-segment chip and the full-cell segment numbers were below and were fixed (UX-12). Full-cell dialog: split cells (7 and 3 segments) and a single-segment cell, the selected segment highlighted and scrolled into view, `Alt+↑` / `Alt+↓` from the moment it opens, maximized, 640 px (source and translation one above the other), 1100 px (side by side), no sideways scrolling inside.

**Live sessions, read-only:** Trados Studio 18.1.4.6694, plug-in 0.20.2.0 (`npm run trados:debug`), a client project (34 files, 203 segments, GroupShare TM and termbase; names not recorded). No edit, save, status change or batch task.

- **QA run:** 57 findings in 88.6 s before the search change (termbase 63.8 s, TM 22.3 s); after it, 57 findings in 52.0 s (termbase 35.5 s, TM 14.5 s, reading 0.7 s, every rule check under 0.3 s); every input file unchanged after both runs. The run searched 167 distinct texts once for the language pair. A direct test of the same 167 texts through the bridge in the same hour: termbase 21.8 s (3 requests at a time), TM 9.0 s: the server's answer time varies.
- **Projects:** 42 projects listed; the project's TM shows *Used by QA: Yes* and the new legend.
- **Translation:** the TM panel shows the 100% match a *TM target inconsistency* was found with; empty panels show the hint; *View full cell* beside the segment box (disabled with its reason until a segment is selected); the dialog for a cell (sheet, row 8, D8 → E8, the six workbook columns with their values), `Alt+↓` to the next segment (row 12, *2 of 2 in this cell*), `Esc` back to the button.
- **Reports:** Excel (57 rows: 45 errors, 12 warnings, the summary matching), CSV (UTF-8 with BOM, 58 lines), PDF (opens, valid). Saved to a scratch folder: the report folder in the user's settings (a D: drive path) does not exist, which Fidelis reports with a clear message.
- **AI gateway:** a request to an origin outside the provider's list was refused; a request for a provider without a stored key was refused. These probes left ERROR entries in the diagnostic log of that day. No AI review was run (VER-01).
- **Diagnostics:** the log viewer shows the day's entries, the probes' refusals among them.

## 0.20.2 (2026-10-24)

| Suite | Command | Result |
|---|---|---|
| TypeScript typecheck | `npx tsc -b` | 0 errors |
| Unit and integration tests | `npm test` | **206 / 206 passed** |
| Plug-in tests (Trados assemblies) | `npm run plugin:test` | **59 / 59 passed** |
| Plug-in build | `npm run plugin:build` | `release\Martell.sdlplugin`, about 2.2 MB, manifest 0.20.2.0 |
| Dependency audit | `npm audit` | 0 vulnerabilities |

**Real-data regression, read-only:** every segment check (all switched on) and both consistency checks over local copies of ten client projects (km-KH, fr-FR, it-IT, ko-KR, si-LK, nl-NL, fil-PH, zh-TW, vi-VN, zu-ZA; files and names not recorded), before and after, each finding that disappeared read and confirmed to be a false positive. Examples of counts before → after: it-IT initial capitals 21 → 2, nl-NL uppercase words 35 → 1, nl-NL untranslated words 38 → 1, ko-KR changed numbers 58 → 7, zh-TW symbols 6 → 0, zh-TW same translation for different sources 16 → 6, zu-ZA brackets 12 → 2. Kept as true positives: missing emoji tags, missing `{0}`, a normal space before `!` in French, end punctuation the translation drops or changes, English left in Sinhala, double spaces after a dash. Two counts rose (ko-KR 8 → 9, nl-NL 40 → 44 missing numbers): a number the source has twice and the translation once, hidden before when glued to a letter (`2D`, `iPhone 17`).

**Full Excel cell, read-only:** `getExcelCell` on every paragraph of the ten reference projects through the app's own services (3,503 cells): every cell found on the sheet Trados recorded, every segment's text at its recorded place in its cell (0 misplaced), 0 false *workbook changed* (Trados' split and renumbered markup tags compared without markup), the 105 cells of files without their source workbook reported as not available. Browser preview: the dialog for a three-segment cell (segment 3 highlighted in both cells, workbook text, columns with headers and values, settings), *Next* to a 15-segment cell with line breaks (segment 15 scrolled into view), `Alt+↑` back, *Maximize* and *Restore*, drag-resize to 701 × 445 kept after closing and reopening, a re-read after a save signal keeping the scroll position (150 px), `Esc` returning focus to the button, `R` doing nothing while the dialog is open. Not done: a check at a narrow window (the preview pane stopped drawing) and inside Trados.

**Browser preview (local reference copy, read-only engine):** a consistency finding's *Related segments* with this segment first and *Same* / *Different* chips; a click on another occurrence cleared the hiding filters with a notice and selected it; in the *Open* filter a segment whose finding became *Reviewed* stayed listed and selected until another segment was selected, then left the list (the status was set back afterwards); emoji tags shown as tag chips named *🎁 (U+1F381)*. Not done: an install into Trados (Trados was running) and a live session.

## 0.20.1 audit (2026-10-23)

| Suite | Command | Result |
|---|---|---|
| TypeScript typecheck | `npx tsc -b` | 0 errors |
| Unit and integration tests | `npm test` | **188 / 188 passed** |
| Plug-in tests (Trados assemblies) | `npm run plugin:test` | **59 / 59 passed** |
| Plug-in build | `npm run plugin:build` | `release\Martell.sdlplugin`, about 2.2 MB |
| Dependency audit | `npm audit` | 0 vulnerabilities |
| Documentation | `npm run docs:pdf` | 5 PDFs, all links and anchors resolved |

**Browser preview (demo data):** every screen at 1440 × 900 (Sepia) and 1100 × 800 (Fidelis Dark): no page-level sideways scrolling; the Projects *Files* table fixed (UX-09). Checked by hand: one row per segment with category chips and combined highlights; category and segment-list filters (`1, 4, 7, 10-80`); the shared TM/termbase resize line (drag, keys, limits, kept after reload); edit and save keeping scroll, selection and filters and marking the segment *Reviewed*; *Apply to editor* opening *Edit translation*; *Target differs* with both translations side by side.

**Live session, read-only:** Trados Studio 18.1.4.6694, plug-in 0.20.1.0 (started with `npm run trados:debug`), a client project (13 files, GroupShare TM and termbase; names not recorded). QA run: 72 findings in 42.5 s (termbase 31.7 s, TM 9.4 s, reading and all rule checks under 1 s); every input file unchanged after the run (SHA-256, 26 inputs); *Files processed* and *Segments processed* counting during the termbase and TM steps. Translation: one row per segment, TM/termbase panels side by side with one resize line, *Exact 100%* and *Target matches* as separate labels, the segment filter `1, 3, 5-6` showing only those segments. QA Configuration without *Run QA Check*. No error logged by the session. Not done (read-only by instruction): edits, saves, status changes, batch tasks.

## 0.20.0 audit live session

Trados Studio 18.1.4.6694, plug-in 0.20.0.0 (installed 2026-10-23, started with `npm run trados:debug`), WebView2 155.0.4283.62, a client project (53 Bilingual Excel files, GroupShare TM and termbase; names not recorded here). Read-only by instruction: no edit, status change, save or batch task.

| Function | Result |
|---|---|
| Project list and loading | 5 projects; the project loaded with 53 target files and its GroupShare TM and termbase |
| QA run #3 | 53 files, 139 segments, 34 checks, 0 failed checks, 71 s; read-only check passed (`unchangedAfterRun`, 106 input files, SHA-256) |
| Stage durations (`stageMs`) | termbase 42.6 s, TM 26.5 s, reading 0.4 s, every rule stage under 0.2 s |
| GroupShare TM (panel and TM check) | Panel: 94 % match from the GroupShare TM with user, date and use count; TM check ran without error |
| GroupShare termbase | Single terms found (a brand name, "Coupon", "Free Shipping"); terms inside sentences not found: DEF-17, fixed and re-checked in the second session |
| Tag check | 206 false *Tag changed* findings on line breaks: DEF-18, fixed and re-checked in the second session |
| Reports | Excel (Summary, Files, Issues) and PDF (A4 landscape) saved in the report folder |
| Diagnostics | Components available, log writable, no last error |
| AI | Key status for all providers; OpenAI and Google keys list models (127, 50); a look-alike host is refused; Google Gemini answered a synthetic JSON request; OpenAI: no credit |
| Automated | `npm test` 179/179, `npm run plugin:test` 58/58, typecheck clean, accuracy probe 0 false positives (23 clean pairs, 18 languages), 0 missed (8 seeded errors) |

### Second session (same day, fixed build)

Plug-in 0.20.0.0 with the fixes above, named *Fidelis* (view and sidebar titles), on a second client project (29 Bilingual Excel files, GroupShare TM and termbase). Read-only.

| Function | Result |
|---|---|
| Termbase recognition in sentences (DEF-17) | "Use this coupon at checkout today" → *checkout*, *coupon*; "Enjoy free shipping on every order…" → *free shipping*, *shipping*, *order* (before the fix: none) |
| QA run | 29 files, 171 segments, 34 checks, read-only check passed; 0 whitespace-tag findings (DEF-18); termbase check 23 findings (before the fix it could find none) |
| Termbase findings checked | 20 of 23 correct (approved term absent); 3 false, caused by zero-width spaces in the Khmer translation: DEF-26, fixed after the session (re-evaluated with the new rule: term found) |
| Termbase panel | 6 terms recognised in a sentence, with *Used* / *Not in the translation* |
| TM panel | Match shown; the MT provider listed as *not searched* on every lookup (DEF-27) and a *Context match* label (DEF-28): fixed after the session |
| TM threshold field (UX-08) | Value shown, 61 px for the digits (was 12 px) |
| Sign in with ChatGPT (DEF-25) | Not retried in this session |
| Automated | `npm test` 180/180, `npm run plugin:test` 59/59 |
