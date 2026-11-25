# Compatibility matrix

## Platforms

| Component | Supported | Tested |
|---|---|---|
| Trados Studio | 2024 (Studio18), manifest range 18.0–18.9 | 18.1.4.6694 only |
| Trados Studio 2022 or earlier | not supported (different assemblies) | — |
| Trados Live / cloud projects | not supported | — |
| GroupShare | through Trados (termbase search, TM update by batch task) | server resources listed; termbase search seen working in real Trados against a GroupShare termbase in an earlier version (user screenshot, before 0.17); not re-checked on 0.18.0 |
| Windows | 10, 11 | Windows 11 Pro 10.0.26200 |
| .NET Framework | 4.8 (plug-in) | 4.8 |
| WebView2 | Trados' copy / the Evergreen runtime | the copy on the test PC |
| Node.js (development) | 20.19 or later | 24.15.0 |

## Features per host

| Feature | Trados plug-in | Browser preview | Demo mode |
|---|---|---|---|
| Project list | all Trados projects | `Reference Files` | fictional |
| QA rule-based checks | yes | yes | simulated |
| Termbase check | yes | skipped | simulated |
| Editor documents (live) | yes | — | — |
| Edit translations, status | yes | — | — |
| Batch tasks | yes | — | — |
| Reports Excel / CSV / HTML | saved to folder | download | download |
| PDF report | yes | — | host-dependent |
| AI review | yes | — | simulated |
| Fix with AI | yes | — | simulated |
| Sign in with ChatGPT | yes | — | simulated |
| Diagnostic log | file | browser storage | browser storage |

## File types

| File | Read | Written |
|---|---|---|
| `.sdlproj`, `.sdltpl` | yes (metadata, settings, QA settings) | never |
| `.sdlxliff` | yes (all segments, tags, statuses, comments, match origin) | only for user edits, status changes, Fix with AI |
| Source workbooks `.xlsx` (Bilingual Excel) | yes (row, cells, Task ID, Review Note, Length Limit) | never |
| Other source formats | the bilingual file is checked; the native file is not read | never |
| `.sdlftsettings` | yes (desktop) | never |
| Trados task reports, packages | listed | never |

## Languages

Languages: every language Trados Studio 2024 offers (889), with what QA does for each, is in the [language compatibility matrix](language-compatibility.md), generated from the code (`npm run languages:matrix`): Trados recognition, locale data, script, direction, word spacing, specialized rules and test coverage. Every language runs every segment check as target and as source in `tests/markets.test.ts`; `tests/languages.test.ts` has representative cases across writing systems and regional variants.

Right-to-left text is displayed with the browser's bidirectional support; bidirectional control marks are not treated as spaces.

## AI providers

See [AI providers](../integrations/ai-providers.md#compatibility-matrix). Summary: 9 providers implemented and tested with mocked answers; none verified with successful live inference; OpenAI's API-key path reached the provider in real Trados.
