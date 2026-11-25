# Test strategy

Fidelis is tested at four levels. Each level is named consistently across the documentation so that a reader can tell **how** something was verified.

| Level | What it proves | Where | Runs in CI-like conditions |
|---|---|---|---|
| **Automated (TypeScript)** | QA rules, parsers, services, AI request building, reports, bridge client against fakes | `tests/*.test.ts`, `npm test` | yes, no Trados needed |
| **Automated (plug-in)** | Plug-in logic against Trados' **own** assemblies: segment editing, file edit verification, backups, file access, AI gateway, ChatGPT sign-in against a local stand-in server, log writer | `plugin/Studio2024/Martell.TradosPlugin.Tests`, `npm run plugin:test` | needs Trados Studio 2024 installed (not running) |
| **Harness** | The built plug-in UI end to end in a simulated Trados host (Electron, installed separately) that answers the bridge like `HostBridge.cs`, on copies of real projects, with fake AI providers | development machine only, **not in the repository** | no |
| **Trados** | Real Trados Studio 2024 session | manual, evidence from the plug-in's diagnostic log | no |

**Mocked** tests (all AI providers, ChatGPT sign-in) use fake answers built from the providers' documentation or a local server; they prove Fidelis's side of the protocol, not the provider's behaviour.

## Automated tests (TypeScript)

`npm test` bundles each `tests/*.test.ts` with rolldown and runs it with `node --test`. 15 files, 132 tests (0.18.0).

| File | Covers |
|---|---|
| `segmentChecks.test.ts` | Every per-segment rule; multilingual regressions |
| `whitespace.test.ts` | Space tags, languages without word spaces, French, Korean, Arabic/Hebrew, mixed scripts. One test reads a local Khmer reference project and is skipped when it is absent |
| `markets.test.ts` | 59 markets resolve; separators, scripts, punctuation, capitals |
| `terminology.test.ts` | Term presence, termbase findings, termbase failure reported as not run |
| `catalog.test.ts` | Catalog and implementations agree; no check reported as passed without running |
| `recheck.test.ts` | Re-check after edits keeps ids, review states and notes |
| `corrections.test.ts` | Corrected-in-QA bookkeeping |
| `segmentEditing.test.ts` | Tag markers, refusal reasons |
| `segmentText.test.ts` | Whitespace marks only where the highlight is a spacing issue |
| `themes.test.ts` | WCAG AA contrast of all 18 themes: text on every surface, status and tag colors on their tints, primary buttons, highlights, selected rows |
| `trados.test.ts` | Bridge client: time-outs, errors, events, project list, Editor vs file, edits, bulk status, batch events, engine refuses to run while Trados does not answer |
| `reports.test.ts` | Excel, CSV, HTML content, filters, formula injection |
| `ai.test.ts` | AI service: validation, retries, budgets, cancellation, Fix with AI |
| `aiProviders.test.ts` | Nine providers: request shapes, model lists, reasoning, errors, regions |
| `aiAccount.test.ts` | Account (ChatGPT) flow on the page side, fallback |
| `diagnostics.test.ts` | Redaction, filters, exports, error references |
| `desktopLog.test.ts` | Desktop log writer |

## Automated tests (plug-in)

`npm run plugin:test` builds `Martell.TradosPlugin.Tests` (it links the plug-in's source files) and runs `SegmentContentTests.Run()` in **32-bit** Windows PowerShell, because Trados is 32-bit and its assemblies are loaded from the installation. 56 tests (0.18.0):

| File | Covers |
|---|---|
| `SegmentContentTests.cs` | Slot texts, signatures, tag-preserving edits on Trados' bilingual object model |
| `BilingualFilesTests.cs` | Write → verify → back up → replace; refusal cases; backup pruning (newest 20) |
| `FileAccessTests.cs` | Allowed roots, path traversal |
| `AiGatewayTests.cs` | Origins and look-alikes, key headers, Coding Plan key refusal, time limit and cancel (test HTTP handler, no network) |
| `ChatGptAccountTests.cs` | PKCE, state, ID token validation, refresh, revoke, cancel while waiting, `error_description` (local stand-in server) |
| `LogTests.cs` | Writer, rotation, retention, fallback folders, redaction, settings |

While the tests run, the diagnostic log is redirected to a temporary folder; the user's real log is never written (fixed in 0.18.0).

## End-to-end harness

The harness (`sim-trados2.cjs`) starts the **built** plug-in UI in Electron (installed separately; Fidelis itself no longer uses it) and implements the 35 bridge methods the way `HostBridge.cs` does, on copies of real Trados projects. It drives the UI like a user and checks the result: 158 checks in 20 groups (start-up and project sync, resources, QA runs, file and Editor editing, connection loss, batch tasks, termbase, reports, UI layout, status changes, AI with fake providers, ChatGPT flow with a fake OpenAI, providers, diagnostics, profiles). The last check verifies, with SHA-256, that every project copy is unchanged except for the files the test edited on purpose.

**Limitation:** the harness and its project copies are **not in the repository** because the copies contain client content. It is therefore not reproducible from the repository. Recommendation: rebuild it on synthetic projects and commit it (see [Release readiness](../audit/release-readiness.md)).

## Real Trados verification

Done by the user in Trados Studio 2024 18.1.4.6694 on real projects, observed through the diagnostic log (entries quoted without client content):

| What | Evidence |
|---|---|
| Start-up, bridge, view | *Starting WebView2*, *Bridge started*, *Fidelis view initialized* (7 starts) |
| Project list and project loading | `listProjects` (36), `getProject` (15) |
| QA runs | Run #3 and #4 on one project (34 files, 502 segments, 33 checks, 0 failed checks, 0 unreadable files, about 2 min); run #1 on another (33 files, 220 segments, 63 s) |
| Closed-file edits | 2 × *editFile: 1 segment(s) written · previous version kept in the backups folder* |
| AI with an OpenAI API key | Request reached `api.openai.com`; OpenAI answered HTTP 429 *no credits remaining*; Fidelis reported *AI review not run* with the reason and did not retry |
| ChatGPT sign-in | 2 attempts timed out after 5 minutes (before 0.18.0's cancel and stage logging) |
| Logs screen | *Logs cleared from Settings* |
| Termbase check on GroupShare | Earlier version (before 0.17): the user's screenshot showed termbase findings from a GroupShare termbase; not re-checked on 0.18.0 |

Not observed in real Trados: edits into an open Editor document, *Save document*, batch tasks, reports, a successful AI review, ChatGPT sign-in.

## Accuracy probes

During the 0.18 audit, two probes ran the real check functions on hand-written multilingual cases (scratch scripts, not committed):

- **False positives:** 35 correct translations in 22 target locales. Before the fixes: 8 findings; after: 2, both correct (*Translation identical to source* on deliberately identical brand strings).
- **False negatives:** 18 seeded errors (changed and missing numbers, French spacing, symbols, repeated words, placeholders, tags, double spaces, Spanish ¿, identical text, mojibake, number format, acronyms). All 18 caught.

The four false-positive patterns found became regression tests in `tests/segmentChecks.test.ts`.

## Performance benchmark

A scratch benchmark runs `LocalQaEngine` with the default profile on synthetic French files (no Trados, no AI, no file I/O). Results are in [Test results](test-results.md#performance).

## What a release needs

1. `npm test` and `npm run plugin:test` pass.
2. `npm run plugin:build` succeeds.
3. A manual check in real Trados on a copy of a project: start, QA run, an edit to a closed file, an edit to an open document with *Save document*, a report, the log screen.
4. For AI: a real key per provider that will be used, on approved test content.
