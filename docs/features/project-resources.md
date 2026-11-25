# Project resources and Trados batch tasks

Source: [`plugin/Studio2024/Martell.TradosPlugin/TradosProjectReader.cs`](../../plugin/Studio2024/Martell.TradosPlugin/TradosProjectReader.cs), [`TradosTerminology.cs`](../../plugin/Studio2024/Martell.TradosPlugin/TradosTerminology.cs), [`HostBridge.cs`](../../plugin/Studio2024/Martell.TradosPlugin/HostBridge.cs) (`runBatchTasks`), [`src/services/trados/tasks.ts`](../../src/services/trados/tasks.ts).

## Translation resources

*Projects → Translation resources* lists what the project uses, from `FileBasedProject.GetTranslationProviderConfiguration` and `GetTermbaseConfiguration` (inside Trados) or from the `.sdlproj` (browser preview):

| Column | Meaning |
|---|---|
| Resource | Name (translation memory, MT provider, termbase) |
| Type | Translation memory, Translation provider (MT or plug-in), Termbase |
| Location | Local file, Server (GroupShare host name), Cloud, Plug-in |
| Languages | All languages or a target language |
| Availability | *Found* / *Missing* for local files (existence only); *Not checked* for server, cloud and plug-in resources |
| Used by QA | *Yes* for enabled termbases (searched by the termbase check); *No* for TMs and MT |

Fidelis does not connect to translation memories, MT providers or plug-ins and does not look anything up in a TM during QA.

## Termbases

The termbase check (`terminology.termbase`, see the [rule reference](qa-engine.md#terminologytermbase--termbase-terms)) searches the project's **enabled** termbases inside Trados:

1. `TradosTerminology.cs` builds the provider URI as Trados does (for a local termbase `sdltb.file:///…`; for GroupShare `sdltb.https://server/\%\Termbase`) and opens it with `TerminologyProviderManager.Instance.GetTerminologyProvider(uri)`. GroupShare uses the login Trados has stored.
2. Each distinct source text is searched with `Search(..., SearchMode.Fuzzy, true)` and the project's term recognition options (minimum match value, default 70; search depth, default 200). Entries are read with `GetEntry`.
3. Hits are returned to the page, which checks whether one of the approved target terms is in the translation.

- One request per distinct source text: large projects on a remote GroupShare server take longer.
- Nothing is written to termbases.
- If a termbase cannot be opened or searched, the run log says why and the check is reported as *not run*.
- Outside Trados the check is skipped (*Termbase lookups need the Fidelis plug-in in Trados Studio*).

## Trados batch tasks

*Projects → Trados batch tasks → Update TM & generate targets* (inside Trados only) runs two Trados automatic tasks on the project's translatable target files, or only on the files selected in *Projects → Files*:

1. **Update Main Translation Memories** (`AutomaticTaskTemplateIds.UpdateMainTranslationMemories`)
2. **Generate Target Translations** (`AutomaticTaskTemplateIds.GenerateTargetTranslations`)

```mermaid
sequenceDiagram
  participant U as User
  participant P as Fidelis page
  participant B as HostBridge
  participant T as Trados (FileBasedProject)
  U->>P: Update TM & generate targets
  P->>U: Confirmation (files, tasks)
  U->>P: Confirm
  P->>B: runBatchTasks(projectId, fileIds)
  B->>B: Refuse if a project file has unsaved Editor changes
  B->>T: RunAutomaticTasks(fileIds, [UpdateMainTM, GenerateTargets], onProgress, onMessage)
  T-->>B: progress, messages
  B-->>P: batchProgress events
  B->>T: Save project, SaveTaskReportAs (HTML)
  B->>B: Check every expected target file was written during the run
  B-->>P: batchFinished (status, per-task errors/warnings/messages, targets created / missing, report paths)
```

- The project's own task settings are used; Fidelis passes no task settings.
- Fidelis asks for confirmation and refuses to start while a file of the project has unsaved changes in the Trados Editor (*Save it in the Trados Editor first*), because the tasks use the saved files.
- Progress and, per task, status, errors, warnings and messages are shown on the batch card.
- **Output check:** each expected target file (the bilingual file's path without `.sdlxliff`) must have been written during the run. Missing targets are listed and the run is reported as *finished with missing targets*, not as a success.
- Trados' task reports are saved as HTML in `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>\` and can be opened from the card.
- Translation units go to the TMs set to *update* in the project. A GroupShare TM is updated on the server; read-only providers (word lists, MT) are not.
- The result is recorded on the current QA run (`QaRun.batch`), so *Corrected in QA* can say which corrected files got a new target.

**These tasks write to the project:** they update translation memories and create target files. They run only when the user confirms them. Run them on a copy of the project when testing.

## Verification

| What | How verified |
|---|---|
| Resource listing, availability | Harness; demo data; real project list in Trados (diagnostic log) |
| Termbase search through Trados providers | Trados: seen working in real Trados against a GroupShare termbase in an earlier version (user screenshot, before 0.17); not re-checked on 0.18.0. Automated against a fake lookup (`tests/terminology.test.ts`); harness. |
| Batch tasks: events, progress, result | Automated (`tests/trados.test.ts`, batch events); harness. Not yet run in a real Trados session during this audit. |
