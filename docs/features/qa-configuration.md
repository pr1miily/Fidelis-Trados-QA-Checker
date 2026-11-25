# QA configuration

A **QA profile** decides which checks run, with which severity and options, on which segments, plus the custom rules. This page covers the *QA Configuration* screen, profiles, scope, custom rules, ignore rules and the project languages. The rules themselves are documented in the [QA engine reference](qa-engine.md).

Screen: *QA Configuration* (`Ctrl+5`). Shortcuts on this screen: `/` search checks, `Ctrl+S` save the profile.
Source: [`src/screens/config/`](../../src/screens/config), [`src/qa/configuration.ts`](../../src/qa/configuration.ts), [`src/qa/builtInProfiles.ts`](../../src/qa/builtInProfiles.ts), [`src/qa/ignoreRules.ts`](../../src/qa/ignoreRules.ts), [`src/qa/tradosQaSettings.ts`](../../src/qa/tradosQaSettings.ts).

![QA Configuration (demo data)](../images/qa-configuration.png)

## Screen layout

| Area | Content |
|---|---|
| Header | Active profile, *Load profile*, *Save profile*, more profile actions (*Reset to Default*, save as a copy), search (`/`). |
| Category cards | One card per category with a master switch and the count of enabled checks. Each check: switch, severity (Error / Warning / Info), description, options (numbers, switches, text, lists) and an example where one exists. AI checks show that they need AI assistance. |
| Custom checks | The profile's custom rules and imported Trados rules; *Add custom check*. |
| Scope | *Which segments are checked*: statuses, *Include locked segments*, *Skip 100% and context matches*, *Check repetitions only once*, target languages. |
| Ignore rules | Every ignore rule with its scope, check and note; *Remove ignore rule*. |
| Project languages | The language rules applied to the source and each target language of the project (number format, script, direction, punctuation and spacing notes), and every language Trados offers. |
| Trados QA settings | For a project profile: what was imported from the project (enabled checks, regular-expression rules, wrong word pairs, highlights). |

## Profiles

| Kind | Id | Can be changed |
|---|---|---|
| Project QA settings | `project` (resolves to `trados-<project>` per project) | No (read-only). Save a copy to change it. |
| Built-in: Default, Full QA (strict), Quick check, Software / UI strings | `builtin-*` | No. Save a copy. |
| User profiles | generated | Yes |

- The default profile for every opened project is set in *Settings → General → Default QA profile*. The factory default is *Project QA settings*: each project uses its own Trados QA settings, or *Default* when it has none.
- User profiles are stored per Windows user in the app's local storage (`userProfiles`), never in the project.
- A profile saved by an older version is completed with the checks and options added since (`normalizeConfiguration`), so new checks get their defaults.
- *Load profile* lists built-in, Trados and user profiles with their description.

Built-in profile contents and the Trados import mapping are in the [QA engine reference](qa-engine.md#built-in-profiles).

## Custom rules

*Add custom check* opens the rule dialog:

| Field | Values |
|---|---|
| Name | Shown as the finding's title. |
| Description | Shown as the expected behaviour in QA Results. |
| Severity | Error, Warning, Info |
| When the source contains (optional) | Pattern; empty = every segment |
| Flag the segment when the translation | *contains* / *does not contain* the translation pattern |
| Match mode | Text, Whole word, Regular expression |
| Case sensitive | on / off |
| Target languages | All, or a selection |

Examples (synthetic):

| Purpose | Source pattern | Condition | Translation pattern |
|---|---|---|---|
| Forbidden term | (empty) | contains | `cheap` |
| Brand name stays in English | `ExampleBrand` | does not contain | `ExampleBrand` |
| No straight apostrophe in French | (empty) | contains (regex) | `'` |

An invalid regular expression is reported when the profile is run (the rule is not run; the run continues). Imported Trados rules keep their Trados condition and are read-only in a Trados profile.

## Ignore rules

Ignore rules suppress findings of one check, now and in future runs. They are created from *QA Results* (*Add to ignore rules* in the issue details or the action menu) and listed in *QA Configuration → Ignore rules*.

| Scope | Suppresses the check when |
|---|---|
| This exact segment (`exactSegment`) | source and translation are exactly this text |
| Translation contains (`targetContains`) | the translation contains the given text |
| This file (`file`) | the finding is in this bilingual file |
| This project (`project`) | the finding is in this project |

A note is optional (*Why is this acceptable? e.g. "Client glossary term"*). Ignored findings keep the status *ignored* and the rule that ignored them; reports exclude them by default. *Settings → Results & review → Confirm before ignoring* asks before each ignore.

## Scope

See [Scope](qa-engine.md#scope). The scope is part of the profile.

## Project languages

The *Project languages* panel shows, for the source and each target language of the project, the number format (from CLDR, for example `1 234 567,89` for fr-FR), the script, *right to left* where it applies, and the notes that change checks (French spacing, Spanish `¿ ¡`, the end marks of the script, no word spaces, no capitals, Turkish `İ`). *All Trados languages* lists every language Trados Studio 2024 offers, searchable by code or name, with the same rules; a language without notes gets the language-neutral checks. The data is in [`markets.ts`](../../src/qa/markets.ts); see [Language rules](qa-engine.md#language-rules) and the [language compatibility matrix](../testing/language-compatibility.md).

## Persistence

| Item | Storage key | Scope |
|---|---|---|
| User profiles | `userProfiles` | per Windows user, per host |
| Ignore rules | `ignoreRules` | per Windows user, per host |
| Active profile, last run per project | `session` | per Windows user, per host |

Storage: `localStorage` with the prefix `martell.local.v1.` (large values in IndexedDB `martell-local`). See [Configuration reference](../development/configuration.md).
