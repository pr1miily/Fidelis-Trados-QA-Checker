# Installation

## Requirements

| Item | Requirement |
|---|---|
| Operating system | Windows 10 or 11 |
| Trados Studio | 2024 (Studio18; the package accepts 18.0 to 18.9). Developed and tested with 18.1.4.6694. |
| WebView2 | The runtime that ships with Trados Studio 2024 / Windows 11 |
| Rights | A normal Windows user; no administrator rights needed |
| Network | None for QA. AI providers and GroupShare are reached only when used. |

## Install the plug-in

**Option A: plug-in installer (recommended for users)**

1. Close Trados Studio.
2. Double-click `Fidelis.sdlplugin`. The Trados plug-in installer opens. If an earlier version is installed as `Martell.sdlplugin`, remove it first in Trados *Plug-in Management* (or delete `Packages\Martell.sdlplugin` with Trados closed), so the plug-in is not loaded twice.
3. Accept the installation. Trados warns that the plug-in is not signed by the RWS AppStore; this is expected for an internal plug-in.
4. Start Trados Studio. The *Fidelis* view appears in the navigation pane and the *Fidelis* button in *Home → Quality Assurance*.

**Option B: from the source code (developers, IT)**

1. Close Trados Studio.
2. In the repository folder: `npm run plugin:install`.
   - It refuses to run while Trados is open and changes nothing in that case.
   - It keeps the replaced package in `release\previous\` for rollback.
3. Start Trados Studio.

## Check the installation

1. Open *Fidelis*.
2. *Settings → About* shows the version, for example *Fidelis v0.20.0*.
3. The status bar shows *Running inside Trados Studio 2024*.
4. *Settings → Diagnostics & Logs* shows the log folder and a *Fidelis view initialized* entry.

## Update

Install the new package the same way. Settings, profiles, ignore rules, run history, keys and logs are kept (`%LOCALAPPDATA%\Martell.TradosPlugin`). Fidelis clears its WebView2 cache when the UI files change.

## Roll back

1. Close Trados Studio.
2. Copy the previous package (from `release\previous\` or your software share) into `%APPDATA%\Trados\Trados Studio\18\Plugins\Packages\` under the name it had (`Fidelis.sdlplugin`, or `Martell.sdlplugin` for a version from before the rename), and remove the other one.
3. Delete the folder `%APPDATA%\Trados\Trados Studio\18\Plugins\Unpacked\Fidelis` (and `Martell` or `Martell QA` if there).
4. Start Trados Studio.

## Uninstall

1. Close Trados Studio and delete `Packages\Fidelis.sdlplugin` and `Unpacked\Fidelis` (and `Martell.sdlplugin` / `Unpacked\Martell` from versions before the rename; paths as in *Roll back*). Trados' own plug-in management can also remove it.
2. Optional: delete `%LOCALAPPDATA%\Martell.TradosPlugin` to remove settings, stored API keys and ChatGPT sign-in, logs, backups and task reports. Disconnect ChatGPT in *AI Settings* first so the sign-in is revoked at OpenAI.

## What is written where

| Folder | Content |
|---|---|
| `%APPDATA%\Trados\Trados Studio\18\Plugins\` | The plug-in package and Trados' unpacked copy |
| `%LOCALAPPDATA%\Martell.TradosPlugin\` | WebView2 profile (settings, history), `ai\` (encrypted keys and sign-in), `logs\`, `backups\` (before edits, newest 20 per file), `task-reports\` |
| The report folder you choose | Reports and log exports |
| The project | Only your edits, status changes, *Fix with AI* corrections and Trados batch-task output |


## Deployment through Company Portal (Intune) or another software distribution tool

A distribution tool reporting "installed" only means the file was copied. Fidelis is loaded by Trados Studio 2024 itself, at its next start, from one of these folders (Trados creates all three):

| Folder | For | Who can write it |
|---|---|---|
| `%ProgramData%\Trados\Trados Studio\18\Plugins\Packages` | every user of the computer | administrators (an installer running as SYSTEM) |
| `%AppData%\Trados\Trados Studio\18\Plugins\Packages` | the signed-in user (where `npm run plugin:install` and a double-click install put it) | that user |
| `%LocalAppData%\Trados\Trados Studio\18\Plugins\Packages` | the signed-in user | that user |

### Company Portal stays at "Installing"

Opening `Fidelis.sdlplugin` (a double-click, or an install command that is just the file) starts Trados' **Trados Plugin Installer** wizard (`C:\Program Files (x86)\Trados\Plugin installer\Sdl.Community.SdlPluginInstaller.exe`, through the `.sdlplugin` file association). The wizard waits for someone to choose the Trados version and folder and click *Next* and *Finish*, and asks to close Trados when it is running. Intune runs installs in the background (as SYSTEM, in a session no user sees), so nobody can click: the process never ends and Company Portal shows *Installing* until Intune's install time limit (60 minutes by default), then a failure. Do not use the wizard for a distribution tool; copy the package instead.

Ready-made Intune Win32 app scripts and settings, step by step: [`deploy/intune`](../../deploy/intune/README.md). `install.ps1` (install behavior System) copies the package to the `%ProgramData%` folder for every user and removes older and per-user copies; `uninstall.ps1` removes it; `detect.ps1` is the detection script (it checks the version inside the package). Trados loads the package at its next start; a user who had Trados open during the install sees Fidelis after restarting it. At that first start Trados asks *Unsigned Trados Studio Plug-in Found*: each user must allow it once per version, unless the package is signed (see below). A copy a user installed earlier by double-click (`%AppData%` or `%LocalAppData%` `…\Plugins\Packages\Fidelis.sdlplugin` or `Martell.sdlplugin`) should be removed so only one copy is loaded (cause 3 below).

The wizard also has a command-line mode, found in its option definitions but **not tested**: `Sdl.Community.SdlPluginInstaller.exe -r "<full path>\Fidelis.sdlplugin" -d ProgramData -v Studio18 -c` (`-d`: `Local`, `Roaming` or `ProgramData`; `-v Studio18` is Trados Studio 2024; `-c` closes its console window when done, without it the process does not end either). The copy script above has fewer unknowns.

Causes of "installed, but Fidelis is not in Trados", in the order to check them:

1. **Installed into the wrong profile.** An installer running as SYSTEM that writes to `%AppData%` writes to the SYSTEM account's profile (`C:\Windows\System32\config\systemprofile\…`), which no user's Trados reads. Use the `%ProgramData%` folder for a machine-wide (SYSTEM) install, or run the install in the user's context for `%AppData%`.
2. **Trados was running during the install.** Trados unpacks a package only when it starts. Close Trados before installing (the install script refuses while `SDLTradosStudio.exe` runs), then start it.
3. **An older package of the same plug-in in another folder.** `Martell.sdlplugin` (before 0.20.0) and `Fidelis.sdlplugin` are the same plug-in. Remove `Martell.sdlplugin` from all three `Packages` folders and the `Unpacked\Martell` / `Unpacked\Martell QA` folders, so only one copy is loaded.
4. **Trados refused the plug-in.** Trados shows *Third party plug-ins: Cannot load the plug-in…* when a plug-in references an assembly it has not validated (seen once during development, with `Sdl.LanguagePlatform.TranslationMemoryImpl`; fixed in 0.21.0, whose package references only Trados' public API). The dialog names the assembly.
5. **Another Trados version.** The package declares Trados Studio 2024 (18.0–18.9) only; Trados Studio 2026 (`Studio19`) does not load it.

Detection rule for the distribution tool: the file `Fidelis.sdlplugin` in the `Packages` folder used, with the version in its `pluginpackage.manifest.xml` (0.21.2.0; the script above reads it — a plain file-version rule cannot, the package is a zip file). To confirm that Trados loaded it, open Fidelis in Trados (View → Fidelis): *Settings → Diagnostics* shows the plug-in version.

The plug-in assembly is strong-named (`Martell.snk`); the package itself carries no Authenticode signature. Trados Studio 2024 loaded it unsigned on the test computer after its *Unsigned Trados Studio Plug-in Found* question was answered; whether a company policy (AppLocker, WDAC) blocks unsigned DLLs depends on the IT configuration. If company policy requires signed packages, IT must sign `Fidelis.sdlplugin` with the company's code-signing certificate before distribution.
