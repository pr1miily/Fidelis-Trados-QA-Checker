# Diagnostics and logging

Fidelis keeps a diagnostic log so that support can find out what happened without access to the user's projects. Every error shown in Fidelis carries an **error reference** (8 characters) that also appears in the log.

Screen: *Settings → Diagnostics & Logs* (`Ctrl+9`).
Source: [`plugin/Studio2024/Martell.TradosPlugin/MartellLog.cs`](../../plugin/Studio2024/Martell.TradosPlugin/MartellLog.cs), [`src/services/diagnostics/`](../../src/services/diagnostics).

![Diagnostics & Logs (demo data)](../images/settings-diagnostics.png)

## Where the log is

| Host | Folder | Writer |
|---|---|---|
| Trados plug-in | `%LOCALAPPDATA%\Martell.TradosPlugin\logs\fidelis-yyyyMMdd.jsonl` (`martell-…` files of earlier versions are read too) | `MartellLog.cs`; the page's entries arrive through the bridge (`logWrite`) |
| Browser preview | browser local storage (`martell.diagnostics.log`, newest 3,000 entries) | `src/services/diagnostics/browserLog.ts` |

One JSON object per line. When a file reaches the size limit, a new part (`-2`, `-3` …) is started. Plain-text `.log` files of earlier versions are still read.

**Fallbacks:** if the folder cannot be written, the log goes to `%TEMP%\Martell.TradosPlugin\logs`. If that fails too, the newest 2,000 entries stay in memory, are shown with the reason, and are written as soon as a folder can be written again.

## Entry format

| Field | Content |
|---|---|
| time | Local time with UTC offset |
| level | DEBUG, INFO, WARNING, ERROR, FATAL |
| component | `startup`, `shutdown`, `sdk`, `projects`, `files`, `bilingual`, `parser`, `editor`, `qa`, `termbase`, `batch`, `ai`, `reports`, `settings`, `diagnostics`, `bridge`, `unhandled`, `ui`, `app` |
| source | `plugin`, `ui`, `desktop` |
| message | What happened |
| exception | `type`, `message`, `stack` (errors) |
| context | Ids, counts, file names, durations, HTTP status |
| correlationId | Error reference (8 hexadecimal characters, upper case); the plug-in's and the page's entries of the same failure share it |

Example (synthetic):

```json
{"time":"2026-10-19T09:14:02.381+02:00","level":"ERROR","component":"qa","source":"ui","message":"QA check numbers.formatting failed","correlationId":"7F3A09C2","exception":{"type":"TypeError","message":"Cannot read properties of undefined","stack":"…"},"context":{"check":"numbers.formatting","file":"sample_fr-FR.sdlxliff","segment":"12","runId":"run_8k2f"}}
```

## What is logged

Start-up and shutdown of the plug-in and the page; Trados API failures; project detection and switching; file reading; Editor edits and saves; QA runs (start, end, every failed check and unreadable file); termbase and GroupShare failures; AI requests that fail, are rate limited, time out or are cancelled; ChatGPT sign-in stages; batch tasks; settings changes; report and log exports; unhandled exceptions (crash handlers in the plug-in, `window.onerror` and `unhandledrejection` in the page).

## Privacy and redaction

Before an entry is stored:

- API keys (`sk-…`, `AIza…`, `xai-…`), bearer tokens, `Authorization`, `x-api-key` and `api-key` headers, passwords, tokens and secrets are replaced with `[redacted]`.
- The user profile path becomes `%USERPROFILE%`; other user names in `C:\Users\…` paths become `…`.
- Entries hold ids, counts, check ids and file names. They never hold source or target text, translation memory or termbase content, or document content. AI failures record provider, host, HTTP status and timing, not the request or the reply.

## Settings

| Setting | Default | Range | Stored in |
|---|---|---|---|
| Keep logs for | 30 days | 1–365 | `logs\logging.json` |
| Maximum file size | 5 MB | 1–100 | `logs\logging.json` |
| Lowest level written | Info | Debug, Info, Warning | `logs\logging.json` |

Older files are deleted once a day.

## Diagnostics & Logs screen

- Location, size, latest event, settings above.
- Table of entries (newest 20,000 of the chosen dates, virtualized) with search (messages, references, errors), level, component and date filters; details of an entry (context, exception, stack trace).
- **Download logs** (`.log`, the entries shown), **Export JSON**, **Export diagnostic report** (`.zip`):
  - `manifest.json`: Fidelis, plug-in and Trados versions and build identifiers;
  - `system.json`: Windows, .NET and WebView2 versions and the state of each component;
  - `summary.json`: errors grouped by component and message;
  - `fidelis.log` and `fidelis.json`: the log of the chosen dates.
- **Open logs folder**, **Clear logs** (after a confirmation), **Record a test error** (the host fails on purpose; nothing is changed; the reference appears in the message and in the table).

Inside Trados exports are saved in a folder the user picks (never over an existing file); elsewhere they are downloaded. Nothing is uploaded.

## Logging never blocks work

Entries are queued and written by a background thread (plug-in) or asynchronously (desktop). The page sends them in batches and keeps them while Trados does not answer. Logging errors are never passed on to the user's action.

## Verification

| What | How verified |
|---|---|
| Redaction, filters, exports, browser store | Automated: `tests/diagnostics.test.ts`, `tests/desktopLog.test.ts` |
| Plug-in writer, rotation, retention, fallbacks | Automated: `plugin/Studio2024/Martell.TradosPlugin.Tests/LogTests.cs` (writes to a temporary folder, not the user's log) |
| Real log in Trados | Verified: entries for start-up, project list, QA run, file edit and the ChatGPT sign-in attempts were read from the user's log during the audit |
