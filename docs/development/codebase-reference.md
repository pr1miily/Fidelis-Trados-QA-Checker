# Codebase reference

A map for developers and AI coding assistants taking over the code. Read [Architecture overview](../architecture/overview.md) and [Modules](../architecture/modules.md) first.

## Entry points

| Host | Entry | Then |
|---|---|---|
| Trados | `MartellViewController` (`[View]`) and `OpenMartellQaViewAction` (ribbon) | `MartellHostControl` → WebView2 → `ui/index.html` → `src/main.tsx` |
| Browser | `npm run dev` → `index.html` | `src/main.tsx` |

`src/main.tsx` renders `App` (or `SidebarPane` for `?pane=sidebar`) inside an `ErrorBoundary`; the store's `bootOnce()` loads settings and data. [`src/services/index.ts`](../../src/services/index.ts) chooses the services: `createTradosServices` (Trados), local services (desktop, browser) or `createMockServices` (demo).

## Service interfaces ([`src/services/types.ts`](../../src/services/types.ts))

| Interface | Implemented by | Responsibility |
|---|---|---|
| `ProjectService` | `LocalProjectService`, Trados services, `MockProjectService` | List, open, reload projects |
| `QaEngine` | `LocalQaEngine`, `MockQaEngine` | `startRun(request, onProgress)` → handle with `cancel()` and `done`; `recheckSegments` |
| `QaResultsRepository` | local and mock repositories | Runs and findings, issue patches (status, notes) |
| `QaProfileService`, `IgnoreRuleService` | local and mock | Profiles, ignore rules |
| `AiService` | `aiService.ts`, `mockAiService.ts` | Settings, connections, `review`, `fixSegment`, usage |
| `AiTransport` | `platform.ts` | Host calls for AI: `request` (with an abort signal), `storeKey`, `keyStatus`, `accountStatus`, `connectAccount`, `cancelConnectAccount`, `disconnectAccount` |
| `ReportService` | local and mock | Build and save reports |
| `SettingsService` | local and mock | App settings, session |
| `PlatformService` | `platform.ts` | `getHostInfo`, `pickProjectFile`, `revealInFolder`, `copyText`, `downloadFile`, `printToPdf`, `pickFolder`, `saveReportFile` |
| `DataSourceService` | local | Local data folders (desktop, browser) |
| `DocumentService` | Trados | Editor documents: segments, update, save, open in Editor |
| `BatchTaskService` | Trados (`tasks.ts`) | Update TM and Generate Targets with progress |
| `AppEvents` | Trados | Project and document events from the bridge |

## State and actions ([`src/state/appStore.ts`](../../src/state/appStore.ts))

One Zustand store holds the UI state and every user action. Screens read state with selectors and call actions; actions call services and log failures with a reference.

| Group | Actions |
|---|---|
| Start, navigation, dialogs | `boot`, `bootOnce`, `navigate`, `openDialog`, `closeDialog`, `confirm`, `resolveConfirm`, `toast`, `dismissToast` |
| Projects and Trados | `openProject`, `browseForProject`, `removeRecentProject`, `syncWithTrados`, `showSegment`, `openInEditor`, `noteDocumentChange`, `reportHostError`, `rescanLocalData` |
| Editing and Trados tasks | `setSegmentDraft`, `setSegmentStatus`, `segmentsSaved`, `recheckPendingEdits`, `recheckSegments`, `recordCorrections`, `rememberSegmentStatus`, `setTranslationView`, `runFinishTasks` |
| AI | `saveAiSettings`, `refreshAiConnections`, `fixWithAi`, `undoAiFix`, `dismissAiFixes`, `stopAiFix` |
| Configuration | `setCheckEnabled`, `setCheckSeverity`, `setCheckOption`, `setCategoryEnabled`, `setAllChecksEnabled`, `resetConfigToDefault`, `revertConfig`, `setScope`, `upsertCustomRule`, `deleteCustomRule`, `loadProfile`, `saveProfile`, `saveProfileAs`, `deleteProfile`, `addIgnoreRule`, `removeIgnoreRule` |
| Runs and results | `startRun`, `cancelRun`, `dismissRun`, `openRun`, `setFilters`, `resetFilters`, `showIssues`, `setSort`, `selectIssue`, `updateIssueStatus`, `setIssueNote` |
| Reports, settings | `generateReport`, `downloadReport`, `deleteReport`, `updateSettings`, `resetDemoData` |

## The bridge

- Page side: `createTradosClient` in [`platform.ts`](../../src/services/platform.ts) (request ids, time limits per method, `TradosUnavailableError`, event subscription).
- Plug-in side: `HostBridge.Handle` (one `switch` on the method name) and `ComponentOf` (log component per method). Slow methods run with `RunInBackground` and reply when done; Trados API calls that need the UI thread are marshalled to it.
- Contract types: [`src/services/trados/types.ts`](../../src/services/trados/types.ts). Method list: [Trados SDK integration](../integrations/trados-sdk.md#bridge-methods).

## QA engine internals

- [`localQaEngine.ts`](../../src/services/local/localQaEngine.ts): `startRun` plans stages, reads files through `QaDataService`, runs checks in slices of about 40 ms (`breathe()`), applies ignore rules, runs consistency, termbase and AI stages, verifies fingerprints and compiles the run (`summarizeRun`).
- [`segmentChecks.ts`](../../src/qa/engine/segmentChecks.ts): `SEGMENT_CHECKS` map, one function per check.
- [`projectChecks.ts`](../../src/qa/engine/projectChecks.ts): `inconsistentTargets`, `inconsistentSources`, `maxCharacters`.
- [`customRules.ts`](../../src/qa/engine/customRules.ts): `compileCustomRule`, `evaluateCustomRule`.
- [`terminology.ts`](../../src/qa/engine/terminology.ts): `termPresent`, `termbaseFindings`.
- [`text.ts`](../../src/qa/engine/text.ts): masking, numbers, languages, end punctuation.

## Parsers ([`src/data/`](../../src/data))

Pure, read-only, no I/O: `zip.ts` / `zipWriter.ts`, `xml.ts`, `xlsx.ts`, `sdlxliff.ts` (segments, tags, confirmation, locked content, comments, match origin), `tradosProject.ts` (`.sdlproj` / `.sdltpl`: files, languages, settings groups, tasks), file type settings, text decoding.

## Plug-in classes

| Class | Key members |
|---|---|
| `HostBridge` | `OnWebMessageReceived` → `Handle` → `Reply`; `Post` (events); `RunInBackground`; `ListProjects`, `GetProject`, `GetDocumentSegments`, `UpdateSegment`, `SaveDocument`, `OpenInEditor`, `EditFile`, `RunBatchTasks`, `SearchTerms`, `SaveReport`, `PrintToPdf`, `PickFolder`, `DiagnosticInfo`; Trados event handlers (`OnProjectsChanged`, `OnCurrentProjectChanged`, `OnDocumentsChanged`, `OnDocumentContentChanged`, `OnSaved`, `OnSaveFailed`) |
| `TradosProjectReader` | `Describe`, `DescribeFile`, `DescribeResources`, `ClassifyProvider`, `ClassifyTermbase` |
| `ReadOnlyFileAccess` | `Describe` (roots), `ListProjectFolder`, `Read`, `Fingerprint`, `IsAllowed`, `OpenShared` (read-only share mode) |
| `TradosDocuments` | `Tokens`, `Signature`, `ApplyTexts` (writes the slot texts with `ProcessSegmentPair`), `Attach` / `Detach` (change watcher) |
| `BilingualFiles` | `ReadSegments`, `ApplyEdits` (write, `Verify`, back up, replace), `PruneBackups`, `ParseConfirmation` |
| `TradosTerminology` | `ProviderUri`, `Search`, `TargetTerms` |
| `AiGateway` | `Store` (key), `HasKey`, `Hint`, `Send`, `Cancel`, `AllowedOrigin`, `KeyHeader` |
| `ChatGptAccount` | `Connect`, `CancelSignIn`, `Status`, `Disconnect`, `AccessToken` (refresh), `ValidateIdToken`, `WaitForCallback` |
| `MartellLog` | `Info`, `Warning`, `Error` and `Fatal` (return the reference), `Write` (page entries), `Read`, `Status`, `Clear`, `SaveSettings`, `Redact`, `InstallCrashHandlers` |

## Conventions worth keeping

- Never report a check that did not run as passed (`run.checks` excludes skipped and failed checks).
- Every error shown to the user has a log reference.
- Writes to Trados files go through `BilingualFiles.ApplyEdits` (closed files) or `TradosDocuments.ApplyTexts` (open documents); nothing else writes project files.
- Keys and tokens stay in the host; the page sees hints only.
- New user-visible text is plain English, short sentences.
