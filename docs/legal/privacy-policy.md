---
id: privacy
order: 1
title: Privacy Policy
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Privacy Policy

## 1. Scope

This policy describes what personal information and translation data Fidelis accesses, processes, stores and shares when it runs, and the choices available to the people who use it. It covers the Fidelis plug-in for Trados Studio 2024, versions 0.18.0 to 0.20.1.

Fidelis runs on the user's own Windows computer. It has no central server, no Fidelis user accounts, no telemetry, no analytics and no automatic update check. **The Fidelis project and its maintainers receive no data from any installation.**

The organization or person that uses Fidelis for its work (the *deploying organization*) decides which content is processed with it and which optional services, such as AI providers, are used. The deploying organization is responsible for assessing its role and obligations under applicable privacy laws; this policy does not determine roles under any particular law.

## 2. Summary

| Data | Where it is processed | Leaves the computer? |
|---|---|---|
| Trados projects, bilingual files, source workbooks, comments | On the computer, read by the plug-in | No |
| Termbase entries and translation memory matches | Through Trados Studio, on the computer or the organization's GroupShare server | Only through Trados, to the server the project uses |
| QA findings, review states, notes, reports | On the computer | No, unless the user shares a report |
| Segment text sent for AI review or Fix with AI | The AI provider chosen by the user | **Yes**, to that provider, after the user's approval |
| API keys, ChatGPT sign-in tokens | On the computer, encrypted | Sent only to the issuing provider with each request |
| Diagnostic log | On the computer | No, unless the user exports and shares it |

## 3. Data Fidelis accesses

Fidelis reads, without changing them:

- **Project information** from Trados Studio: project name, customer name, languages, dates, status, the name of the person who created the project (as Trados records it), file names and paths, word and segment counts, configured translation memories, machine translation providers and termbases (names and addresses).
- **Translation content**: the source and target text of every segment of the project's bilingual files (`.sdlxliff`), segment statuses, comments attached to segments, and the source workbooks the bilingual files were made from (row data such as task IDs and review notes).
- **Termbase entries** recognized in the source text, through Trados' terminology providers, with the login Trados has stored, including definitions and term field values.
- **Translation memory matches** for segment source texts, through Trados' translation providers, only when *Translation memory lookup* or the *Translation memory consistency* check is on. Nothing is written to TMs. Each match carries what Trados stores with the translation unit, including the user names of the people who created and last changed it, the dates and a use count; the Translation panel shows them and keeps them in memory only until Fidelis is closed. A *Translation memory consistency* finding names the TM and quotes the compared match (source and translation), and is stored with the run's results like other findings.
- **Documents open in the Trados Editor**, including unsaved changes.

Translation content often contains **personal information of third parties** (for example names, addresses or order details of a client's customers) and **confidential information of the content owner**. Fidelis treats all translation content as confidential.

## 4. Data Fidelis stores

All stored data stays on the user's computer, in the user's Windows profile.

| Data | Location | Contains personal or confidential data? |
|---|---|---|
| Settings, QA profiles, ignore rules, recent projects, AI settings and usage counters | Plug-in browser storage in `%LOCALAPPDATA%\Martell.TradosPlugin\WebView2` | Project names and paths; ignore rules can contain segment text |
| QA run history with findings, review states and reviewer notes (newest 50 runs) | Same | **Yes**: findings include source and target text; notes are free text |
| API keys | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\<provider>.key`, encrypted with Windows DPAPI | Credentials |
| ChatGPT sign-in: tokens, account e-mail address, account identifier, granted permissions | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\openai.account`, encrypted with DPAPI | **Yes**: e-mail address |
| Diagnostic log | `%LOCALAPPDATA%\Martell.TradosPlugin\logs` | File and project names; no segment text, no keys (see section 8) |
| Copies of bilingual files before an edit | `%LOCALAPPDATA%\Martell.TradosPlugin\backups\<project>` | **Yes**: complete project files |
| Trados batch-task reports | `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>` | File names, statistics |
| QA reports and log exports | The folder the user chooses | **Yes**, if the report includes source and translation text (the default) |

## 5. Personal information of users

Fidelis does not ask users for personal information. It handles the following only as a side effect of its functions:

- the Windows user name, which appears in file paths (it is replaced by `%USERPROFILE%` or `…` before a path is written to the diagnostic log);
- the e-mail address and account identifier of a ChatGPT account, when the user signs in with ChatGPT;
- the user's own reviewer notes;
- names of project creators recorded by Trados, shown on the Projects screen and not stored by Fidelis.

## 6. Local and external processing

Everything Fidelis does is processed locally on the user's computer, except:

1. **AI review and Fix with AI** (optional, off by default): the segment text described in the *AI Usage & Data Processing Policy* is sent over HTTPS to the AI provider the user selected, only after the user has approved sending segment text to that provider.
2. **Sign in with ChatGPT** (optional): the sign-in happens on OpenAI's website in the user's browser; Fidelis receives tokens and the account details listed above.
3. **Termbase and translation memory searches and updates on GroupShare**: performed by Trados Studio with its own stored login, to the server the project uses.
4. **Web links** in Fidelis (for example to provider consoles) open in the user's browser.

Fidelis sends nothing to its maintainers, to RWS, or to any analytics or advertising service.

## 7. Third-party AI providers and data sharing

When AI is enabled, segment text is shared with the selected provider, which processes it under its own terms. Depending on the provider and the account type, the provider may retain the content for abuse monitoring, may process it in other countries, and in some cases may use it to improve its services. The provider-by-provider details and the conditions for using each provider are in the *AI Usage & Data Processing Policy*. Fidelis does not sell or otherwise share data with anyone else.

## 8. Logging

The diagnostic log records events (start-up, QA runs, errors, edits, AI request failures) with identifiers, counts and file names. Before an entry is stored, API keys, bearer tokens, authorization headers, passwords and secrets are removed, and user names in paths are masked. Segment text, translation-memory content, termbase content and AI request or answer content are never written to the log.

## 9. Security

Credentials are encrypted with Windows data protection and never shown to the user interface or written to logs. Quality checks open files read-only and verify afterwards that they are unchanged. Details are in the *Security Policy*.

## 10. Rights of individuals

Individuals whose personal information is processed with Fidelis (users, and people mentioned in translation content) may have rights under applicable privacy laws, for example to be informed about, to access, to correct or to delete their information.

Because Fidelis keeps data only on the computers where it runs, such requests are handled by the deploying organization, which can use the steps in the *Data Retention & Deletion Policy*. The Fidelis project holds no personal information from any installation and cannot act on such requests. Data held by AI providers is subject to the provider's own request procedures.

## 11. Matters for the deploying organization

This policy does not state that any law applies or that anyone complies with it. Before using Fidelis on content that contains personal or confidential information, the deploying organization should assess, with its own legal or privacy advisers where needed:

- the legal basis and transparency obligations for processing personal information in translation content and about its users, under applicable privacy laws;
- client contracts and confidentiality or non-disclosure obligations, many of which restrict sending content to third-party or AI services without written consent;
- whether sending content to an AI provider, which may process it in other countries, is permitted by applicable data protection requirements and contracts, and which agreements with the provider are needed;
- appropriate organizational and technical security measures for the computers where Fidelis runs;
- how personal data breaches are handled, and whether clients, affected individuals or authorities must be notified under applicable laws or contracts;
- whether an impact assessment, a record of processing or any registration is required by applicable local regulations.

## 12. Changes

This policy is updated when Fidelis's data handling changes. The version and revision date at the top show which version applies. Deploying organizations should review new versions before upgrading.
