---
title: How to install and open Fidelis
summary: Install the Fidelis plug-in in Trados Studio 2024, open it, and check that it works.
related: welcome, first-walkthrough, trouble-start
keywords: install, installation, setup, plug-in, plugin, sdlplugin, open, start, launch, update, uninstall, version
---

## What you need

| You need | Details |
|---|---|
| Windows | Windows 10 or 11 |
| Trados Studio | Trados Studio **2024**. Other versions (for example Trados Studio 2026) do not load Fidelis. |
| The Fidelis package | A file named `Fidelis.sdlplugin`, from your IT team or project manager |
| Rights | A normal Windows user account is enough. You do not need administrator rights. |
| Internet | Not needed for QA checks. Only the optional AI review and GroupShare termbases use the network. |

> [!NOTE]
> In many companies, IT installs Fidelis for you through a software portal (for example Company Portal). If so, skip to [Open Fidelis](#open-fidelis).

## Install Fidelis

1. **Close Trados Studio.** Trados only picks up new plug-ins when it starts.
2. Double-click the file `Fidelis.sdlplugin`. The Trados plug-in installer opens.
3. Follow the installer and accept the installation.
4. Start Trados Studio.
5. The first time, Trados asks about an *unsigned plug-in* (Fidelis is not distributed through the RWS AppStore). Allow it. Trados asks once for each new version.

> [!WARNING]
> If an older version was installed under the name **Martell** (Fidelis' former name), remove it first in Trados' plug-in management, so the plug-in is not loaded twice. Ask your IT team if you are not sure.

## Open Fidelis

> [!TRADOS]
> In Trados Studio, click **Fidelis** in the navigation pane (the list with *Projects*, *Files*, *Editor*…), or click **Home → Quality Assurance → Fidelis** in the ribbon.

Fidelis opens with the **Dashboard** and the project that is selected in the Trados *Projects* view. When you select another project in Trados, Fidelis follows.

Inside Trados, Fidelis' menu sits in the Trados navigation pane. If the pane is collapsed, use the keyboard: <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>Ctrl</kbd>+<kbd>9</kbd> open the screens, and <kbd>Ctrl</kbd>+<kbd>K</kbd> opens a search for any screen or action. See [Basic navigation](navigation).

## Check that it works

1. In Fidelis, open **Settings** (<kbd>Ctrl</kbd>+<kbd>9</kbd>) and choose **About**. You see the Fidelis version.
2. The status bar at the bottom says that Fidelis is running inside Trados Studio.

If Fidelis does not appear, or shows an error instead of its screens, see [Fidelis does not appear or will not start](trouble-start).

## Update to a new version

Install the new `Fidelis.sdlplugin` the same way, with Trados closed. Your settings, QA profiles, ignore rules, QA history and stored AI keys are kept.

## Remove Fidelis

Close Trados Studio and remove the plug-in with Trados' own plug-in management, or ask your IT team. If you used the AI review with a ChatGPT sign-in, disconnect it first in **AI Settings**.
