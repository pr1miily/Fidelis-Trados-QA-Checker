# Architecture overview

## Purpose and scope

Fidelis checks the translations of a whole Trados Studio 2024 project in one run and helps the user fix what it finds. It:

- reads every target bilingual file (`.sdlxliff`) of the selected project, read-only, and runs 32 rule-based checks, user-defined rules and the project's own Trados QA Checker rules;
- searches the project's termbases (local or GroupShare) through Trados' terminology providers;
- shows the findings per file and segment, with filters, review states, ignore rules and reports (Excel, CSV, HTML, PDF);
- lets the user edit a translation (tags locked) or its status, either in the document open in the Trados Editor or directly in the closed `.sdlxliff`;
- runs two Trados batch tasks on request (*Update Main Translation Memories*, *Generate Target Translations*);
- optionally sends segments to an AI provider for a meaning review and for corrected translations (*Fix with AI*), with the user's own API key or, for OpenAI, a ChatGPT sign-in;
- keeps a diagnostic log with error references.

Out of scope (not implemented): translation-memory lookups during QA, writing to termbases or translation memories outside the two Trados batch tasks, project creation or project settings changes, cloud (Trados Live) projects, MCP.

## Technology stack

| Layer | Technology | Version (repository) |
|---|---|---|
| User interface | React with TypeScript, state in Zustand, icons from lucide-react, virtualized tables with @tanstack/react-virtual | React 19.3, TypeScript 7.0, Zustand 5.0, Vite 8.3 (bundler) |
| Trados plug-in | C# on .NET Framework 4.8, Trados Studio 2024 SDK (Studio18 assemblies referenced from the Trados installation), WebView2 (Trados' own copy) | `plugin/Studio2024/Martell.TradosPlugin/Martell.TradosPlugin.csproj` |
| Plug-in packaging | RWS NuGet package `Sdl.Core.PluginFramework.Build` 18.0.1, PowerShell `plugin/Studio2024/tools/Pack-MartellPlugin.ps1` | |
| Tests | `node --test` on bundles made with rolldown (shipped with Vite); a C# console-style test assembly run in 32-bit Windows PowerShell | `scripts/test.mjs`, `plugin/Studio2024/Martell.TradosPlugin.Tests` |

There are no runtime npm dependencies outside the UI bundle: every package in `package.json` is a dev dependency. The UI packages are compiled into `ui/app.js`; `marked`, `mermaid` and `pdfjs-dist` are used only by `npm run docs:pdf` and never shipped. `npm audit` reports no known vulnerabilities (checked 2026-10-19).

## Hosts: one UI, two ways to run it

The same compiled UI runs in two hosts. [`src/services/index.ts`](../../src/services/index.ts) is the composition root that decides which service implementations back the UI.

| Host | How the UI is loaded | Data source | Selected when |
|---|---|---|---|
| **Trados plug-in** (product) | WebView2 inside Trados Studio, virtual host `https://martell.local` mapped to the plug-in's `ui\` folder | Projects known to Trados, read through the bridge (`HostBridge.cs`) | `window.chrome.webview` exists |
| **Browser preview** (`npm run dev`) | Vite dev server | Local folders `Reference Files` and `Settings & Templates`, served read-only at `/__martell/local/*` by `scripts/localData.cjs` | no `window.chrome.webview` |
| **Demo mode** | any host | Fictional data (`src/services/mock`) | the user switches it on (localStorage `martell.demoMode = 1`) or the host has no data source |

Inside Trados, the "local" services are reused unchanged: `src/services/trados/index.ts` feeds them a file bridge that reads the selected project's folder through the plug-in (`getRoots`, `listFolder`, `readFile`, `fingerprint`), then adds what only Trados knows (Editor state, resources, project status, termbase search, batch tasks, Editor documents).

## Layers

```
UI (React screens, layout, components)          src/screens, src/layout, src/components
  │  reads and changes state only through
  ▼
Application state and actions (Zustand)        src/state/appStore.ts
  │  calls typed service interfaces
  ▼
Service interfaces                              src/services/types.ts
  ├─ local services (projects, QA engine, stores)  src/services/local
  ├─ Trados services (bridge-backed)               src/services/trados
  ├─ AI service and provider clients               src/services/ai
  ├─ diagnostics logger                            src/services/diagnostics
  └─ mock services (demo)                          src/services/mock
  │
Domain logic (no I/O)                           src/qa (checks, profiles, filters, reports), src/data (parsers)
  │
Platform service (host integration)             src/services/platform.ts
  ├─ Trados: WebView2 postMessage protocol  ──►  plugin/Studio2024/Martell.TradosPlugin/HostBridge.cs
  └─ Browser: fetch /__martell/local        ──►  scripts/localData.cjs (Vite middleware)
```

Rules that hold across the code:

- Screens never read files or call hosts directly; they call store actions, which call services.
- The QA engine and the check functions are pure: they read `QaSegment` objects and return `Finding` objects. They never write.
- Credentials (API keys, ChatGPT tokens) never reach the UI. The host keeps them encrypted and adds them to requests (`AiGateway.cs`).
- Writes to Trados files happen only for actions the user starts: a segment edit, a status change, *Fix with AI*, *Save document*, batch tasks, report saving.

## Communication between the UI and Trados

The UI and the plug-in exchange JSON messages over WebView2 (`window.chrome.webview.postMessage` and `CoreWebView2.WebMessageReceived`):

- **Request:** `{ id, method, params }` from the page; **reply:** `{ id, result, error, ref }` where `ref` is the error reference in the diagnostic log.
- **Events** from Trados: `{ event, ... }` — `activeProjectChanged`, `projectsChanged`, `documentsChanged`, `documentChanged` (content or status changed in an open document, at most every 300 ms), `documentSaved`, `saveFailed`, `batchProgress`, `batchFinished`.
- The bridge answers only messages from `https://martell.local` (the page's own origin); the view cannot navigate elsewhere (`MartellHostControl.OnNavigationStarting`).
- Every request has a time limit on the page (`createTradosClient` in [`platform.ts`](../../src/services/platform.ts)): 20 s by default, 2 min for slow methods (file reads, project loading, PDF, edits, termbase search), up to the AI time limit + 30 s for AI requests, 6 min for the ChatGPT sign-in, 30 min for the folder dialog. A timeout raises `TradosUnavailableError`, which shows the red *Trados Studio is not answering* banner.

The 35 bridge methods are listed in [Trados SDK integration](../integrations/trados-sdk.md#bridge-methods).

## Lifecycle

**Start (Trados):** Trados loads the plug-in assembly → the *Fidelis* view is registered (`MartellViewController`, `[View]` attribute) and the *Fidelis* ribbon button (`OpenMartellQaViewAction`) → when the view is first shown, `MartellHostControl` starts WebView2 with the data folder `%LOCALAPPDATA%\Martell.TradosPlugin\WebView2`, clears the disk cache if the UI files changed, maps `martell.local` to `ui\`, creates the `HostBridge` (subscribes to `ProjectsController` and `EditorController` events) and navigates to `index.html` → the page boots: settings, session, profiles, ignore rules, AI settings, AI connections, run history and reports are loaded, then `syncWithTrados('boot')` lists the projects and opens the project selected in Trados. A second WebView (the sidebar copy in the navigation pane, `index.html?pane=sidebar`) mirrors the main view's state over a `BroadcastChannel` and has no bridge.

**Shutdown:** `MartellViewController.Dispose` disposes both host controls; `HostBridge.Dispose` unsubscribes every Trados event and stops the change timer; the log is flushed.

**Failure at start:** missing UI files or a WebView2 start failure is logged as FATAL and shown in the view with its error reference (`MartellHostControl.ShowError`).

See the [startup sequence diagram](system-diagrams.md#3-application-startup-sequence).

## Persistence

| What | Where | Notes |
|---|---|---|
| UI settings, session, run history, review states, saved profiles, ignore rules, report records, AI settings, AI usage counters | WebView2/browser `localStorage` (prefix `martell.local.v1.`) and IndexedDB `martell-local` | Per Windows user and per host; never in project folders |
| API keys | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\<provider>.key` (DPAPI, current user) | Trados plug-in only |
| ChatGPT sign-in | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\openai.account` (DPAPI) and `chatgpt-host-id` | Trados plug-in only |
| Diagnostic log | `%LOCALAPPDATA%\Martell.TradosPlugin\logs\fidelis-yyyyMMdd.jsonl` (`martell-…` of earlier versions are read too) | Settings in `logs\logging.json` |
| Edit backups | `%LOCALAPPDATA%\Martell.TradosPlugin\backups\<project>\` | Newest 20 per file |
| Trados task reports | `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>\` | HTML from batch tasks |
| Reports | The folder the user chooses (default `%USERPROFILE%\Documents\Fidelis Reports`) | Never inside the project |

Full key list: [Configuration reference](../development/configuration.md).
