# Modules

Every folder of the repository, what it is responsible for and its most important files. Line counts are for orientation (version 0.18.0).

## Repository layout

```
martell/
├── src/                      Fidelis UI and all QA logic (TypeScript, React)
├── plugin/
│   ├── Martell.TradosPlugin/        Trados Studio 2024 plug-in (C#, .NET Framework 4.8)
│   ├── Martell.TradosPlugin.Tests/  Plug-in tests (run against Trados' own assemblies)
│   └── tools/Pack-MartellPlugin.ps1 Builds the .sdlplugin with RWS' build libraries
├── scripts/                  Build, test and docs runners (Node); local data for the browser preview
├── tests/                    Unit and integration tests (node --test)
├── docs/                     This documentation (Markdown, images, PDFs)
├── public/                   Static UI assets (icon)
├── index.html, vite.config.ts, tsconfig.json, package.json
└── (not in git) Reference Files/, Settings & Templates/   local test data, client content
```

Ignored by git (`.gitignore`): `node_modules/`, `dist/`, `release/`, `plugin/**/bin`, `plugin/**/obj`, `plugin/Studio2024/Martell.TradosPlugin/ui/` (build output), the two local data folders, `AUDIT-*.md` and `DIAGNOSTICS-*.md` notes, `.claude/`.

## `src/` — the UI and the QA logic

| Folder | Responsibility | Key files |
|---|---|---|
| `src/models/` | Type definitions shared by every layer: projects, files, QA configuration, results, progress, AI, reports, settings, data folders. No code. | `project.ts`, `qaConfig.ts`, `qaResult.ts`, `qaProgress.ts`, `ai.ts`, `report.ts`, `settings.ts` |
| `src/config/` | Product name and version, factory defaults for app and AI settings | `app.ts`, `defaults.ts` |
| `src/data/` | Read-only parsers with no I/O: ZIP (reader and writer), XML, XLSX, SDLXLIFF, SDLPROJ/SDLTPL, Trados file type settings, text decoding | `sdlxliff.ts` (segments, tags, confirmation levels), `tradosProject.ts`, `xlsx.ts`, `zipWriter.ts` |
| `src/qa/` | Domain logic: check catalog, built-in profiles, configuration defaults, filters, ignore rules, run summary and statistics, recheck after an edit, corrections, Trados QA settings import, target-market rules, report formatters | `checkCatalog.ts`, `configuration.ts`, `builtInProfiles.ts`, `markets.ts`, `tradosQaSettings.ts`, `reportFormatters.ts`, `recheck.ts` |
| `src/qa/engine/` | The checks themselves: per segment, per project (consistency, maximum length), custom and Trados regular-expression rules, termbase findings, text helpers (tag masking, numbers, languages) | `segmentChecks.ts` (1,175 lines, 28 per-segment checks), `projectChecks.ts`, `customRules.ts`, `terminology.ts`, `text.ts`, `types.ts` |
| `src/services/` | Service interfaces and their implementations; the composition root | `types.ts` (interfaces), `index.ts` (which implementation), `platform.ts` (host integration, bridge client) |
| `src/services/local/` | Live services on project files: project list and loading, QA data loading, QA engine, stores for runs, profiles, ignore rules, reports, settings; local data folders | `localQaEngine.ts` (759 lines), `localProjectService.ts`, `qaDataService.ts`, `localStores.ts`, `store.ts` (localStorage + IndexedDB) |
| `src/services/trados/` | The local services fed by the plug-in bridge; Trados-only services (Editor documents, batch tasks, termbase search) | `index.ts` (`createTradosServices`, `mergeSnapshot`, `TradosDocumentService`), `tasks.ts`, `types.ts` (bridge contract) |
| `src/services/ai/` | AI service (settings, connections, review, Fix with AI, usage) and provider clients (request building, model lists, errors, streaming) | `aiService.ts`, `providers.ts` |
| `src/services/diagnostics/` | Page logger with redaction, browser log store, export builders | `logger.ts`, `exports.ts`, `browserLog.ts` |
| `src/services/mock/` | Demo mode: fictional projects, a seeded issue generator, mock services | `index.ts`, `data/*`, `mockQaEngine.ts` |
| `src/state/` | Application state and every user action (Zustand store), selectors | `appStore.ts` (1,690 lines), `selectors.ts` |
| `src/layout/` | App shell: sidebar (and its copy in the Trados navigation pane), top bar, status bar, connection banner, project dialog, command palette, shortcuts dialog | `AppShell.tsx`, `Sidebar.tsx`, `TopBar.tsx`, `HostBanner.tsx`, `SelectProjectDialog.tsx`, `CommandPalette.tsx` |
| `src/screens/` | One folder per screen: dashboard, projects, translation, QA configuration, QA run, QA results, reports, AI settings, settings | see [UI reference](../features/ui-reference.md) |
| `src/components/` | Reusable UI components: buttons, badges, data table (virtualized), form controls, modal, popover, segment text and editor, split handle, error boundary | `DataTable.tsx`, `SegmentEditor.tsx`, `SegmentText.tsx`, `FormControls.tsx` |
| `src/lib/`, `src/hooks/`, `src/ui/` | Formatting, ids, languages, segment text helpers, PDF printing helper; hotkeys and element size hooks; navigation items, themes, category icons | `format.ts`, `segmentText.ts`, `useHotkeys.ts`, `navigation.ts`, `themes.ts` |
| `src/styles/` | CSS: design tokens, base, components, layout, screens, 18 themes | `tokens.css`, `themes.css` |

## `plugin/Studio2024/Martell.TradosPlugin/` — the Trados plug-in

| File | Lines | Responsibility |
|---|---|---|
| `MartellViewController.cs` | 57 | The *Fidelis* view (`[View]` in the Trados views location); creates the main host control and the navigation-pane copy; installs crash handlers |
| `MartellRibbon.cs` | 25 | *Quality Assurance* ribbon group on the Home tab and the *Fidelis* button that activates the view |
| `MartellHostControl.cs` | 194 | WebView2 host: data folder, cache reset after updates, `https://martell.local` virtual host, navigation and new-window guards, start-up errors |
| `HostBridge.cs` | 1,258 | The request/response channel and Trados event forwarding; project list and snapshots; Editor documents; file edits; batch tasks; reports; AI and log methods |
| `TradosProjectReader.cs` | 345 | Describes a project with the Project Automation API: files, languages, resources, Editor state (read-only) |
| `ReadOnlyFileAccess.cs` | 204 | Lists, reads and hashes files, only inside the listed project folders and the Trados templates folder |
| `TradosDocuments.cs` | 317 | Segments of open Editor documents; replacing a segment's text and status with `ProcessSegmentPair`; document change watcher |
| `BilingualFiles.cs` | 273 | Reads and edits closed `.sdlxliff` files with the File Type Support Framework: write to a temporary file, verify, back up, replace |
| `TradosTerminology.cs` | 193 | Opens project termbases through `TerminologyProviderManager` and searches them like Trados term recognition |
| `AiGateway.cs` | 302 | API keys (DPAPI), provider origin checks, credential headers, request time limits and cancellation |
| `ChatGptAccount.cs` | 581 | Sign in with ChatGPT: PKCE, loopback redirect, ID token validation, token refresh and revocation, cancel |
| `MartellLog.cs` | 680 | Diagnostic log: queue and writer thread, rotation, retention, redaction, fallbacks, settings, crash handlers |
| `PluginInfo.cs`, `PluginResources.resx`, `pluginpackage.manifest.xml`, `Martell.snk` | | Plug-in attribute, names and icon, package manifest (Trados 18.0–18.9), strong-name key |

## `plugin/Studio2024/Martell.TradosPlugin.Tests/`

A class library run by `Run-Tests.ps1` in 32-bit Windows PowerShell (Trados is 32-bit). It compiles the plug-in's own source files (linked, not referenced) and loads Trados' assemblies from the installation. Entry point: `SegmentContentTests.Run()`. While the tests run, the diagnostic log is redirected to a temporary folder, so they never write to the user's real log.

## `scripts/`

| Script | npm command | What it does |
|---|---|---|
| `build-plugin.mjs` | `plugin:build`, `plugin:install`, `plugin:test` | Builds the UI (`vite build --mode plugin`), finds MSBuild, builds the plug-in and the package, copies it to `release\Fidelis.sdlplugin` and removes its own output from `bin\Release` (files it did not make stay); installs (refuses while Trados runs, keeps the replaced package); builds and runs the plug-in tests |
| `test.mjs` | `test` | Bundles `tests/*.test.ts` with rolldown and runs them with `node --test` |
| `localData.cjs` | `dev` (Vite middleware) | Read-only listing, reading and hashing inside the two local data folders for the browser preview |
| `docs-pdf.mjs`, `docs-pdf-print.mjs`, `docs-pdf.css` | `docs:pdf` | Builds the documentation PDFs and the ZIP from `docs/`; printed by the installed Microsoft Edge |

## `tests/`

Fifteen test files, 132 tests (version 0.18.0). See [Test strategy](../testing/test-strategy.md) for what each covers.
