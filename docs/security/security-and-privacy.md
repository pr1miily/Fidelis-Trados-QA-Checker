# Security and privacy

What Fidelis protects, how, and what remains for the organisation to decide. Results of the 0.18 security review are at the end.

## Assets

| Asset | Where | Protection |
|---|---|---|
| Client translation content (`.sdlxliff`, workbooks, TMs, termbases) | Project folders, servers | Read-only access for QA; writes only on explicit user actions; never uploaded except segment text sent to an AI provider the user approved |
| AI API keys | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\*.key` | DPAPI (current user) |
| ChatGPT tokens | `ai\openai.account` | DPAPI; refresh token revoked on *Disconnect* |
| Edit backups | `backups\<project>\` | Local only; newest 20 per file |
| Diagnostic log | `logs\` | Redacted; no segment text |
| Reports and exports | Folder chosen by the user | Never overwritten, never uploaded |

## Data flows

| Flow | Leaves the PC? | Condition |
|---|---|---|
| Reading projects and files | no | always (QA) |
| Termbase search on GroupShare | yes, to the organisation's GroupShare server, by Trados | termbase check enabled and the project has a server termbase |
| Batch tasks updating a GroupShare TM | yes, by Trados | user runs *Update TM & generate targets* and confirms |
| AI review, Fix with AI | yes, to the chosen provider's official HTTPS origin | AI enabled, provider connected, **content approval given** for that provider |
| ChatGPT sign-in | yes, to `auth.openai.com` and `api.openai.com` | user clicks *Continue with ChatGPT* |
| Logs, reports, diagnostic reports | no | written locally; the user decides whether to share them |

There is no telemetry, no update check and no analytics.

## Controls

### WebView2 host (Trados)

- The UI is served from a virtual host, `https://martell.local`, mapped to the plug-in's `ui\` folder.
- The bridge answers only messages whose source is `https://martell.local/` (`HostBridge.OnWebMessageReceived`); others are refused and logged.
- Navigation away from the app is cancelled; `http(s)` links open in the system browser; other schemes are ignored. New windows are never opened inside Trados.
- Autofill and password saving are disabled. Developer tools and the DevTools protocol are off in release builds unless Trados was started with `MARTELL_DEVTOOLS_PORT` for live testing (`npm run trados:debug`, 0.19.7): the port then listens on `127.0.0.1` only and the plug-in logs a warning. While it is open, any program of the same Windows user can drive the Fidelis view, so it is for test machines only.
- Content Security Policy (production builds): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'`. The page cannot reach the network itself; AI requests go through the host.

### File access

- `ReadOnlyFileAccess.cs` (plug-in) and `scripts/localData.cjs` (browser preview) list, read and hash files **only** under the open project's folder and the Trados templates folder (browser preview: the two data folders). Paths are normalised before the check, so `..` cannot escape.
- Files are opened with `FileAccess.Read` and a share mode that never blocks Trados.
- QA fingerprints every input file (SHA-256) before and after the run; a change is reported.
- Writes happen only through: `BilingualFiles` (closed-file edits: write to a temporary file, verify, back up, replace), the Trados Editor document API (open documents), Trados' own batch tasks, `saveReport` (report folder, no overwrite, allowed extensions only), and log/key/backup files in `%LOCALAPPDATA%\Martell.TradosPlugin`.

### Credentials

- Keys and tokens never reach the page; the page receives a hint (`sk-…1234`).
- Keys are sent only to the provider's official origins (Azure/custom: the origin saved with the key). Look-alike hosts are refused (tested in `AiGatewayTests.cs`). Redirects are not followed (0.20.0): .NET Framework would resend the key headers to the redirect target, so a 3xx answer is returned as an error instead.
- The page may set only `content-type`, `anthropic-version` and `anthropic-beta` headers; credentials are added by the host.
- Qwen Coding Plan keys (`sk-sp-`) are refused (their terms forbid use outside coding tools).
- ChatGPT sign-in: PKCE (S256), `state` and `nonce` checks, ID token signature and claims validated, loopback listener on `127.0.0.1` only during the sign-in.

### Logging and redaction

Keys (`sk-…`, `AIza…`), bearer tokens, `Authorization` / `x-api-key` / `api-key` headers, passwords, tokens and secrets become `[redacted]`; the user profile path becomes `%USERPROFILE%`; other user names in paths become `…`. Segment text, TM and termbase content are never logged. See [Diagnostics](../features/diagnostics.md#privacy-and-redaction).

### Reports

CSV cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` (formula injection); Excel cells are inline strings.

### Dependencies

All npm packages are dev dependencies compiled into the UI bundle; nothing is loaded from the network at run time. `npm audit`: **0 vulnerabilities** (2026-10-19). The plug-in references only Trados' own assemblies and the .NET Framework.

## Privacy decisions for the organisation

- **Which AI providers are allowed** for which clients. Fidelis asks before the first request per provider; the answer is per Windows user.
- **Segments to review:** *flagged only* (default) limits what is shared.
- **Backups** contain client content in the user's profile. They are kept (20 per file) to allow recovery; delete `backups\` when a project is closed if policy requires.
- **Reports** contain source and target text by default (*Source and translation text* option).
- **Diagnostic reports** contain file names and project names (not text). Review before sending outside the organisation.

## 0.18 security review

| ID | Finding | Severity | Status |
|---|---|---|---|
| SEC-01 | `npm audit` | — | 0 vulnerabilities |
| SEC-02 | Bridge origin check, navigation guard, CSP | — | Verified in code; origin and look-alike tests pass |
| SEC-03 | Path traversal in file access | — | Normalised prefix check; covered by `FileAccessTests.cs` |
| SEC-04 | Report saving: name, extension, no overwrite | — | Verified in code (`HostBridge.SaveReport`) |
| SEC-05 | Edit backups grew without limit (client content accumulating) | Low | **Fixed** in 0.18.0: newest 20 per file (DEF-09) |
| SEC-06 | Strong-name key `Martell.snk` is committed | Info | Accepted: strong naming is identity, not security; do not reuse the key for signing anything else |
| SEC-07 | Plug-in not Authenticode-signed / not RWS AppStore-signed | Info | Open; organisation decision |
| SEC-08 | ChatGPT sign-in listener on a loopback port during sign-in | Info | Accepted: bound to `127.0.0.1`, single callback, `state` checked, closed after use or on *Cancel* |
| SEC-09 | Test runs of an earlier session wrote *Signed in with ChatGPT* entries into the user's real log | Low | **Fixed** in 0.18.0: plug-in tests now log to a temporary folder (DEF-05). The existing entries remain in the user's log (12 entries, 2026-10-18/19); they are test artefacts, not real sign-ins. |
| SEC-10 | `style-src 'unsafe-inline'` in the CSP | Info | Accepted: React inline styles; no inline scripts allowed |
