# Trados Studio 2024 SDK integration

Fidelis's plug-in is a standard Trados Studio 2024 plug-in (`.sdlplugin`) built against the Studio18 assemblies installed with Trados. It adds one view, one ribbon button and a WebView2 page; all Trados access is in `plugin/Studio2024/Martell.TradosPlugin`.

**Verified in Trados:** start-up, project listing (12 projects), project loading (34-file project), a QA run and a direct file edit were observed in Trados Studio 18.1.4.6694 on 2026-10-18/19 (plug-in log entries "Bridge started · plugin 0.17.1.0 · Trados 18.1.4.6694", "listProjects: 12 projects", "QA run #3 completed", "editFile: 1 segment(s) written"). Everything else in this document is verified by automated tests and the simulated host, as stated per section.

## Compatibility and dependencies

| Item | Value |
|---|---|
| Trados versions | `pluginpackage.manifest.xml`: `RequiredProduct name="TradosStudio" minversion="18.0" maxversion="18.9"` (Trados Studio 2024) |
| Process | `SDLTradosStudio.exe`, 32-bit, .NET Framework 4.8 |
| Target framework | `net48`, C# `LangVersion latest` |
| Strong naming | Required by Trados: `SignAssembly` with `Martell.snk` |
| WebView2 | Trados' own `Microsoft.Web.WebView2.Core.dll` and `Microsoft.Web.WebView2.Winforms.dll` (not copied into the package); runtime version observed: 155.0.4283.62 |

SDK assemblies referenced from `$(TradosStudioDir)` (default `C:\Program Files (x86)\Trados\Trados Studio\Studio18`), all with `Private=false` (never shipped in the package):

| Assembly | Used for |
|---|---|
| `Sdl.Core.PluginFramework` | `[assembly: Plugin]`, extension attributes |
| `Sdl.Desktop.IntegrationApi`, `.Extensions` | `AbstractViewController`, `[View]`, `AbstractAction`, `[Action]`, `[ActionLayout]`, `AbstractRibbonGroup`, `[RibbonGroup]`, `IUIControl` |
| `Sdl.TranslationStudioAutomation.IntegrationApi` | `SdlTradosStudio.Application.GetController<T>()`, `ProjectsController`, `EditorController`, `IStudioDocument`, default view and ribbon locations |
| `Sdl.ProjectAutomation.Core`, `.FileBased` | `FileBasedProject`, `ProjectInfo`, `ProjectFile`, translation provider and termbase configuration, `RunAutomaticTasks`, `AutomaticTaskTemplateIds`, `TaskSequence` |
| `Sdl.FileTypeSupport.Framework.Core`, `.Core.Utilities` | Bilingual object model (`ISegmentPair`, `IParagraphUnit`, `IText`, tags), `DefaultFileTypeManager`, `IMultiFileConverter`, `AbstractBilingualContentProcessor` |
| `Sdl.Terminology.TerminologyProvider.Core` | `TerminologyProviderManager`, `ITerminologyProvider`, `SearchMode`, `SearchResult` |
| `Sdl.Core.Globalization`, `.Async` | `Language`, `IsoAbbreviation` |
| `Sdl.MultiTerm.TMO.Interop` (MultiTerm's object model, COM; installed with Trados' termbase engine, types embedded, nothing shipped) | `Application.LocalRepository`, `Termbases`, `Entries.Item`, `Entry.Content`, `LockEntry`, `Save`, `Delete`: Termbase management of local termbases |

Build-time only: NuGet `Sdl.Core.PluginFramework.Build` 18.0.1 (manifest generator and package writer, used by `plugin/Studio2024/tools/Pack-MartellPlugin.ps1`).

## Entry points

| Class | SDK extension | What it does |
|---|---|---|
| `MartellViewController` | `[View(Id = "Martell_QaView", LocationByType = TranslationStudioDefaultViews.TradosStudioViewsLocation, AllowViewParts = false)]`, `AbstractViewController` | Registers the *Fidelis* view next to Projects, Files, Editor…; `GetContentControl` returns the main `MartellHostControl`, `GetExplorerBarControl` the navigation-pane copy (sidebar only) |
| `MartellRibbonGroup` | `[RibbonGroup]` + `[RibbonGroupLayout(TranslationStudioDefaultRibbonTabs.HomeRibbonTabLocation)]` | *Quality Assurance* group on the Home tab |
| `OpenMartellQaViewAction` | `[Action]` + `[ActionLayout(typeof(MartellRibbonGroup), 10, DisplayType.Large)]` | Activates the view (`SdlTradosStudio.Application.GetController<MartellViewController>().Activate()`) |
| `PluginInfo.cs` | `[assembly: Plugin("Plugin_Name")]` | Plug-in name from `PluginResources.resx` |

## Project discovery and selection

- **List:** `ProjectsController.GetAllProjects()` (every project Trados knows; `GetProjects` would apply the Projects view filter). The bridge method `listProjects` returns each project's id, name, `.sdlproj` path, languages and whether it is the `CurrentProject`. Projects whose information cannot be read are listed with their error. *Harness A1–A6; verified in Trados (12 projects).*
- **Events:** `ProjectsController.CurrentProjectChanged` → `activeProjectChanged`; `ProjectsController.ProjectsChanged` → `projectsChanged`. The page then re-synchronizes ([diagram](../architecture/system-diagrams.md#4-trados-project-synchronization-flow)).
- **Selection:** Fidelis opens the project selected in the Trados Projects view at start and follows later selections (after a running QA run). Selecting a project inside Fidelis does not change the selection in Trados.

## Project metadata and files

`TradosProjectReader` (read-only) uses:

- `FileBasedProject.GetProjectInfo()`: name, source and target languages, dates, status, location;
- `GetSourceLanguageFiles()` / `GetTargetLanguageFiles(language)`: files with role, language, local path, file type;
- `GetTranslationProviderConfiguration()` / `GetTermbaseConfiguration()`: translation memories, MT providers and termbases with their location (local, server/GroupShare, cloud, plug-in);
- `EditorController` state: which files are open in the Editor and which have unsaved changes (`IStudioDocument.IsDirty`).

The page reads the files themselves (`.sdlproj`, `.sdlxliff`, source workbooks) through `ReadOnlyFileAccess` (bridge methods `getRoots`, `listFolder`, `readFile`, `fingerprint`), which opens files with read access and shared reading, retries locked files, and refuses any path outside the listed projects' folders and the Trados project templates folder (`FileAccessTests`).

`mergeSnapshot` ([`src/services/trados/index.ts`](../../src/services/trados/index.ts)) joins the two: the files parsed from disk get the Editor state from Trados, and warnings are added when Trados lists a translatable file whose bilingual file could not be read or found.

## Resource status

Resources are reported exactly as configured; Fidelis does not connect to servers or plug-ins to test them:

| Availability | Meaning | Applies to |
|---|---|---|
| `found` | The local file exists | Local TM (`.sdltm`), local termbase (`.sdltb`) |
| `missing` | The local file does not exist | same |
| `notChecked` | Not tested by Fidelis | GroupShare (server) TMs and termbases, cloud resources, MT and plug-in providers |

*Used by QA* is set for termbases (searched by the termbase check); translation memories are never looked up by QA.

## SDLXLIFF handling and segment identification

- **Reading for QA:** the page parses the saved `.sdlxliff` (`src/data/sdlxliff.ts`): paragraph units, segments (`mrk mtype="seg"`, id = `mid`), tags (bpt/ept/ph/x, with their display text), confirmation level (`sdl:seg conf`), locked flag, origin (match information), comments. A segment is identified by **file id + paragraph unit id + segment id** (`segmentEditKey`), exactly as the Trados Editor identifies it.
- **Reading through the SDK** (for edits): `BilingualFiles.ReadSegments` uses `DefaultFileTypeManager.CreateInstance(true).GetConverter(path, ...)` with an `AbstractBilingualContentProcessor` collector; open documents are read from `IStudioDocument.SegmentPairs`. Each segment carries a **signature** (hash of its target content) so a later edit can be refused when the segment changed in between.

## Translation editing and saving (user-initiated writes)

| Situation | SDK path | Safeguards |
|---|---|---|
| File **open** in the Trados Editor | `IStudioDocument.GetSegmentPairsFromParagraph`, `ProcessSegmentPair` (replaces the target), `UpdateSegmentPairProperties` with `PropertiesFactory` (status); undo with Ctrl+Z in Trados | Signature must match; tag structure must be unchanged; locked segments, segments with tracked changes or comments are refused |
| Saving that document | `EditorController.Save(document)`; `EditorController.Saved` / `SaveFailed` events | The unsaved state clears only when Trados reports the save |
| File **closed** | `BilingualFiles.ApplyEdits`: `GetConverterToDefaultBilingual(path, temp, null)` with a `SegmentWriter` processor, `converter.Parse()` | New file written next to the original, verified (same segments, sources, statuses, tags; only the edited segments changed), original copied to `backups\<project>`, then `File.Replace`; any failure leaves the original untouched (`BilingualFilesTests`, run on a temporary copy of a real file) |
| Go to segment | `EditorController.Open(file, EditingMode.Translation)`, `Activate`, `IStudioDocument.SetActiveSegmentPair` | Read-only |

Change tracking for open documents: `TradosDocuments.DocumentWatcher` attaches to `IStudioDocument.ContentChanged` and `SegmentsConfirmationLevelChanged` when a document opens (`EditorController.Opened`) and detaches when it closes; changes are batched every 300 ms into `documentChanged` events. *Harness B2–B8, D1–D3, G1–G4, R1–R8, S1–S8; one direct file edit verified in Trados.*

## Translation memories, batch tasks

Translation memories are listed, not searched. The only TM write is the Trados batch task the user starts:

- `runBatchTasks` → `FileBasedProject.RunAutomaticTasks(fileIds, templateIds, onProgress, onMessage)` with `AutomaticTaskTemplateIds.UpdateMainTranslationMemories` and/or `AutomaticTaskTemplateIds.GenerateTargetTranslations`, on a worker thread, with the project's own task settings; progress goes to the page as `batchProgress` events and the outcome as `batchFinished`; `FileBasedProject.Save()` afterwards; task reports saved with `SaveTaskReportAs(id, path, ReportFormat.Html)` to `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>`.
- Refused while any file of the project has unsaved changes in the Editor (the tasks use the saved files).
- After *Generate Target Translations*, Fidelis checks that each expected target file was written during the run and reports missing ones. *Harness H1–H3b, C1–C6, F5–F7.*

## Termbase access (including GroupShare)

`TradosTerminology` opens each enabled project termbase with `TerminologyProviderManager.Instance.GetTerminologyProvider(uri)`, where the URI is built as Trados builds it (`sdltb.` + termbase path, e.g. `sdltb.https://server/\%\Termbase` or `sdltb.file://C:/…`; `TerminologyTests`). It initializes the provider with the login Trados stores, reads its languages, and searches each source segment with `Search(text, source, target, searchDepth, SearchMode.Fuzzy, true)` using the project's `TermRecognitionOptions` (minimum match value, default 70; search depth 1–500, default 200), then `GetEntry` for the approved target terms. QA writes nothing to termbases; the *Termbases* screen changes entries of local termbases only when the user saves or confirms ([Termbase management](../features/termbases.md)). *Harness T1–T2; GroupShare search verified in Trados in an earlier version (screenshot from the user).* See [GroupShare](groupshare.md).

## Trados QA settings and severities

A project's QA Checker settings (stored in the `.sdlproj`) become a read-only QA profile ([`src/qa/tradosQaSettings.ts`](../../src/qa/tradosQaSettings.ts)): enabled checks, regular-expression rules (with Trados' own conditions `TargetAndSource`, `TargetNotSource`, `SourceNotTarget`, `SourceOnly`, `TargetOnly`, `DifferentCount`), wrong word pairs, length and punctuation options. Severities stored as 0/1/2/3 map to Error/Warning/Note/Unspecified (as `Sdl.Verification.QAChecker.dll` `QAHelper.GetSeverity` does); Fidelis maps Error → error, Warning → warning, Note and Unspecified → info. *Harness P1–P3.*

Project templates (`.sdltpl`) are listed from the Trados templates folder for information; Fidelis never creates projects from them.

## Bridge methods

All methods are handled in `HostBridge.OnWebMessageReceived` / `Handle`. *Read* means no change anywhere; *write* means a change the user started.

| Method | Kind | Purpose |
|---|---|---|
| `getHostInfo` | read | Trados and plug-in versions |
| `listProjects` | read | Every Trados project, the current one marked |
| `getProject` | read | Snapshot of one project: files, Editor state, resources, status |
| `getRoots`, `listFolder`, `readFile`, `fingerprint` | read | Files of the selected project's folder (and templates), read-only; SHA-256 |
| `getDocumentSegments` | read | Segments of a file open in the Editor (unsaved edits included) |
| `getFileSegments` | read | Segments of a closed `.sdlxliff` through the SDK |
| `searchTerms` | read | Termbase search for a batch of source texts |
| `listTermbases`, `indexTermbase`, `getTermbaseEntries`, `getTermbaseEntry` | read | Termbase management: the project's termbases with languages, fields and rights; the entry numbers of every entry or of a search, in a language index's order (Trados' SDK has no paging or cursor: the index search asks for more hits than any termbase has), with Trados' count; entries in full by number, at most 200 a request; one entry in full |
| `editTermbaseEntry`, `deleteTermbaseEntry` | write | Change or delete an entry of a local termbase (checked unchanged, termbase backed up, MultiTerm object model) |
| `dumpTermbase` | read | The whole termbase as MultiTerm XML: Trados' export (`ITerminologyExport`) for local termbases; for GroupShare, whose provider has no export, every entry read through the provider; with the entry count Trados gives |
| `copyTermbaseFile` | write (file) | A copy of a local termbase file into a folder (never over a file) |
| `applyTermbaseSync` | write | An approved synchronization: backup, changes and deletions with MultiTerm's object model (local termbases), new entries through `ITerminologyImport`, results read back |
| `readTermbaseFile`, `convertWorkbook` | read | An uploaded .sdltb read through Trados (temporary copy); an uploaded .xls converted to .xlsx by Excel |
| `addInTrados`, `editInTrados` | write (user) | Trados' termbase editor in a modal window (local and GroupShare); the reply comes once the user closed it, with the entry read back |
| `openInMultiTerm` | UI | Start MultiTerm 2024 with a local termbase |
| `openInEditor` | UI | Open the file in the Editor and select a segment |
| `updateSegment` | write | Replace a segment's target and/or status in an open document |
| `saveDocument` | write | Save an open document |
| `editFile` | write | Replace targets and/or statuses in a closed `.sdlxliff` (verified, backed up) |
| `runBatchTasks` | write | Update Main TMs, Generate Target Translations |
| `saveReport` | write | Save a generated report to the chosen folder (never overwrites; `name (2).xlsx`) |
| `printToPdf` | read | Print the page to PDF (A4 landscape) for PDF reports |
| `pickFolder`, `revealInFolder`, `logOpenFolder` | UI | Windows folder dialog / Explorer |
| `aiKeyStatus`, `aiStoreKey` | read / write | API key hint; store or remove an encrypted key |
| `aiAccountStatus`, `aiConnectAccount`, `aiCancelConnect`, `aiDisconnectAccount` | read / write | Sign in with ChatGPT |
| `aiRequest`, `aiCancel` | network | One AI provider request (credential added by the host); cancel it |
| `logWrite`, `logRead`, `logStatus`, `logClear`, `logSettings`, `diagnosticInfo`, `logTestError` | log | Diagnostic log and system information |

## SDK limitations that shape the design

- The SDK gives no way to read the Editor's in-memory content of a file that is **not** open; closed files are read from disk (saved state). QA therefore always checks saved files and says so for files with unsaved changes.
- Editing a closed file requires the File Type Support Framework round trip; Fidelis verifies the result before replacing the file because the framework rewrites the whole file.
- Terminology providers need Trados' stored credentials; Fidelis cannot search a GroupShare termbase outside Trados (browser preview).
- Trados' termbase providers are handed out wrapped in the SDK's adapters (`Sdl.Terminology.TerminologyProvider.Core.Adapters.InternalToPublic`, the provider in a field). The GroupShare provider (`ServerBasedTerminologyProvider`) does not implement `ITerminologyExport`; it and the file provider implement Trados' own `ITermbaseViewerTerminologyProvider` (`DeleteEntry`, `AccessPermissions`, `InitTermbaseInfo`), which is not in the SDK. Fidelis reaches it by reflection (`TradosProviderInternals`) for GroupShare deletion, rights and the entry count only.
- `ITerminologyProvider` is read-only. Entries are added (local and GroupShare) and GroupShare entries edited with Trados' own termbase editor, `ITerminologyProviderViewerWinFormsUI` from `TerminologyProviderManager` (`AddTerm`, `AddAndEditTerm`, `EditTerm`, `SaveTerm`); it runs only in Trados' process and has no delete. Local entries are also edited and deleted with MultiTerm's object model, which fails in native code saving a new entry and reaches GroupShare only with the user's password ([Termbase management](../features/termbases.md#what-fidelis-can-and-cannot-change)).
- Batch tasks run with the project's own settings; Fidelis cannot change task settings and does not try.
