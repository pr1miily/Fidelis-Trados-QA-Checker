# Configuration reference

Every setting, where it is stored, its default and the control that changes it. Factory defaults are in [`src/config/defaults.ts`](../../src/config/defaults.ts); check defaults in [`src/qa/checkCatalog.ts`](../../src/qa/checkCatalog.ts).

## Application settings (`AppSettings`)

Storage key `settings`. Screen: *Settings*. Saved automatically.

| Key | Type | Default | UI control |
|---|---|---|---|
| `openLastProjectOnStartup` | boolean | `true` | General → *Open the last project on startup* |
| `defaultProfileId` | string | `project` (each project's Trados QA settings) | General → *Default QA profile* |
| `profileSettingVersion` | number | `2` | internal (migration marker) |
| `languageDisplay` | `code` \| `name` | `code` | General → *Language display* |
| `theme` | theme id | `martell-dark` | Appearance → *Theme*; command palette |
| `tableDensity` | `comfortable` \| `compact` | `comfortable` | Appearance → *Table density* |
| `sidebarCollapsed` | boolean | `false` | Appearance → *Collapse the sidebar*; `Ctrl+B` (not in Trados) |
| `autoAdvanceAfterReview` | boolean | `true` | Results & review → *Move to the next issue after review* |
| `confirmBeforeIgnore` | boolean | `false` | Results & review → *Confirm before ignoring issues* |
| `showWhitespace` | boolean | `false` | Results & review → *Always show whitespace* |
| `tmLookup` | boolean | `false` | Results & review → *Translation memory lookup* |
| `termLookup` | boolean | `false` | Results & review → *Termbase lookup* |
| `defaultReportFormat` | `xlsx` \| `csv` \| `html` \| `pdf` | `xlsx` | Reports → *Default report format* |
| `defaultReportFolder` | string (environment variables expanded by the plug-in) | `%USERPROFILE%\Documents\Fidelis Reports` | Reports → *Default output folder* |
| `mockRunSpeed` | `fast` \| `realistic` \| `slow` | `realistic` | Demo data → *Simulated QA run speed* |

## Session (`SessionState`)

Storage key `session`: `lastProjectId`, `activeProfileId`, `lastRunByProject` (last viewed run per project). Restored at start.

## AI settings (`AiSettings`)

Storage key `aiSettings`. Screen: *AI Settings*. Credentials are **not** here (see [Authentication](../features/authentication.md)).

| Key | Default | UI control |
|---|---|---|
| `enabled` | `false` | *Enable AI assistance* |
| `provider` | `anthropic` | *Provider* (+ *Set as default*) |
| `method` | `apiKey` | *Sign in with* (OpenAI) |
| `model` | `''` (none assumed) | *Model* |
| `endpoint` | `''` | *Region*, *Endpoint URL*, *Workspace ID* |
| `reasoning` | `''` (model default) | *Reasoning* |
| `fallbackToApiKey` | `false` | *Offer my OpenAI API key when the ChatGPT plan cannot be used* |
| `models` | `{}` | last model per connection, restored when switching back |
| `connections` | `{}` | settings of the providers that are not the default |
| `approvedProviders` | `[]` | content approval dialog; *Withdraw text sharing* |
| `segmentsToSend` | `flaggedOnly` | *Segments to review* |
| `includeContext` | `true` | *Include neighbouring segments as context* |
| `batchSize` | `25` | *Segments per request* |
| `features.mistranslation`, `omissionsAdditions`, `terminology`, `suspicious`, `explanations`, `suggestions` | `true` | *AI functions* |
| `features.contextualComparison` | `false` | *AI functions* |
| `limits.requestTimeoutSeconds` | `300` (10–1800) | *Time limit per request* |
| `limits.maxSegmentsPerRun` | `2000` | *Max segments per QA run* |
| `limits.maxRequestsPerMinute` | `60` | *Max requests per minute* |
| `limits.monthlyTokenBudget` | `2000000` | *Monthly token budget* |
| `limits.stopWhenBudgetReached` | `true` | *Skip AI checks when a limit is reached* |
| `apiKeyHint`, `lastTest` | from the host | read-only display |

Storage key `aiUsage`: `{ month, tokens, requests, segments }`, reset each month.

## QA profiles

Storage key `userProfiles` (user profiles; built-in and Trados profiles are generated). Each profile holds a `QaConfiguration`:

- `checks[checkId]`: `{ enabled, severity, options }`. Every check and option, with defaults, is in the [rule reference](../features/qa-engine.md#rule-summary).
- `scope`: `segmentStatuses` (all seven), `includeLockedSegments` (`false`), `skipRepetitions` (`false`), `skipExactMatches` (`false`), `skipPerfectMatches` (unset = `false`), `targetLanguages` (`[]` = all).
- `customRules`: see [Custom rules](../features/qa-engine.md#custom-rules-and-trados-qa-checker-rules).

## Other stored data

All keys below are in `localStorage` with the prefix `martell.local.v1.` unless noted.

| Key | Content |
|---|---|
| `runs` | Run history and review state (findings of large runs are kept in IndexedDB `martell-local`, store `issues`) |
| `ignoreRules` | Ignore rules |
| `reports` | Generated report records |
| `lastOpened` | Recent projects |
| `chatgptPlanWelcomeShown` | The *You're using your ChatGPT plan* notice was shown |
| `martell.demoMode` (no prefix) | `1` when demo data is on |
| `martell.issuePanelWidth` (no prefix) | Width of the issue details panel |
| `martell.diagnostics.log`, `martell.diagnostics.settings` (no prefix) | Browser-preview log and its settings |
| `tqa.v1.*` (no prefix) | Demo-mode data of the mock services |

*Settings → Local data / Data source → Reset app data* clears the `martell.local.v1.` keys. *Settings → Demo data → Reset demo data* restores the demo data.

Storage location per host: Trados plug-in `%LOCALAPPDATA%\Martell.TradosPlugin\WebView2` (WebView2 profile); browser preview: the browser profile.

## Files on disk (Trados plug-in)

| Path under `%LOCALAPPDATA%\Martell.TradosPlugin\` | Content |
|---|---|
| `WebView2\` | WebView2 profile (the storage above) |
| `ai\<provider>.key` | API keys (DPAPI) |
| `ai\openai.account`, `ai\chatgpt-host-id` | ChatGPT sign-in: tokens and the issued client id (DPAPI); host id |
| `logs\fidelis-yyyyMMdd.jsonl` (`martell-…` of earlier versions are still read and cleaned up), `logs\logging.json` | Diagnostic log and its settings (`RetentionDays` 30, `MaxFileMegabytes` 5, `MinimumLevel` Info) |
| `backups\<project>\` | File backups before edits (newest 20 per file) |
| `task-reports\<project>\` | Trados batch-task reports (HTML) |

## Environment variables

| Variable | Used by | Effect |
|---|---|---|
| `MARTELL_REFERENCE_DIR` | browser preview | Location of the `Reference Files` folder |
| `MARTELL_SETTINGS_DIR` | browser preview | Location of the `Settings & Templates` folder |
| `MARTELL_DEVTOOLS_PORT` | Trados plug-in (set by `npm run trados:debug`), MCP server | DevTools protocol port of the Fidelis views for live testing; unset in normal use ([Live testing](live-testing.md)) |
| `MARTELL_PDF_BROWSER` | `npm run docs:pdf` | Chromium browser that prints the PDFs (default: Microsoft Edge) |
| `%USERPROFILE%` etc. in the report folder | Trados plug-in | Expanded when a report is saved |

## Build-time constants

`__MARTELL_VERSION__` (from `package.json`) and `__MARTELL_BUILT_AT__` are injected by Vite (`vite.config.ts`). `vite build --mode plugin` writes the plug-in UI with stable file names.
