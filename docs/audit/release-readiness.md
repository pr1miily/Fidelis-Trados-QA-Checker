# Release readiness — 0.21.0 (production readiness audit, 2026-11-11)

Scope: the whole plug-in (QA, review and editing, termbases, translation memories, analytics and delivery readiness, reports, AI, diagnostics), its build and its deployment in Trados Studio 2024. Method: code review, automated tests, a package check, an engine benchmark and read-only live sessions in Trados Studio 18.1.4.6694 on client projects and a GroupShare TM. **By instruction, nothing was edited, saved or deleted in real data:** TM write paths ran only on temporary TMs created through Trados' API. Details: [test results](../testing/test-results.md#0210-production-readiness-audit-2026-11-11), [defect register](defect-register.md#fixed-in-0210-and-its-production-readiness-audit-2026-11-11).

## 1. Readiness status: CONDITIONALLY READY

Ready for distribution for **QA, segment review and correction, termbases, and reading, searching, browsing, exporting and cleanup analysis of translation memories**. **TM editing and deletion** work on temporary TMs but have not run on a GroupShare TM (VER-06). **AI** stays optional and off by default (VER-01, DEF-03). **Company Portal deployment** is documented but not tested (VER-07).

## 2. Issues found and fixed

| ID | Severity | Issue | Root cause | Fix | Verification |
|---|---|---|---|---|---|
| DEF-68 | Critical | Trados refused to load the plug-in (*Assembly reference is not public*) | A reference to Trados' internal `Sdl.LanguagePlatform.TranslationMemoryImpl` for the TMX export of selected entries; Trados loads only plug-ins that use its public assemblies | Reference removed; selected entries are copied to a temporary file TM and exported with the public `TranslationMemoryExporter`, then counted again | Same 28 public references as the last loaded build; Fidelis loaded in Trados; plug-in tests |
| DEF-69 | High | GroupShare TM search failed (HTTP 400) | The server refuses 100 or more results per search | 99 per search of a server TM | Live search |
| DEF-70 | High | Saving a TM entry failed; *Save as alternative* failed | The copy of the entry lost (or was given) the wrong entry id | Id kept for an update, left as Trados gives it for an alternative | Plug-in tests on a temporary TM |
| DEF-73 | Medium | A TM deletion or export kept running after the view closed; a partial file could remain | No cancellation when the view is disposed | `CancelAll` on dispose: deletions stop between batches, exports before the file is written | Plug-in test |
| DEF-71 | Low | Duplicate counts did not add up | Near-identical tab hidden while counted | Tab shown when its count is above 0 | Live, read-only |
| DEF-72 | Low | OpenAI's sign-in page showed *Martell QA* | The client registration made before the rename was reused | Registered again as *Fidelis*, old token revoked | Plug-in test |
| DEF-74 | Low | Version 0.20.2 and an outdated description in the package | Not updated with the 0.21.0 features | 0.21.0 / 0.21.0.0; description updated | Manifest in the built package |

Found and left open: VER-06 (High, TM writes not run on a real TM), VER-07 (Medium, all-users install), UX-14 (Low, other-pair TMs shown as *Unavailable*). Accepted: ACC-06 (remote debugging when `MARTELL_DEVTOOLS_PORT` is set).

## 3. Features verified

| Status | Features |
|---|---|
| **Fully verified** (automated tests and live in Trados) | Project list and loading; reading files per target language (19-language project, diacritics intact); rule-based QA and consistency checks (engine benchmark here, live runs with read-only verification in the 0.20.x audits); termbase and TM checks; Translation screen review; reports; diagnostics; Translation Memories: TMs per language pair, search, browse with complete paging (147,644 entries), filters, TMX export (whole, filtered, cancel, no overwrite), duplicate analysis, verified backup |
| **Partially verified** | TM edit, save as alternative and delete (temporary TMs only, VER-06); cancel at shutdown (plug-in test only, DEF-73); ChatGPT registration under the new name (plug-in test only, DEF-72); GroupShare termbase delete (plug-in guards only, DEF-62); open-document edit, *Save document* and batch tasks (VER-03) |
| **Not verified** | AI review with a funded key (VER-01); Sign in with ChatGPT end to end (DEF-03: still times out, two attempts on 2026-11-11); installation for all users / Company Portal (VER-07); Trados versions other than 18.1.4.6694, Windows 10, high-DPI, screen readers |
| **Not supported** (by design or API) | Deleting a whole TM; bulk changes to GroupShare termbases other than export and new entries (no supported API); Trados Studio versions outside 18.0 to 18.9 |

## 4. Performance results

| Measurement | Result |
|---|---|
| Rule engine, 50,000 segments, 6 languages (incl. Arabic, Japanese, Chinese), 28 checks | 6.9 s, plus 0.7 s consistency checks; heap 114 MB |
| Reading a 19-language project (27 files, 4,085 segments) through the bridge | 20.7 s; slowest file 1.25 s |
| TMs per language pair, 19 pairs / 4 pairs | 7.8 s / 4.6 s |
| GroupShare TM browse (147,644 entries) | about 2 s per page of 100 |
| GroupShare TMX export | 50,835 entries in 30 s |
| GroupShare duplicate scan | 113 duplicate entries (50 groups) in 30 s; cancel 0.5 s |
| QA run on a GroupShare project (0.20.2 audit) | 52 s for 34 files, mostly termbase and TM server time (PERF-01, open) |

## 5. Security and data integrity

- No secrets in the repository; API keys stored with Windows DPAPI for the current user; AI off by default; HTTPS for every provider; the AI gateway refuses origins outside the provider list.
- Diagnostic logs and the TM cleanup history hold no translation text.
- Temporary folders (exports, backups) are removed in `finally` blocks; `Process.Start` is used only with fixed programs or paths the user chose.
- TM changes go through Trados' API with the user's rights (`tm.edit`, `tm.delete`); every entry is read again and changed or deleted only if it is still as listed; deletion needs a confirmation, offers a backup made and verified first (nothing is deleted when it fails), runs in batches of 50 and can be cancelled; a whole TM is never deleted.
- QA is read-only (SHA-256 of every input file unchanged in the 0.20.x live runs). In this audit nothing was written to a project, TM or termbase.
- `npm audit`: 0 vulnerabilities. Accepted: ACC-06.

## 6. Deployment results

- `release\Fidelis.sdlplugin` 0.21.0.0 built and checked: 3,316,956 bytes, SHA-256 `bf4f0748422cfc6719fda6b55af9722ba44e8a4e5b2bda9d07d3e494fd732c1e` (the package installed; each build has a new hash), manifest for Trados Studio 18.0 to 18.9, strong-named assembly, public references only.
- Per-user install (`npm run plugin:install`, `%AppData%`; the replaced package kept in `release\previous\`): Trados 18.1.4.6694 unpacked the package and asked *Unsigned Trados Studio Plug-in Found*; once allowed, Fidelis loaded and reported plug-in 0.21.0.0. Read-only checks in that session: 181 projects listed, a project's TMs per pair in 3.8 s, a page of 100 entries of a GroupShare TM in 1.7 s; no error in the diagnostic log since the start.
- Trados asks the *Unsigned Trados Studio Plug-in Found* question after every update of an unsigned package: each user of a Company Portal rollout must allow it once per version, or the package must be signed (SEC-07).
- Company Portal / Intune: documented in [Installation](../guides/installation.md#deployment-through-company-portal-intune-or-another-software-distribution-tool) (folders, SYSTEM vs user profile, Trados running, old `Martell.sdlplugin`, detection rule, signing). Not tested (VER-07).
- Signing: assembly strong-named; package not Authenticode-signed (SEC-07). AppLocker or WDAC policies that require signed code will block it.

## 7. Outstanding blockers

| For | Blocker | Next step |
|---|---|---|
| TM editing and deletion | VER-06 | On a copy of a GroupShare TM: edit and save one entry, save one as alternative, delete two with a backup, compare with Trados (about 30 minutes) |
| Company Portal rollout | VER-07, SEC-07 | One pilot install through Company Portal on a standard-user computer; decide on Authenticode signing |
| AI features | VER-01, DEF-03 | Keep off; validate with a funded key on approved content. *Sign in with ChatGPT* timed out again twice on 2026-11-11 (diagnostic log, 15:21 and 15:54): use API keys |

## 8. Release recommendation for distribution to NLT

**Distribute 0.21.0 to NLT as a conditional release** for QA, review, termbases and TM search, browse, export and cleanup analysis (the final package installs and loads, section 6). Before NLT uses **TM editing or deletion on GroupShare TMs**, run the VER-06 check on a copy of a TM; until then, tell users to make changes in a test TM first. Keep AI off. For Company Portal, run one pilot install (VER-07) before the wide rollout, and sign the package if the organisation's policy requires signed code.
