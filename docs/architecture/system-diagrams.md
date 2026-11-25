# System diagrams

Eight diagrams of the code as implemented. Each names the real files and methods; the text under each diagram explains what the code does at each step. Mermaid renders on GitHub and in most Markdown viewers.

## 1. High-level system architecture

```mermaid
flowchart TB
  subgraph Trados["Trados Studio 2024 (SDLTradosStudio.exe, 32-bit, .NET 4.8)"]
    View["MartellViewController<br/>[View] Fidelis"]
    Ribbon["OpenMartellQaViewAction<br/>Home ▸ Quality Assurance"]
    Host["MartellHostControl<br/>WebView2 + https://martell.local"]
    Bridge["HostBridge<br/>35 request methods + events"]
    Docs["TradosDocuments<br/>open Editor documents"]
    Bil["BilingualFiles<br/>closed .sdlxliff (File Type Support)"]
    Reader["TradosProjectReader<br/>Project Automation API"]
    Files["ReadOnlyFileAccess<br/>project folders only"]
    Terms["TradosTerminology<br/>terminology providers"]
    Gateway["AiGateway + ChatGptAccount<br/>DPAPI credentials"]
    Log["MartellLog<br/>logs\\*.jsonl"]
    SDK["Trados SDK controllers<br/>ProjectsController · EditorController"]
  end
  subgraph UI["Fidelis UI (React, ui\\app.js)"]
    Screens["screens / layout / components"]
    Store["appStore (Zustand)"]
    Services["services: local · trados · ai · diagnostics"]
    Engine["LocalQaEngine + src/qa"]
  end
  AI["AI providers<br/>(OpenAI, Gemini, Claude, xAI, Qwen, DeepSeek, Kimi, Azure, custom)"]
  OpenAIAuth["auth.openai.com<br/>(Sign in with ChatGPT)"]
  GS["GroupShare / local termbases<br/>(through Trados providers)"]
  Disk[("Project folder<br/>.sdlproj · .sdlxliff · .xlsx")]

  Ribbon --> View --> Host --> Bridge
  Screens --> Store --> Services --> Engine
  Services <-- "postMessage JSON" --> Bridge
  Bridge --> SDK
  Bridge --> Docs --> SDK
  Bridge --> Bil --> Disk
  Bridge --> Reader --> SDK
  Bridge --> Files --> Disk
  Bridge --> Terms --> GS
  Bridge --> Gateway --> AI
  Gateway --> OpenAIAuth
  Bridge --> Log
```

The UI never touches files or the network directly inside Trados: every read, write and AI request goes through `HostBridge`. QA logic runs in the page (`LocalQaEngine`); the plug-in provides data, Trados operations and credentials.

## 2. Module dependency diagram

```mermaid
flowchart TB
  screens["src/screens/*"] --> store["src/state/appStore.ts"]
  layout["src/layout/*"] --> store
  screens --> components["src/components/*"]
  store --> types["src/services/types.ts (interfaces)"]
  store --> qa["src/qa/* (filters, profiles, recheck, corrections, reports)"]
  index["src/services/index.ts (composition root)"] --> local["src/services/local/*"]
  index --> trados["src/services/trados/*"]
  index --> mock["src/services/mock/*"]
  index --> platform["src/services/platform.ts"]
  trados --> local
  trados --> platform
  local --> engine["src/services/local/localQaEngine.ts"]
  engine --> checks["src/qa/engine/* (segment, project, custom, terminology checks)"]
  engine --> catalog["src/qa/checkCatalog.ts"]
  local --> data["src/data/* (zip, xml, xlsx, sdlxliff, sdlproj parsers)"]
  local --> ai["src/services/ai/* (aiService, providers)"]
  ai --> platform
  store --> diag["src/services/diagnostics/*"]
  diag --> platform
  checks --> markets["src/qa/markets.ts (locale rules)"]
  models["src/models/*"] -.-> store
  models -.-> local
  models -.-> engine
```

Arrows point from the user to the used module. `src/models` holds only types and is used everywhere (dotted). `src/qa` and `src/data` have no I/O and no React; they are what the unit tests exercise most.

## 3. Application startup sequence

```mermaid
sequenceDiagram
  autonumber
  participant T as Trados Studio
  participant V as MartellViewController
  participant H as MartellHostControl
  participant W as WebView2
  participant B as HostBridge
  participant P as Page (main.tsx, appStore)
  T->>V: load plug-in, Initialize(context)
  V->>V: MartellLog.InstallCrashHandlers(), log "view initialized"
  T->>V: GetContentControl() / GetExplorerBarControl()
  V->>H: new MartellHostControl() (and sidebarOnly copy)
  H->>H: OnHandleCreated → StartAsync()
  H->>W: CoreWebView2Environment.CreateAsync(%LOCALAPPDATA%\Martell.TradosPlugin\WebView2)
  H->>W: ClearCacheAfterUpdateAsync (ui-version.txt stamp)
  H->>W: SetVirtualHostNameToFolderMapping(martell.local → ui\)
  H->>B: new HostBridge(core) — subscribe ProjectsController / EditorController events
  H->>W: Navigate https://martell.local/index.html
  W->>P: load app.js, services/index.ts picks Trados services
  P->>B: getHostInfo, logWrite("Fidelis UI x started")
  P->>P: boot(): settings, session, profiles, ignore rules, AI settings, AI connections, runs, reports
  P->>B: listProjects
  B-->>P: all projects (ProjectsController.GetAllProjects) + current project id
  P->>B: getProject(current) · getRoots · listFolder · readFile …
  B-->>P: snapshot (files, Editor state, resources) + project files
  P->>P: open project, apply default QA profile, log "Project opened"
```

If `ui\index.html` is missing or WebView2 cannot start, `MartellHostControl` logs a FATAL entry and shows the error and its reference in the view instead of the UI. If Trados controllers are unavailable, `HostBridge` logs an `sdk` error and the page shows the *Trados Studio is not answering* banner.

## 4. Trados project synchronization flow

```mermaid
flowchart TD
  E1["Trados event: activeProjectChanged"] -->|reason projectChanged| S
  E2["Trados event: projectsChanged"] -->|reason projectsChanged| S
  E3["Trados event: documentsChanged / documentSaved"] -->|reason documentsChanged| S
  E4["10 s recovery timer while Trados does not answer"] -->|reason recover| S
  E5["Page boot"] -->|reason boot| S
  S{"QA run in progress?"} -->|yes| D["Defer: remember the strongest reason;<br/>toast 'switches when the run ends'"]
  D --> R["Run ends → syncWithTrados(deferred)"]
  S -->|no| H["services.hostStatus() → listProjects"]
  H -->|unavailable| U["Red banner, last state kept,<br/>editing and runs disabled, start recovery timer"]
  H -->|answers| L["refreshRecent(): project list, 'Selected in Trados' mark"]
  L --> Q{"Open project still listed?"}
  Q -->|no| X["Clear project, run and findings;<br/>toast 'no longer in Trados Studio'"]
  Q -->|yes, other project selected in Trados| O["openProject(selected)"]
  Q -->|yes, same project| G["getProject(id): saved files + Editor state"]
  X --> N{"No project open?"}
  N -->|yes| O2["openProject(current in Trados or, at boot, last session)"]
  G --> Done["hostStatus.lastSyncAt = now, stop recovery timer"]
  O --> Done
  O2 --> Done
```

Implemented in `syncWithTrados` / `syncOnce` ([`src/state/appStore.ts`](../../src/state/appStore.ts)). Content changes inside an open document (`documentChanged`, from `IStudioDocument.ContentChanged` and `SegmentsConfirmationLevelChanged`, batched every 300 ms) do not re-read the project; they go to `noteDocumentChange`, which marks the file's findings as possibly outdated.

## 5. QA execution workflow

```mermaid
sequenceDiagram
  autonumber
  participant U as User (F5 / Run QA Check)
  participant S as appStore.startRun
  participant A as AI (chooseAiMethod)
  participant E as LocalQaEngine
  participant D as QaDataService / file bridge
  participant T as Termbase search (bridge)
  participant R as Results store
  U->>S: start (whole project or selected files)
  S->>S: refuse if Trados does not answer, then reload the project (getProject)
  S->>A: AI on? sign-in usable? fallback (asks)? content approval (asks once per provider)?
  A-->>S: method (API key / account) or none
  S->>E: startRun({project, profile, configuration, ignoreRules, ai})
  E->>D: load: read every in-scope file read-only (QaFileInput)
  E->>D: fingerprint(inputs) — SHA-256 before
  loop each category stage
    E->>E: segment checks per segment (src/qa/engine/segmentChecks.ts)
  end
  E->>E: custom and Trados regex rules
  E->>E: consistency (project checks across all files)
  E->>T: terminology: searchTerms per segment (Trados providers)
  E->>E: AI review in batches (if planned)
  E->>D: fingerprint(inputs) — SHA-256 after, report any change
  E->>E: compile: run summary, per-check outcomes
  E-->>S: QaRun + QaIssue[]
  S->>R: save run and issues (localStorage / IndexedDB)
  S-->>U: QA Results
```

Stages and labels come from `LocalQaEngine.startRun` ([`src/services/local/localQaEngine.ts`](../../src/services/local/localQaEngine.ts)): *Loading project*, *Reading files (read-only)*, one stage per check category, *Running custom and Trados rules*, *Checking translation consistency*, *Checking terminology*, *Running AI-assisted checks*, *Verifying files are unchanged*, *Compiling results*. Work runs in slices of about 40 ms so the page stays responsive and *Cancel* is honoured between slices; cancelling also aborts the AI request in progress. A failing check is logged and reported as not run; the other checks continue.

## 6. AI request processing workflow

```mermaid
sequenceDiagram
  autonumber
  participant Svc as ProviderAiService (page)
  participant Prov as providers.ts call()
  participant Br as Bridge / IPC
  participant GW as AiGateway (host)
  participant Acc as ChatGptAccount (host)
  participant API as Provider API
  Svc->>Svc: connectionFor(settings, method), limits (segments, requests/min, monthly tokens)
  Svc->>Prov: complete(settings, prompt, signal) — JSON answer requested
  Prov->>Br: aiRequest {provider, url, method, body, headers, auth?, timeoutMs, requestId}
  Br->>GW: Send(...)
  alt API key
    GW->>GW: read DPAPI key file, check URL origin is the provider's official origin
  else ChatGPT plan (auth = account)
    GW->>GW: only GET /v1/models or POST /v1/responses
    GW->>Acc: AccessToken() — refresh near expiry (one at a time)
  end
  GW->>API: HTTPS with the credential header, per-request time limit, cancellable
  API-->>GW: status + body
  GW-->>Prov: {status, body} (errors logged with status and host only)
  Prov->>Prov: retry 408/429/5xx/529 twice (2 s, 8 s) unless no credit, key rejected or cancelled
  Prov-->>Svc: text + token usage (or AiProviderError with a plain-language message)
  Svc->>Svc: parse JSON, validate each finding (known segment and check, problem text, correction ≠ translation, confidence 0..1)
```

Cancelling the QA run aborts the `AbortSignal` passed down to `transport.request`; the page then calls `aiCancel {requestId}` and the host cancels the HTTP request (`AiGateway.Cancel`). The page never sees a key or token.

## 7. Diagnostics and logging workflow

```mermaid
flowchart LR
  subgraph Page
    UIlog["logger.ts: logInfo / logWarning / logError<br/>redact() before storing"]
    Toast["Error toast with reference"]
    Diag["Settings ▸ Diagnostics & Logs<br/>table, filters, exports"]
  end
  subgraph Plugin
    PL["MartellLog.Write: Redact, queue"]
    W["background writer thread"]
    F[("logs\\fidelis-yyyyMMdd(-n).jsonl")]
    FB[("%TEMP%\\Martell.TradosPlugin\\logs")]
    Mem["memory: newest 2,000 unwritten lines"]
  end
  UIlog -->|batch logWrite| PL
  Toast --> UIlog
  Bridge2["HostBridge errors (RunInBackground, Reply)"] --> PL
  Crash["Unhandled exceptions (InstallCrashHandlers)"] --> PL
  PL --> W --> F
  W -. folder not writable .-> FB
  FB -. not writable either .-> Mem
  Diag -->|logRead, logStatus| PL
  Diag -->|Download .log · Export JSON · diagnostic .zip| Export[("folder the user picks")]
```

Every error the user sees carries an 8-character reference; the plug-in's entry and the page's entry of the same failure share it. Retention (default 30 days), size per file (default 5 MB) and the lowest level written are set in *Settings ▸ Diagnostics & Logs* and stored in `logs\logging.json`. Details: [Diagnostics and logging](../features/diagnostics.md).

## 8. Translation editing and save workflow

```mermaid
flowchart TD
  Start["User edits a target in QA Results (Edit translation)<br/>or in Translation (Edit), tags shown as locked markers"] --> P["parseEditable: markers unchanged and in order?"]
  P -->|no| Refuse["Refused in the page; nothing sent"]
  P -->|yes| Open{"File open in the Trados Editor?"}
  Open -->|yes| UpdSeg["bridge updateSegment → TradosDocuments<br/>IStudioDocument.ProcessSegmentPair (undo with Ctrl+Z)"]
  UpdSeg --> Sig{"segment signature still as when editing started?"}
  Sig -->|no| Stale["Refused: 'changed in Trados', Trados' change kept"]
  Sig -->|yes| Dirty["Document unsaved: pendingEdits, banner,<br/>findings marked outdated"]
  Dirty --> SaveDoc["Save document → bridge saveDocument → EditorController.Save"]
  SaveDoc --> Saved["Trados event documentSaved → recheckPendingEdits"]
  SaveDoc -.-> Failed["Trados event saveFailed → error toast, logged"]
  Open -->|no| EditFile["bridge editFile → BilingualFiles.ApplyEdits"]
  EditFile --> Write["Read segments → write a temporary .sdlxliff next to the file<br/>(DefaultFileTypeManager, GetConverterToDefaultBilingual)"]
  Write --> Verify["Verify: same segments, sources, statuses, tags;<br/>only the edited segments changed; signatures match"]
  Verify -->|fails| Keep["Temporary file deleted; original untouched; error shown"]
  Verify -->|passes| Backup["Copy original to backups\\<project>\\<time> <file><br/>(newest 20 kept)"]
  Backup --> Replace["File.Replace(temp → original)"]
  Replace --> Recheck["segmentsSaved → recheckSegments:<br/>fixed findings removed, new ones added, review states kept"]
  Saved --> Recheck2["re-check the edited segments"]
```

Status-only changes (*Set segment status*) follow the same two paths, with one `editFile` call per closed file (all its segments in one write) or one `updateSegment` per segment in an open document. *Fix with AI* writes through exactly this flow after its corrected translation passes the same tag check.
