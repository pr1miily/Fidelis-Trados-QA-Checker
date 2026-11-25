# Feature verification and traceability

Links each audited requirement to the code that implements it, the evidence that verifies it, and the documentation that describes it. Verification levels: **Trados**, **Automated**, **Harness**, **Mocked**, **Unverified** ([definitions](../index.md#conventions-used-in-these-documents)).

## 0.20.1 additions

| Feature | Code | Evidence | Level |
|---|---|---|---|
| One row per segment, all categories, combined highlights | `QaResultsScreen.tsx` (`SegmentRow`), `SegmentText.tsx` | `multipleFindings.test.ts`, `segmentText.test.ts`; preview; live (Translation, 72 findings) | Trados |
| Segment filter with lists (`1, 4, 10-80`) | `issueFilters.ts` (`parseSegmentQuery`) | `issueFilters.test.ts`; live `1, 3, 5-6` | Trados |
| Shared resize line of the TM and termbase panels | `ResourcePanels.tsx` (`HeightHandle`) | Preview (drag, keys, limits, reload); live (one line, two equal panels) | Trados |
| Saved edit marks the segment *Reviewed*, re-check, *New* findings | `appStore.ts` (`markReviewed`, `reviewSavedFindings`), `recheck.ts` | `recheck.test.ts`, `corrections.test.ts`; preview | Automated |
| Re-check of termbase and TM findings after an edit | `localQaEngine.ts` (`recheckSegments`) | `terminology.test.ts` | Automated |
| TM target check (*Target matches* / *Target differs*, side by side) | `translationMemory.ts` (`compareTmTarget`), `segmentText.ts` (`diffWords`) | `translationMemory.test.ts`; preview; live (*Exact 100%* and *Target matches*) | Trados |
| UI state kept after a save | `DataTable.tsx`, `ResourcePanels.tsx` | Preview (scroll position and selection kept) | Mocked |

## Audit journeys

| Journey | Steps checked | Code | Evidence | Result |
|---|---|---|---|---|
| A. Installation and start-up | build, package, install guard, view start, About version | `scripts/build-plugin.mjs`, `MartellViewController.cs`, `MartellHostControl.cs` | `npm run plugin:build` OK; Trados log: 7 starts; harness A | Pass (install guard not exercised against a running Trados) |
| B. Projects | list all projects, follow selection, load files, resources, warnings | `HostBridge.ListProjects/GetProject`, `TradosProjectReader.cs`, `localProjectService.ts` | Trados log (36 `listProjects`, 15 `getProject`); `trados.test.ts`; harness A, F | Pass |
| C. Translation editor | read Editor/file, edit with tags locked, refusals, backups, save document | `TradosDocuments.cs`, `BilingualFiles.cs`, `segmentEditing.ts` | Trados log (2 closed-file edits); plug-in tests; harness B, G, D, DR | Pass for closed files in Trados; open documents harness only |
| D. QA workflow | run, scope, stages, cancel, read-only verify, results, filters, review, ignore rules, re-check | `localQaEngine.ts`, `src/qa/*`, results screens | Trados log (3 runs, 0 failed checks); 132 TS tests; harness C, R, S, U | Pass |
| E. AI QA | settings, approval, review step, Fix with AI, errors, limits, providers | `aiService.ts`, `providers.ts`, `AiGateway.cs`, `ChatGptAccount.cs` | Mocked tests; harness AI, CG, PV; Trados: OpenAI 429 handled | Implemented; **live inference unverified**; ChatGPT sign-in **open (DEF-03)** |
| F. Diagnostics | log entries, references, redaction, screen, exports, fallback | `MartellLog.cs`, `src/services/diagnostics/*` | Trados log read; `diagnostics.test.ts`, `LogTests.cs`; harness L | Pass |
| G. Reporting | formats, contents, filters, save without overwrite, PDF | `reportFormatters.ts`, `HostBridge.SaveReport/PrintToPdf` | `reports.test.ts`; harness R | Pass (not observed in real Trados) |

## Requirement traceability

| Requirement (audit spec) | Implementation | Verification | Documentation |
|---|---|---|---|
| QA must be read-only | `ReadOnlyFileAccess.cs` (`FileAccess.Read`), SHA-256 verify stage | Harness Z (337 files unchanged); Trados runs report *unchanged* | [QA engine](../features/qa-engine.md#how-a-run-works), [Security](../security/security-and-privacy.md#file-access) |
| No fabricated findings; skipped checks not passed | `run.checks` filtered; *not run* notes | `catalog.test.ts`, `terminology.test.ts` (*never as passed*) | [QA engine](../features/qa-engine.md#how-a-run-works) |
| Rule accuracy across languages | `segmentChecks.ts`, `markets.ts` | 132 tests; probes 0/18 missed, 2/35 true-positive flags | [Rule reference](../features/qa-engine.md) |
| Edits keep tags and segmentation | `parseEditable`, `BilingualFiles.Verify` | `segmentEditing.test.ts`, `BilingualFilesTests.cs`, Trados edits | [Translation editor](../features/translation-editor.md) |
| Roll-back possible | edit backups (20 per file), install keeps previous package | `PrunesBackups`; code review | [Installation](../guides/installation.md#roll-back), [Build](../development/build-and-packaging.md#rollback) |
| Credentials protected | DPAPI, host-only headers, origin allow-list, redaction | `AiGatewayTests.cs`, `diagnostics.test.ts`, harness PV15, CG16 | [Authentication](../features/authentication.md) |
| Seven+ AI providers | `providers.ts`, gateways | Mocked; harness PV | [AI providers](../integrations/ai-providers.md) |
| Unverified providers marked unverified | — | — | [AI providers](../integrations/ai-providers.md#compatibility-matrix), [Feature inventory](../features/feature-inventory.md) |
| Content approval before sending text | `approvedProviders` dialog | Harness PV9, AI7a; Trados log | [AI integration](../features/ai-integration.md#content-approval) |
| Diagnostics with references | `MartellLog.cs`, logger | Trados log; `LogTests.cs` | [Diagnostics](../features/diagnostics.md) |
| No redundant warnings (user request, 0.18) | removed banner and project warning | typecheck, tests, harness D1/W2 | [Defect register](defect-register.md) DEF-14 |
| Do not install while Trados runs | `build-plugin.mjs` guard | code review | [Build](../development/build-and-packaging.md#installation) |

## Documentation coverage

Every implemented feature in the [feature inventory](../features/feature-inventory.md) has a documentation page. Every screen has a screenshot in [UI reference](../features/ui-reference.md). Every check in `checkCatalog.ts` (37) and every check function in `SEGMENT_CHECKS` (28) is in the [rule reference](../features/qa-engine.md#rule-summary). Every bridge method (35) is in the [Trados SDK](../integrations/trados-sdk.md#bridge-methods) table. Every setting in `defaults.ts` is in the [configuration reference](../development/configuration.md).
