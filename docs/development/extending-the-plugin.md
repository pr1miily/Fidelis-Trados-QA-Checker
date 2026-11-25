# Extending Fidelis

Step-by-step recipes for the most common changes. Each recipe lists every place the change must reach. Run `npm test` (and `npm run plugin:test` for plug-in changes) before committing.

## Add a QA check

Example: a check `punctuation.quotes` that reports straight quotes in French targets.

1. **Catalog** — add the definition to the category in [`src/qa/checkCatalog.ts`](../../src/qa/checkCatalog.ts):
   ```ts
   {
     id: 'punctuation.quotes',
     categoryId: 'punctuation',
     label: 'Straight quotes',
     description: 'Straight quotes (") in French translations, which use « ».',
     defaultEnabled: true,
     defaultSeverity: 'warning',
   },
   ```
   The check now appears on *QA Configuration* with its switch and severity; saved profiles get it with its default (`normalizeConfiguration`).
2. **Implementation** — add a `SegmentCheck` to [`src/qa/engine/segmentChecks.ts`](../../src/qa/engine/segmentChecks.ts) and register it in `SEGMENT_CHECKS`:
   ```ts
   const straightQuotes: SegmentCheck = (segment, context) => {
     if (languageOf(context.targetLanguage) !== 'fr') return [];
     const target = maskTagsAndUrls(segment.target);
     const hits = rangesOf(target, /"/g);
     if (hits.length === 0) return [];
     return [
       {
         checkId: 'punctuation.quotes',
         message: 'Straight quotes',
         detail: `The translation has ${plural(hits.length, 'straight quote')}.`,
         expected: 'Use « » with no-break spaces, as French typography requires.',
         targetHighlights: hits,
       },
     ];
   };
   ```
   Use `maskTags` / `maskTagsAndUrls` so tags and URLs are never searched; return highlights so the UI can mark the problem; return a `suggestion` only when it is certainly right.
3. **Stage** — nothing to do: the engine runs every enabled check of a category in that category's stage. A new *category* also needs an entry in `SCAN_ORDER` ([`localQaEngine.ts`](../../src/services/local/localQaEngine.ts)), `QaCategoryId` ([`src/models/qaConfig.ts`](../../src/models/qaConfig.ts)), the short label table in `checkCatalog.ts` and an icon in [`src/ui/categoryIcons.ts`](../../src/ui/categoryIcons.ts).
4. **Trados mapping** — if a QA Checker setting corresponds, map it in [`tradosQaSettings.ts`](../../src/qa/tradosQaSettings.ts).
5. **Built-in profiles** — decide whether *Quick check* should include it ([`builtInProfiles.ts`](../../src/qa/builtInProfiles.ts)).
6. **Tests** — add cases to `tests/segmentChecks.test.ts`: at least one true positive, one correct translation that must not be flagged, and one per language rule. `tests/catalog.test.ts` fails if the catalog and `SEGMENT_CHECKS` disagree.
7. **Docs** — add the rule to the [rule reference](../features/qa-engine.md).

Checks across segments (like consistency) go in [`projectChecks.ts`](../../src/qa/engine/projectChecks.ts) and are called from the engine's project stage.

## Add a language rule

Market tables are in [`src/qa/markets.ts`](../../src/qa/markets.ts): `END_MARKS`, `OPTIONAL_FULL_STOP`, `IN_WORD_MARKS`, `OPENING_MARKS`, `NO_CAPITALS`, `DOTTED_CAPITAL_I`, `FRENCH_SPACING`, `NO_WORD_SPACES`, `FRENCH_OPTIONAL_BEFORE`. Add the language code to the right table, extend `marketRules` if the *Target markets* panel should explain it, and add a test to `tests/markets.test.ts`. Number separators and scripts come from CLDR and need no table.

## Add an AI provider

1. Add the id to `AiProviderId` ([`src/models/ai.ts`](../../src/models/ai.ts)).
2. Add the provider to `AI_PROVIDERS` in [`src/services/ai/providers.ts`](../../src/services/ai/providers.ts): label, key hint, endpoints, why there is no account sign-in, console URL; request building, model-list parsing and error mapping (most providers can use the OpenAI-compatible path).
3. Allow its official origins in the gateway: `Origins` in [`AiGateway.cs`](../../plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs); set the key header in `KeyHeader` if it is not a bearer token.
4. Add it to the demo list (`src/services/mock`).
5. Tests: `tests/aiProviders.test.ts` (request, model list, errors) and `AiGatewayTests.cs` (origins and look-alike hosts are refused).
6. Docs: [AI providers](../integrations/ai-providers.md). Mark it *Unverified* until it has been tested with a real key.

## Add a bridge method

1. Page: call it through `call('methodName', params)` in [`src/services/platform.ts`](../../src/services/platform.ts) or a Trados service; set a longer time limit there if it can take more than 20 s.
2. Contract types in [`src/services/trados/types.ts`](../../src/services/trados/types.ts).
3. Plug-in: a `case` in `HostBridge.Handle` and in `ComponentOf` (log component). Validate every parameter. Use `RunInBackground` for slow work. Never accept paths outside `ReadOnlyFileAccess`'s allowed roots.
4. Log failures with `MartellLog.Error` and return the reference.
5. Tests: `tests/trados.test.ts` with the fake bridge; a plug-in test if the method has logic.
6. Docs: the method table in [Trados SDK integration](../integrations/trados-sdk.md#bridge-methods) and the count in [Architecture overview](../architecture/overview.md).

## Add a setting

1. Field in `AppSettings` ([`src/models/settings.ts`](../../src/models/settings.ts)) and its default in [`src/config/defaults.ts`](../../src/config/defaults.ts). Stored settings are merged with the defaults on load, so old installations get the default.
2. Control in [`SettingsScreen.tsx`](../../src/screens/settings/SettingsScreen.tsx) calling `updateSettings`.
3. Docs: [Configuration reference](configuration.md).

## Add a report column or format

Formatters are in [`src/qa/reportFormatters.ts`](../../src/qa/reportFormatters.ts) (`issueTable` is shared by CSV, Excel and HTML). New text cells must go through the CSV escaping; Excel cells are inline strings. A new format also needs `ReportFormat`, the Reports screen options and, inside Trados, the extension in `HostBridge.ReportExtensions`. Tests: `tests/reports.test.ts`.

## Rules for every change

- QA stays read-only. Only user actions write, through the existing write paths, with confirmation where data changes outside Fidelis.
- No credentials in the page, logs, reports or exports.
- A check that cannot run is reported as not run.
- Errors shown to the user carry a log reference.
- Keep text plain and short; update the docs in the same change.
