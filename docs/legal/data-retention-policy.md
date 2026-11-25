---
id: retention
order: 4
title: Data Retention & Deletion Policy
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Data Retention & Deletion Policy

## 1. Purpose

This policy lists every kind of data Fidelis keeps, where, for how long, and how it is deleted. Periods marked *suggested* are examples for the deploying organization to adopt or change; the other periods are what the software does today.

## 2. Data stored on the user's computer

All paths are in the Windows profile of the user who runs Fidelis (`%LOCALAPPDATA%` is usually `C:\Users\<user>\AppData\Local`).

| Data | Location | Current retention | How to delete |
|---|---|---|---|
| Settings, session, QA profiles, ignore rules, recent projects, report list, AI settings and usage counters | `Martell.TradosPlugin\WebView2` (plug-in browser storage) | Until deleted | *Settings → Data source → Reset app data* (keeps keys, sign-ins and logs) |
| QA run history with findings (source and target text), review states and notes | Same | Newest **50 runs**; older runs and their findings are deleted automatically | *Reset app data* |
| API keys | `Martell.TradosPlugin\ai\<provider>.key` | Until removed | *AI Settings → Remove key* |
| ChatGPT sign-in (tokens, e-mail address, account identifier) | `Martell.TradosPlugin\ai\openai.account` | Until disconnected | *AI Settings → Disconnect* (also revokes the sign-in at OpenAI) |
| Diagnostic log | `Martell.TradosPlugin\logs\fidelis-yyyyMMdd.jsonl` (`martell-…` of earlier versions) | **30 days** by default (1–365, set in *Diagnostics & Logs*); files up to 5 MB each | *Diagnostics & Logs → Clear logs* |
| Log settings | `Martell.TradosPlugin\logs\logging.json` | Until deleted | Delete the file |
| Fallback log (when the log folder cannot be written) | `%TEMP%\Martell.TradosPlugin\logs` | Same as the log | *Clear logs*, or delete the folder |
| Copies of bilingual files made before each edit | `Martell.TradosPlugin\backups\<project>` | Newest **20 copies per file**, no time limit | Delete the folder |
| Trados batch-task reports | `Martell.TradosPlugin\task-reports\<project>` | No time limit | Delete the folder |
| Browser cache of the plug-in user interface | `Martell.TradosPlugin\WebView2` | Cleared automatically when Fidelis is updated | Delete the folder with Trados closed |
| QA reports, diagnostic reports, log exports | The folder the user chooses (default `Documents\Fidelis Reports`) | Not managed by Fidelis | Delete the files |


**Uninstalling the plug-in does not delete this data.** Follow section 5 before or after uninstalling.

## 3. Suggested retention periods (for deploying organizations to adapt)

| Data | Suggested period | Reason |
|---|---|---|
| QA run history and findings | Until the project is delivered and closed, then *Reset app data* or at most 90 days | Findings contain translation text |
| Edit backups | Delete when the project is closed, at most 30 days after delivery | Complete project files |
| Diagnostic log | 30 days (current default) | Troubleshooting only |
| QA reports | According to the content owner's contract and the organization's records policy | Deliverables or records |
| API keys and sign-ins | Removed when no longer needed, at the latest when the user leaves or changes role | Credentials |

## 4. Data held outside the user's computer

| Data | Holder | Retention |
|---|---|---|
| Segment text sent for AI review or Fix with AI | The AI provider | Under the provider's terms (see the *AI Usage & Data Processing Policy*); typically up to 30 days for abuse monitoring, longer for some providers or when the provider's policy allows training use |
| Translation memories updated by *Update Main Translation Memories* | The organization that owns the TM (local TM files or GroupShare server) | Under that organization's TM policies |
| Target files created by *Generate Target Translations* | The project folder | Under the project's lifecycle |
| ChatGPT account and plan usage records | OpenAI | Under OpenAI's terms |

Fidelis cannot delete data held by AI providers, Trados Studio, GroupShare or anywhere outside the folders listed in section 2. Requests to delete such data must be made to the holder by the account owner or the deploying organization.

## 5. Deletion procedure

When a project closes, a user leaves, or a deletion request is received:

1. **AI Settings**: *Remove key* for every provider and *Disconnect* the ChatGPT account. Revoke shared keys at the provider's console if the user had access to them.
2. **Settings → Data source → Reset app data**: deletes settings, profiles, ignore rules, run history and findings.
3. **Settings → Diagnostics & Logs → Clear logs** (after exporting what support needs).
4. With Trados closed, delete `%LOCALAPPDATA%\Martell.TradosPlugin\backups`, `task-reports` and, if the plug-in is removed, the whole `%LOCALAPPDATA%\Martell.TradosPlugin` folder.
5. Delete reports and exports in the folders the user chose, unless they must be kept as records.
6. Record the deletion as the deploying organization's procedures require.

## 6. Deletion requests from individuals

Requests to delete personal information processed with Fidelis are handled by the deploying organization; the Fidelis project holds no data from any installation and cannot act on them. Because Fidelis has no central database, the organization identifies the users and computers involved and applies section 5. Personal information inside client translation content is also held in the project files, translation memories and deliverables, which are outside Fidelis's control.

## 7. Limitations

- Deleting files with Windows does not securely erase them from disk; secure erasure is a matter for the deploying organization's IT procedures.
- Copies a user makes (reports sent by e-mail, exports, screenshots) are outside Fidelis's control.
- Data already sent to an AI provider cannot be recalled by Fidelis.
