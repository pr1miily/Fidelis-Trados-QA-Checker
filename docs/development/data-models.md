# Data models

All shared types are in [`src/models/`](../../src/models) (type definitions only, no code). The engine's internal types are in [`src/qa/engine/types.ts`](../../src/qa/engine/types.ts); the bridge contract is in [`src/services/trados/types.ts`](../../src/services/trados/types.ts).

```mermaid
classDiagram
  class TradosProject {
    id, name, projectFilePath
    sourceLanguage, targetLanguages[]
    files: ProjectFile[]
    resources: ProjectResource[]
    qaProfileId, template, tasks, assets, warnings
  }
  class ProjectFile {
    id, name, path, targetLanguage
    wordCount, segmentCount, lockedSegments
    confirmation: ConfirmationStatistics
    sourceWorkbook, targetWorkbook, editorState
  }
  class QaProfile {
    id, name, builtIn
    configuration: QaConfiguration
  }
  class QaConfiguration {
    checks: Record~checkId, CheckSetting~
    scope: QaScope
    customRules: CustomCheckRule[]
  }
  class QaRun {
    id, number, projectId, profileId
    status, aiAssisted
    summary: QaRunSummary
    files: FileQaResult[]
    checks: CheckOutcome[]
    corrections: QaCorrection[]
    batch
  }
  class QaIssue {
    id, runId, fileId, segmentId, paragraphUnitId
    checkId, categoryId, severity, origin
    message, detail, expected, suggestion
    source, target, highlights
    status, note, ignoredByRuleId
    aiConfidence, aiModel
  }
  class IgnoreRule {
    kind, checkId, source, target, text, fileName, projectId
  }
  class ReportRecord {
    runId, format, fileName, outputPath, options
  }
  TradosProject "1" --> "*" ProjectFile
  QaProfile "1" --> "1" QaConfiguration
  QaRun "1" --> "*" QaIssue
  QaRun --> TradosProject : projectId
  QaRun --> QaProfile : profileId
  QaIssue --> ProjectFile : fileId
  IgnoreRule ..> QaIssue : suppresses
  ReportRecord --> QaRun : runId
```

## Project (`project.ts`)

| Type | Purpose | Key fields |
|---|---|---|
| `SegmentConfirmationLevel` | Trados segment status | `notTranslated`, `draft`, `translated`, `translationRejected`, `translationApproved`, `signOffRejected`, `signedOff` |
| `TradosProject` | A project loaded read-only | `id`, `name`, `projectFilePath`, `sourceLanguage`, `targetLanguages`, `customer`, `createdAt`, `createdBy`, `dueDate`, `status`, `files`, `resources`, `translationMemories`, `termbases`, `machineTranslation`, `template`, `qaProfileId`, `tasks`, `assets`, `warnings`, `source` (`trados` \| `files`) |
| `ProjectFile` | One target bilingual file | `id` (`f_<languageFileGuid>`), `name`, `path`, `targetLanguage`, `wordCount` (+ `wordCountSource`), `segmentCount`, `lockedSegments`, `confirmation`, `lastModified`, `sizeBytes`, `fileType`, `readMode`, `sourceWorkbook`, `targetWorkbook`, `editorState` (`open` \| `unsaved`) |
| `SourceWorkbookInfo`, `WorksheetInfo` | Bilingual Excel source/target workbook | sheets, headers, rows, source/target columns, filled cells |
| `ProjectResource` | TM, MT provider or termbase | `kind`, `location` (`local`, `server`, `cloud`, `plugin`), `name`, `scope`, `enabled`, `availability` (`found`, `missing`, `notChecked`), `usedByQa`, `uri`, `server` |
| `ProjectAsset`, `ProjectTaskInfo`, `ProjectTemplateRef` | Reports and packages, Trados tasks, template | |
| `ProjectSummary` | Entry in project lists | `totals`, `lastOpenedAt`, `currentInTrados`, `error`, `neverOpened`, `lastRun` |

## QA configuration (`qaConfig.ts`)

| Type | Purpose |
|---|---|
| `QaCategoryId` | `spacing`, `numbers`, `punctuation`, `tags`, `specialCharacters`, `placeholders`, `capitalization`, `repeatedWords`, `length`, `untranslated`, `terminology`, `custom`, `ai` |
| `QaCheckDefinition`, `CheckOptionDefinition` | Catalog entry and its options (`number`, `boolean`, `text`, `select`) |
| `CheckSetting` | `{ enabled, severity, options }` per check in a profile |
| `CustomCheckRule` | `id`, `name`, `description`, `enabled`, `severity`, `matchMode` (`text`, `wholeWord`, `regex`), `caseSensitive`, `sourcePattern`, `targetPattern`, `condition` (`targetMatches`, `targetDoesNotMatch`), `targetLanguages`, `tradosCondition` |
| `QaScope` | `segmentStatuses`, `includeLockedSegments`, `skipRepetitions`, `skipExactMatches`, `skipPerfectMatches`, `targetLanguages` |
| `QaConfiguration` | `{ checks, scope, customRules }` |
| `QaProfile` | `id`, `name`, `description`, `builtIn`, `createdAt`, `updatedAt`, `configuration` |
| `IgnoreRule` | `kind` (`exactSegment`, `targetContains`, `file`, `project`), `checkId`, matching fields, `note`, `createdAt` |

## Results (`qaResult.ts`)

| Type | Purpose | Key fields |
|---|---|---|
| `QaIssue` | One finding | location (`fileId`, `fileName`, `targetLanguage`, `segmentNumber`, `segmentId`, `paragraphUnitId`), rule (`checkId`, `categoryId`, `severity`, `origin` `rule`\|`ai`), text (`message`, `detail`, `expected`, `source`, `target`, `sourceHighlights`, `targetHighlights`, `suggestion`), segment state (`segmentStatus`, `matchInfo`, `locked`, `comments`, `sourceRef`), review (`status` `open`\|`reviewed`\|`ignored`, `statusChangedAt`, `ignoredByRuleId`, `note`), context (`context.previous/next`, `relatedSegments`), AI (`aiConfidence`, `aiModel`) |
| `QaRun` | One run | `id`, `number`, project and profile ids/names, `startedAt`, `completedAt`, `status` (`completed`, `cancelled`, `failed`), `aiAssisted`, `summary`, `files`, `checks`, `engineMeta` (engine version, input fingerprints, `unchangedAfterRun`, `segmentsInScope`, notes), `fileScope`, `corrections`, `findingsResolved`, `batch` |
| `QaRunSummary` | Totals | files, segments, words, issues by severity, `ignoredByRules`, `checksRun`, `checksPassed`, `durationMs`, `byCategory` |
| `FileQaResult`, `CheckOutcome` | Per file, per check | status `passed` \| `warnings` \| `failed`; `passed` per check |
| `QaCorrection` | A segment corrected after the run | `by` (`edit` \| `ai`), `at` |
| `RunDigest` | Compact run reference for lists | |

`QaIssue` is read-only with respect to the project: `suggestion` is never applied automatically.

## Progress (`qaProgress.ts`)

`QaProgress`: `runId`, `runNumber`, `phase`, `percent`, `filesTotal`, `segmentsTotal`, `issuesFound`, `issuesBySeverity`, `elapsedMs`, `estimatedRemainingMs`, `recentIssues`, `stages` (`QaStage`: `id`, `label`, `status` `pending`\|`running`\|`done`\|`skipped`, `detail`), `currentStageId`, current file and check, files and segments processed, percentages, `log` (`QaLogEntry`: `at`, `level`, `message`), recent findings.

## AI (`ai.ts`)

`AiProviderId` (9 ids), `AiProviderInfo` (label, key hint, endpoints, account sign-in or why not, features, console URL), `AiModelInfo` (+ `AiReasoningInfo`), `AiSettings` (see [Configuration](configuration.md#ai-settings-aisettings)), `AiConnectionConfig`, `AiAuthMethod` (`apiKey` \| `account`), `AiAccountStatus` (`supported`, `connected`, `expired`, `email`, `planUsage`, `message`), `AiConnectionStatus`, `AiFeatureId`, `AiUsageLimits`, `AiConnectionTestResult`, `AiUsageSnapshot`.

## Reports (`report.ts`)

`ReportFormat` (`xlsx`, `csv`, `html`, `pdf`), `ReportOptions` (six includes + `statuses` `all`\|`open`\|`excludeIgnored`), `ReportRequest`, `ReportRecord` (`outputPath`, `saved`, `sizeBytes`, `issueCount`).

## Settings (`settings.ts`)

`AppSettings`, `SessionState`, `MockRunSpeed`. See [Configuration reference](configuration.md).

## Engine types (`src/qa/engine/types.ts`)

| Type | Purpose |
|---|---|
| `EngineText` | `{ text, tags: EngineTag[] }`: segment text with tag positions |
| `EngineTag` | `start`, `end`, `text`, `key` (identity), `kind` (`start`, `end`, `standalone`), `formatting`, `placeholder` |
| `QaSegment` | A segment as the engine sees it: `fileId`, `fileName`, `number`, `id`, `paragraphUnitId`, `source`, `target`, `status`, `locked`, `origin`, `percent`, `matchInfo`, `comments`, `sourceRef` |
| `QaFileInput` | A file read for a run: ids, languages, `mode` (`bilingual` or `workbook`), `segments`, `inputPaths` (fingerprinted), `notes` |
| `Finding` | What a check returns: `checkId`, `message`, `detail`, `expected`, highlights, `suggestion`, `relatedSegments`, `confidence`, `aiModel` |
| `SegmentCheck` | `(segment, context) => Finding[]` with `context = { sourceLanguage, targetLanguage, options }` |

## Bridge contract (`src/services/trados/types.ts`)

Request/response shapes of the 35 bridge methods (snapshots, tokens of Editor segments, edit requests with signatures and slot texts, batch events). Listed in [Trados SDK integration](../integrations/trados-sdk.md#bridge-methods).
