---
id: security
order: 5
title: Security Policy
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Security Policy

## 1. Purpose and scope

This policy describes the security controls built into Fidelis 0.18.0 to 0.20.1 and the procedures users and deploying organizations can follow to keep content and credentials safe. It complements, and does not replace, a deploying organization's own IT and information security policies.

## 2. Credential encryption and storage

- **API keys** are stored per provider in `%LOCALAPPDATA%\Martell.TradosPlugin\ai\<provider>.key`, encrypted with Windows Data Protection (DPAPI, current-user scope, with additional entropy). Only the same Windows user on the same computer can decrypt them.
- **ChatGPT sign-in tokens** are stored the same way in `ai\openai.account`. They are refreshed shortly before they expire, one refresh at a time, and the refresh token is revoked at OpenAI on *Disconnect*.
- Keys and tokens are **never sent to the user interface**; the interface sees only a short hint such as `sk-…1234`. They are never written to the diagnostic log, reports or exports.
- DPAPI protects credentials against other Windows users and against copying the files to another computer. It does **not** protect against malware or another program running under the same Windows account; the computer's endpoint protection must cover that.

## 3. Authentication and access control

- Fidelis has no accounts or passwords of its own. Access is controlled by the user's Windows account and by Trados Studio's access to projects and servers.
- Inside Trados, the user interface runs in an isolated WebView2 control on the virtual address `https://martell.local`. The plug-in answers only messages from that address, and the view cannot navigate to other sites; web links open in the system browser, and only `http` and `https` links are opened.
- A Content Security Policy allows the interface to load scripts and data only from its own files.
- Developer tools are off. For testing only, Trados can be started with the environment variable `MARTELL_DEVTOOLS_PORT`: the Fidelis view then accepts DevTools protocol connections on `127.0.0.1` (logged as a warning), and any program running under the same Windows account can control it. The variable must not be set on computers that handle confidential content.
- AI providers authenticate Fidelis's requests with the account owner's API key or the user's ChatGPT sign-in (PKCE, state and nonce checks, ID token signature and claims validated, loopback listener on `127.0.0.1` only during the sign-in).

## 4. Protection of local files and projects

- **Quality checks are read-only.** Files are opened for reading only. Each QA run records a SHA-256 fingerprint of every input file before and after the checks and reports any change.
- File access is limited to the folder of the open Trados project and the Trados templates folder; paths are normalized before the check, so `..` cannot be used to reach other folders.
- **Edits** happen only on the user's action. For a closed file, Fidelis writes a new copy, verifies that only the edited segment changed and that every tag is intact, backs up the original, and then replaces it in one step. If verification fails, the original file is not touched. Files open in the Trados Editor are changed only through the Editor and saved by Trados.
- **Reports** are written only to the folder the user chooses, with a checked file name and extension, and never over an existing file.
- **Backups** of edited files contain client content and are protected only by Windows file permissions on the user's profile. They should be deleted when no longer needed (see the *Data Retention & Deletion Policy*).

## 5. External network communication

| Destination | When | Protection |
|---|---|---|
| AI provider API | AI review, Fix with AI, model list, connection test | HTTPS; only the provider's official origins; credential added by the host; redirects not followed; time limit per request; cancellable |
| `auth.openai.com`, `api.openai.com` | Sign in with ChatGPT and its requests | HTTPS; PKCE; tokens kept in the host |
| The organization's GroupShare server | Termbase and TM search, TM update (by Trados) | Trados' own connection and login |
| Websites | Only when the user clicks a link | Opened in the system browser |

Fidelis makes no other network connections: no telemetry, analytics, crash reporting or update checks.

## 6. Security logging

- Fidelis keeps a diagnostic log of events and errors. Every error shown to the user has an 8-character reference that appears in the log.
- Before storage, log entries are redacted (keys, tokens, authorization headers, passwords, secrets, user names in paths). Segment text and AI content are never logged.
- Failed or refused bridge requests from an unexpected origin are logged as warnings.
- Logs are kept 30 days by default and can be exported (*Export diagnostic report*) for investigation.

## 7. Incident handling

If a key or sign-in may be exposed, confidential content may have been sent to an unapproved service, a computer with Fidelis data is lost, or Fidelis behaves unexpectedly with client files:

1. **Contain**: revoke the affected API keys at the provider's console; *Disconnect* ChatGPT; stop using AI features.
2. **Preserve**: export a diagnostic report (*Settings → Diagnostics & Logs*); note the error references and times.
3. **Report** immediately to the deploying organization's security contact and the person responsible for the project.
4. **Assess and notify**: the deploying organization decides, under its own incident response procedure, whether the event is a personal data breach and whether clients, affected individuals or authorities must be notified under applicable laws or contracts (see the *Privacy Policy*, section 11).
5. **Recover**: restore files from Fidelis's edit backups or the organization's backups as needed; install a corrected version of Fidelis when available.

## 8. Vulnerability reporting

Report suspected vulnerabilities in the Fidelis software privately to the maintainers through the private vulnerability reporting of the source repository, not in public issues or other public channels. Include the Fidelis version (*Settings → About*), the steps to reproduce and the error reference if any; do not include client content, keys or a diagnostic report that contains sensitive data. The maintainers acknowledge and assess reports on a best-effort basis; no response time is promised. Users inside an organization should also inform its security contact.

## 9. Software supply chain

- Fidelis's interface libraries are compiled into the plug-in at build time; nothing is downloaded at run time. At the 0.20.1 release (2026-10-23), `npm audit` reported no known vulnerabilities.
- The plug-in references Trados Studio's own assemblies and does not redistribute them.
- The plug-in assembly is strong-named. It is **not** Authenticode-signed and not signed through the RWS AppStore, so Trados treats it as a third-party plug-in. Whether to sign it is a decision for whoever builds and distributes the package.
- Releases are built from the source repository with `npm run plugin:build`; installation keeps the previously installed package for rollback.

## 10. User responsibilities

- Lock the computer when away; do not share Windows accounts.
- Use only AI providers and keys approved for the content concerned.
- Do not copy keys, tokens, backups or reports to personal storage.
- Keep Trados Studio, Windows and Fidelis up to date.
- Report incidents and suspected vulnerabilities promptly.
