---
title: Keeping an eye on quality over time
summary: A simple routine for continuous quality monitoring with the tools Fidelis has, and what it does not do automatically.
related: qa-history, analytics, risk, readiness, run-qa
keywords: continuous quality monitoring, monitor, routine, ongoing, recently updated, re-QA, changed files, early warning, trends, schedule, automatic
---

## What is this?

Quality monitoring means checking a project regularly while it changes, not only once at the end. Fidelis helps by **remembering every check**, **noticing which files changed**, and **warning you before the next check**.

> [!IMPORTANT]
> Fidelis does **not** run checks automatically or in the background on a schedule. You start each check (<kbd>F5</kbd>). What Fidelis does automatically is keep the history, detect changed files and update its warnings, so each check you run tells you more.

## When should I use it?

On long or ongoing projects: several deliveries, correction rounds, updates of the source files, or several translators.

## Before you begin

Run a first complete check of the project, so Fidelis has a starting point.

## A monitoring routine

1. **When files come back or change**: open **Projects → Files** and click **Recently updated**. It lists the files changed since their last check. Select them and click **Run QA on files**. (Inside Trados, Fidelis detects the changes itself.)
2. **After each check**: open **QA History** and look at **New**, **Recurring** and **Resolved**. Ask the translator about recurring findings.
3. **Before the next check**: the **QA Run** screen warns you when the project is at high or critical risk. Click **See the risks**.
4. **Once a week or per delivery**: open **Analytics → Trends** to see whether findings per 1,000 segments go down.
5. **Before delivery**: open **Analytics → Readiness** and click **Reassess**.

![The Files list with Recently updated (2) and Run QA on files (4).](media/project-files.png "Projects → Files: Recently updated lists the files changed since their last check.")

![The QA Run screen with the early warning before a check.](media/qa-run-start.png "The warning above Run QA Check comes from the project's QA history.")

## What should I expect?

| What changes | What Fidelis shows |
|---|---|
| A file is saved, updated or replaced | *Changed since last scan* in Projects → Files and *Re-QA* in QA History. |
| A new check completes | New / Recurring / Resolved in QA History; updated Analytics and Risk. |
| Evidence behind an approval changes | The delivery decision becomes *Outdated* in Readiness. |

## What should I do next?

Agree on a routine with your team (for example: check every returned batch, review trends weekly), and use [reports](reports) to share the results.

## Common mistakes

| Problem | Solution |
|---|---|
| Expecting Fidelis to check by itself overnight | It does not. Run a check after each change; **Recently updated** and **Re-QA** make this quick. |
| Changing the profile between checks | Comparisons then say *Not comparable* or *Not compared*. Keep the same profile for a project. |
| Changed the TM or termbase and expected Re-QA to notice | Only file changes are detected. After resource or configuration changes, check every file. |
