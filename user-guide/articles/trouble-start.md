---
title: Fidelis does not appear or will not start
summary: Solutions when Fidelis is missing from Trados, shows an error, or says Trados is not answering.
related: install-and-open, getting-help, open-a-project
keywords: not showing, missing, does not appear, error, will not start, crash, WebView2, license server, Trados not answering, red banner, blank, reference
---

## Fidelis is not in Trados

Try these steps in order:

1. **Restart Trados Studio.** Trados loads new plug-ins only when it starts.
2. **Check your Trados version.** Fidelis works with Trados Studio **2024** only.
3. **Check the unsigned plug-in question.** When Trados starts after an installation, it asks about an *unsigned plug-in*. If it was refused, reinstall Fidelis and allow it.
4. **Look for an old copy.** If an older version named **Martell** is still installed, remove it in Trados' plug-in management.
5. **Ask IT.** If Fidelis was installed through a software portal, it may have been installed for another user. IT can reinstall it for all users of the computer.

## Fidelis shows an error with a reference instead of its screens

The Fidelis view could not start.

- If it happened about a minute and a half after Trados started, Trados was probably waiting for its **license server**. Connect to the network or VPN the license server is on, then click *Retry* in Trados' activation message. Fidelis starts its view again by itself.
- Otherwise: restart Trados. If it happens again, reinstall Fidelis.
- Still not working? Send the **reference** shown in the message to support. See [Getting help from support](getting-help).

## Trados Studio is not answering

A red banner says Fidelis cannot reach Trados.

1. Close any open Trados dialog. Trados may be waiting for you.
2. Wait: if Trados is busy (a long batch task, for example), Fidelis tries again every 10 seconds and returns to normal by itself.
3. Meanwhile, the last screens stay visible with their time; QA checks and corrections are paused.

## A project is missing

- Click **Reload from Trados** on the Dashboard or the Projects screen.
- Fidelis lists the projects Trados knows. Trados Live (cloud) projects are not supported.
- If Trados cannot open a project, Fidelis lists it with the error.

## A screen says it works inside Trados Studio

The **Termbases**, **Translation Memories** and **External files** screens, corrections and PDF reports need Fidelis running inside Trados with a real project. In the browser preview or with demo data, they show this message instead.

## I see a yellow "Demo data" banner

Demo data is on: the projects are fictional. Click **Exit demo** in the banner (or **Settings → Demo data**) to see your real projects.
