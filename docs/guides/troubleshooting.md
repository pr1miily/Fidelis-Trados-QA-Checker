# Troubleshooting

Find the symptom, try the steps in order. If the problem stays, send support the **error reference** shown in the message and a diagnostic report (*Settings → Diagnostics & Logs → Export diagnostic report*). The report contains versions, settings and log entries; it never contains segment text, keys or tokens.

## Installation and start

### The *Fidelis* view does not appear in Trados

1. Check that the package is in `%APPDATA%\Trados\Trados Studio\18\Plugins\Packages\Martell.sdlplugin`.
2. Close Trados, delete `%APPDATA%\Trados\Trados Studio\18\Plugins\Unpacked\Martell` (named after the package file `Martell.sdlplugin`; also `Martell QA` or `Fidelis` if an older build left one), start Trados again (Trados unpacks the package at start).
3. Check that the installed Trados is 2024 (18.x). The package refuses other versions.

### The view shows an error with a reference instead of Fidelis

The WebView2 control or the UI files could not start. The message names the log folder.

*CoreWebView2 members cannot be accessed after the WebView2 control is disposed* (or *Operation aborted*), about 1.5 minutes after Trados started: Trados was waiting for its **license server** (*Trados Studio Product Activation: Could not connect to license server*). While it waits, Trados is frozen; when it gives up, the Fidelis view's browser is closed. From 0.21.1 Fidelis starts it again by itself (up to three tries, *WebView2 stopped while the Fidelis view started; starting it again* in the log). Connect to the network or VPN the license server is on, then click *Retry* in Trados' activation window or restart Trados.

1. Restart Trados.
2. Reinstall the plug-in (the UI files may be incomplete).
3. Check that WebView2 Runtime is installed (it ships with Windows 11 and Trados 2024).
4. Send the reference and `%LOCALAPPDATA%\Martell.TradosPlugin\logs` to support (FATAL entries).

### `npm run plugin:install` says *Trados Studio is running*

Close Trados Studio (check the Task Manager for `SDLTradosStudio.exe`) and run it again. Nothing was installed.

## Projects

### A project is missing from the list

- Fidelis lists every project Trados knows, not only those shown by the *Projects* view filter. If Trados cannot open the project, it is listed with the error.
- Cloud (Trados Live) projects are not supported.
- Click **Reload from Trados**.

### *Trados Studio is not answering* (red banner)

Trados is busy (for example a long batch task or a modal dialog) or stopped responding.

1. Close any open Trados dialog.
2. Wait: Fidelis retries every 10 seconds and returns to normal by itself.
3. QA runs and edits stay disabled until Trados answers. The last loaded state stays on screen with its time.

### File counts or words differ from Trados

Word counts come from the Trados analysis when it is complete; otherwise Fidelis counts words itself. Run *Analyze Files* in Trados for identical numbers.

## QA runs

### A step is *Skipped*

The step shows the reason:

| Reason | Meaning |
|---|---|
| *The project has no termbase* | No enabled termbase in the project |
| *Termbase lookups need the Fidelis plug-in in Trados Studio* | Browser preview |
| *Termbase not searched: …* | Trados could not open or search the termbase (see below) |
| *AI assistance is disabled or not connected* | Switch it on in *AI Settings* and connect a provider |
| *No AI check is enabled in the QA profile* | Enable AI checks in *QA Configuration* |
| *AI review failed: …* | The provider's error, for example no credit, rejected key, time limit |

Skipped checks are not counted as passed.

### Termbase not searched

- GroupShare termbase: sign in to the server in Trados (open the termbase in Trados once).
- Local termbase: check that the `.sdltb` file exists (*Projects → Translation resources → Availability*).

### The run is slow

- The termbase check sends one request per distinct source text; on a remote GroupShare server this dominates the run time. Disable *Termbase terms* in a copy of the profile to compare.
- The AI step depends on the provider. Lower *Segments to review* to *Flagged only*.
- The rule-based checks themselves process several thousand segments per second.

### *N input files changed on disk during the run*

Trados (or another program) saved a file while QA was reading it. Fidelis did not write it. Run QA again to check the saved version.

### *TM target inconsistency*, but the Translation memory panel shows no match

Before 0.20.2 the panel searched the source with its emoji and placeholder tags (`&#x274c;`, `{0}`) still in it, while the QA run searched it without them, so the panel could find nothing. From 0.20.2 both search the same text. Findings of an older run carry no search text: run QA again. If the panel still shows nothing, *Refresh* it (the TM may have changed since the run) and check that the TM is not hidden with its checkbox.

### A check reports something that is correct

1. Open the details: *Expected behavior* explains the rule.
2. If it is a one-off, **Ignore** it.
3. If it will come back, **Add to ignore rules** (this segment, text in the translation, this file or this project).
4. If the rule is wrong for a language, report it with the reference language, the source and the translation (synthetic example if the content is confidential).

## Editing

| Message | What to do |
|---|---|
| *Tag … is missing / was moved / appears more than once* | Keep every tag once, in the same order. To change tags, use the Trados Editor. |
| *Fidelis cannot edit segment N because …* | Locked segment: edit it in the Trados Editor. |
| *This segment contains tracked changes, comments or markers* | Edit it in the Trados Editor. |
| *Segment N changed in the file after you started editing* | Reload the segment and edit it again. |
| *Check failed: … The file was not changed* | Fidelis's verification refused the new file. The original is untouched. Send the reference to support. |
| Edit shown as *Unsaved* | The file is open in the Trados Editor: click **Save document** (or save in Trados). |

Backups of edited files: `%LOCALAPPDATA%\Martell.TradosPlugin\backups\<project>\` (newest 20 per file). To restore one, close the file in Trados and copy the backup over the file (remove the time-stamp prefix from the name).

## Batch tasks

### *A file of this project has unsaved changes in the Trados Editor*

Save the file in Trados, then start the task again.

### *Finished with missing targets*

Trados did not write some target files. Open the task report from the batch card (saved in `%LOCALAPPDATA%\Martell.TradosPlugin\task-reports\<project>\`) to see Trados' messages.

## AI

| Symptom | Cause and action |
|---|---|
| *Key rejected* (401/403) | Wrong key, or for Qwen/Kimi a key from another region or platform. Paste the key again; check the region. |
| *No credit or quota left* (402, 429 quota) | Add credit in the provider's billing settings. Not retried. |
| *Rate limited* | Retried twice; lower *Max requests per minute* or *Segments per request*. |
| *No longer offered* | The provider retired the model: choose another in *AI Settings*. |
| *The AI provider did not answer within N s* | Raise *Time limit per request*, or lower *Segments per request*. |
| Fix with AI: *the AI correction changed the tags … Not applied* | The model returned altered tags; nothing was written. Edit manually or try again. |

### ChatGPT sign-in does not finish

1. Click **Cancel** in Fidelis, then **Continue with ChatGPT** again.
2. After signing in, the browser must show *Fidelis received the ChatGPT sign-in*. If it shows an OpenAI error, note the text; Fidelis shows OpenAI's description.
3. If the browser shows nothing or cannot connect, check that it can open `http://127.0.0.1` (a proxy must not be used for local addresses).
4. Send the log entries *ChatGPT sign-in: …* (they contain no tokens) and the reference to support.

## Reports

| Symptom | Action |
|---|---|
| *Choose a full folder path* | Type a full path such as `C:\QA Reports` or use *Choose folder*. |
| *Drive X: does not exist* | Choose a folder on an existing drive. |
| Report named `… (2).xlsx` | A report with that name existed; Fidelis never overwrites. |

## Logs

- Log folder: *Settings → Diagnostics & Logs → Open logs folder*.
- *Record a test error* checks that logging works end to end (nothing is changed).
- If the log folder cannot be written, Fidelis uses `%TEMP%\Martell.TradosPlugin\logs` and says so.
