# Product audit — Fidelis

## 0.21.0 production readiness audit (2026-11-11)

| | |
|---|---|
| Version audited | 0.21.0 (Translation Memories: search, editing, browse with complete paging, export, cleanup and deletion) |
| Environment | Windows 11 Pro 10.0.26200, Trados Studio 2024 18.1.4.6694, Node.js 24.15.0 |
| Method | Code review (TM management and bridge, shutdown, security and data handling, packaging); package check; engine benchmark (50,000 segments, 6 languages); read-only live sessions in Trados on a 19-language and a 4-language project and a GroupShare TM of 147,644 entries. Nothing edited, saved or deleted in real data (instruction); TM writes on temporary TMs only |
| Found and fixed | DEF-68 to DEF-74 (1 Critical: DEF-68, plug-in refused by Trados; 2 High: DEF-69, DEF-70); see the [defect register](defect-register.md#fixed-in-0210-and-its-production-readiness-audit-2026-11-11) |
| Tests | `npm test` 323/323, `npm run plugin:test` 99/99, `npm audit` 0 vulnerabilities |
| Not verified | TM writes on a real or GroupShare TM (VER-06), all-users / Company Portal install (VER-07), AI review (VER-01), ChatGPT sign-in (DEF-03) |
| Assessment | **CONDITIONALLY READY** (see [Release readiness](release-readiness.md)) |

## 0.20.2 audit (2026-10-25)

| | |
|---|---|
| Version audited | 0.20.2 (from 0.20.1 `83d1076`) |
| Environment | Windows 11 Pro 10.0.26200, Trados Studio 2024 18.1.4.6694, Node.js 24.15.0 |
| Method | Code review (bridge and time limits, termbase and TM search, AI providers, Projects resources, Translation panels, full-cell dialog); browser-preview pass of every screen in five themes at 1024 px (and at 1440 and 800 px) and a contrast check in all 18 themes; read-only live sessions in Trados on a client project (QA runs, Projects, Translation, full-cell dialog, reports, AI gateway, diagnostics) |
| Found and fixed | PERF-01 (part: one search per language pair, three termbase requests at a time; run 88.6 → 52.0 s), DEF-39 to DEF-41, UX-11 to UX-13; see the [defect register](defect-register.md#fixed-in-the-0202-audit-2026-10-25) |
| Tests | `npm test` 213/213, `npm run plugin:test` 59/59, `npm audit` 0 vulnerabilities, PDFs rebuilt |
| Not verified | Edits, saves, status changes and batch tasks in real Trados (read-only by instruction), AI review (VER-01), ChatGPT sign-in (DEF-03) |
| Assessment | **CONDITIONALLY READY** (see [Release readiness](release-readiness.md)) |

## 0.20.1 audit (2026-10-23)

| | |
|---|---|
| Version audited | 0.20.1 (from 0.20.0 `d7f9180`) |
| Environment | Windows 11 Pro 10.0.26200, Trados Studio 2024 18.1.4.6694, WebView2 155.0.4283.62, Node.js 24.15.0 |
| Method | Code review of every change since 0.20.0 (findings table, re-check, review marks, TM target check, filters, panels); security sweep (logging, HTML injection, URLs, client data in tests and docs); browser-preview pass of every screen in two themes at 1440 and 1100 px; read-only live session in Trados on a client project with GroupShare resources |
| Found and fixed | DEF-29 to DEF-38, UX-09, UX-10 (1 High: DEF-29, findings writes racing the re-check saves); see the [defect register](defect-register.md#fixed-in-0201-2026-10-23) |
| Tests | `npm test` 188/188, `npm run plugin:test` 59/59, `npm audit` 0 vulnerabilities, PDFs rebuilt with all links checked |
| Not verified | Edits, saves and status changes in real Trados (read-only by instruction), AI review, ChatGPT sign-in completion (DEF-25) |

## 0.20.0 audit (2026-10-23)

| | |
|---|---|
| Version audited | 0.20.0 (from 0.19.9 `35f5578`) |
| Environment | Windows 11 Pro 10.0.26200, Trados Studio 2024 18.1.4.6694, WebView2 155.0.4283.62, Node.js 24.15.0 |
| Method | Code review (bridge, AI gateway, ChatGPT sign-in, termbase and TM access, reports, logging, WebView2 host); stricter compiler checks; dependency audit; accuracy probe in 18 languages; browser-preview pass of every screen at 1440, 1024 and 760 px; two read-only live sessions in Trados on client projects with GroupShare resources |
| Found and fixed | 12 defects, DEF-17 to DEF-28 (2 High: DEF-17 termbase terms in sentences, DEF-25 ChatGPT `invalid_grant`), plus UX-05, UX-08, PERF-01 timing, TEST-01; see the [defect register](defect-register.md#fixed-in-the-0200-audit-2026-10-23) |
| Tests | `npm test` 180/180, `npm run plugin:test` 59/59, 0 C# warnings, `npm audit` 0 vulnerabilities, PDFs rebuilt with all links checked |
| Not verified | Open-document edit and save, batch tasks (read-only sessions), AI review, ChatGPT sign-in after the fix |
| Assessment | **CONDITIONALLY READY** (see [Release readiness](release-readiness.md)) |

The sections below are the 0.18.0 audit.

## 0.18.0 audit

| | |
|---|---|
| Product | Fidelis, quality-assurance plug-in for Trados Studio 2024 |
| Version audited | 0.18.0 (branch `audit-0.18`, from 0.17.1 `9295177`) |
| Date | 2026-10-18 to 2026-10-19 |
| Environment | Windows 11 Pro 10.0.26200, Trados Studio 2024 18.1.4.6694, Node.js 24.15.0 |
| Assessment | **CONDITIONALLY READY** at the time |

## Dashboard

| Measure | Value |
|---|---|
| Code | 140 TypeScript files (26,753 lines), 13 C# files (4,432 lines), 6,011 lines of CSS, 845 lines of Electron code |
| Tests | 132 TypeScript tests (2,173 lines), 56 plug-in tests (1,575 lines), 158 harness checks |
| Test results | 132/132, 56/56, 158/158 passed |
| Features inventoried | 49 implemented ([feature inventory](../features/feature-inventory.md)), 6 not implemented by design |
| Features observed in real Trados | 12 (project list and loading, selection sync, resources, QA runs, Trados QA settings, termbase check on GroupShare (earlier version), closed-file edits, content approval, logging, log screen; AI request path up to the provider's answer) |
| QA checks | 37 (28 per segment, 4 across segments, 5 AI) + custom and Trados rules |
| Bridge methods | 35 |
| Defects fixed in the audit | 15 (DEF-01, DEF-02, DEF-04 to DEF-16) |
| Open items | 6 (1 High defect, 1 High verification gap, 3 Medium, 1 Info) |
| Security | `npm audit` 0 vulnerabilities; no Critical or High security finding |
| Documentation | 39 Markdown pages, 8 architecture diagrams, 11 screenshots, 4 PDFs |

## Method

1. Feature inventory from the code (screens, store actions, services, bridge methods, catalog).
2. Journeys A–G walked through in the harness and, where possible, read back from the real Trados log ([feature verification](feature-verification.md)).
3. Code review of every write path, credential path and bridge method.
4. Accuracy probes on the QA rules (35 correct translations in 22 locales, 18 seeded errors).
5. Benchmark of the QA engine (5,000 to 100,000 segments).
6. Security review (data flows, WebView2/Electron settings, file access, credentials, logs, dependencies).
7. Fixes with regression tests; full regression after the last change.

Nothing was tested on production projects. The harness used copies; QA is read-only and its last check verified the copies with SHA-256.

## Feature matrix (summary)

| Area | Implemented | Trados | Automated | Harness | Unverified |
|---|---|---|---|---|---|
| Projects and files | 7 | 4 | 3 | 5 | 0 |
| QA | 12 | 3 | 9 | 5 | 0 |
| Results and review | 7 | 0 | 2 | 7 | 0 |
| Editing and Trados actions | 7 | 1 | 5 | 5 | 0 (open documents and batch tasks not observed live) |
| AI | 8 | 2 (partial) | 4 + 3 mocked | 3 | 2 (live inference, ChatGPT sign-in) |
| Reports, diagnostics, settings | 8 | 2 | 3 | 6 | 0 |
| **Total** | **49** | **12** | **26 + 3 mocked** | **31** | **2** |

A feature can have several levels; the columns count features per level.

Full table with IDs: [feature inventory](../features/feature-inventory.md).

## Defects

15 fixed, 6 open, 5 accepted. Full list: [defect register](defect-register.md).

| Severity | Fixed | Open |
|---|---|---|
| Critical | 0 | 0 |
| High | 0 | 2 (DEF-03 ChatGPT sign-in; VER-01 no live AI verification) |
| Medium | 7 | 3 (VER-02 harness not in repo; VER-03 functions not observed in Trados; PERF-01 run time in Trados) |
| Low | 8 | 0 |
| Info | 0 | 1 (SEC-07 signing) |

## AI compatibility

| Provider | Implemented | Mocked tests | Harness | Live |
|---|---|---|---|---|
| OpenAI (API key) | yes | yes | yes | path reached the provider; answer *no credits* handled correctly; no successful review |
| OpenAI (Sign in with ChatGPT) | yes | yes (local stand-in) | yes (fake OpenAI) | **unverified**: 2 time-outs (DEF-03) |
| Google Gemini | yes | yes | — | unverified |
| Anthropic Claude | yes | yes | yes | unverified |
| xAI Grok | yes | yes | yes | unverified (route checked) |
| Alibaba Qwen | yes | yes | yes | unverified (route checked) |
| DeepSeek | yes | yes | yes | unverified (route checked) |
| Moonshot Kimi | yes | yes | yes | unverified (route checked) |
| Azure OpenAI, custom | yes | yes | — | unverified |

## UI/UX findings

Observed on the real UI at 1440 × 900 (demo mode) and in the user's screenshots from Trados.

| ID | Finding | Severity | Status |
|---|---|---|---|
| UX-01 | Redundant warnings on QA Results and Projects | Low | **Fixed** (DEF-14, user request) |
| UX-02 | Long file names overflowed table cells | Low | **Fixed** (DEF-10) |
| UX-03 | *About* showed the UI build version | Low | **Fixed** (DEF-11) |
| UX-04 | Demo mode listed two implemented AI functions as *Planned* and used older names | Low | **Fixed** (DEF-16): demo mode now reuses the live list, marked *Preview* |
| UX-05 | A finished run is announced twice (sidebar card and toast); the toast covers the last visible table row for a few seconds | Low | Open |
| UX-06 | KPI tile sub-labels are cut with an ellipsis at 1440 px (*215 open · 0 review…*) | Low | Open |
| UX-07 | The project path in the Projects header wraps at arbitrary characters over three lines | Low | Open |
| UX-08 | In demo mode the Translation view shows an error state (*Could not read the segments*) instead of an explanation | Low | Open (demo only) |
| UX-09 | With the details panel open at 1440 px, the findings table needs horizontal scrolling to see the *Issue* column | Info | Accepted (documented; panel width adjustable) |

Earlier in this release cycle (0.17.1) the AI settings were unified into one card and *AI functions* / *Data sent* placed side by side at the user's request.

## Performance

| Measure | Result |
|---|---|
| Engine, 50,000 segments, default profile | 7.7 s (6,495 segments/s), heap +66 MB |
| Engine, 100,000 segments | 19.6 s, heap +93 MB |
| Real Trados runs | 220 segments in 63 s; 502 segments in 120–124 s (PERF-01) |
| UI bundle | 865,532 bytes (259,660 gzip) |
| Plug-in package | 1,206,795 bytes |

Details: [test results](../testing/test-results.md#performance).

## Build and packaging

| Step | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm run plugin:build` | OK, `release\Martell.sdlplugin` 0.18.0 |
| Version consistency | `package.json`, `package-lock.json`, `.csproj`, manifest: 0.18.0 |
| Install guard | Implemented (DEF-12); not exercised against a running Trados |
| Installation in the user's Trados | **Not done** (not authorised in this audit) |

## Regression

Final run after the last code change (2026-10-19):

| Suite | Result |
|---|---|
| `npm test` | 132 / 132 |
| `npm run plugin:test` | 56 / 56 |
| Harness on the built 0.18.0 UI | 158 / 158 (D1 and W2 now verify that the removed warnings are gone) |

## GitHub hygiene

| Item | State |
|---|---|
| Branch | `audit-0.18`, local only; nothing pushed, no tag, no release |
| Commits | `b1907cc` (audit fixes) and the documentation/release commit |
| Ignored | `node_modules/`, `dist/`, `release/`, build output, local client data folders, `AUDIT-*.md`, `DIAGNOSTICS-*.md`, `.claude/` |
| Client data in git | none found (screenshots are demo data; docs use synthetic examples) |
| Root clutter | `AI-CONNECTIONS-0.16.0.md` and `AI-PROVIDERS-0.17.0.md` moved to `docs/audit/history/` |

## Assessment

**CONDITIONALLY READY.** The rule-based QA, results review, closed-file editing and logging work in real Trados with no open Critical or High defect in those areas. AI features and Sign in with ChatGPT are implemented and tested against mocks only. Conditions and recommendations: [Release readiness](release-readiness.md).
