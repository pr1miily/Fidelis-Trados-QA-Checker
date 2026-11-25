---
title: QA History and change detection
summary: Compare a check with the previous one, finding by finding, and see which files changed and need checking again.
related: run-qa, analytics, monitoring, readiness
keywords: QA history, compare, previous run, new findings, resolved, recurring, persisting, changed, not compared, file changes, re-QA, runs, retention, delivery, correction round
---

## What is this feature?

**QA History** answers the questions that come after a correction round or a new delivery:

- Which problems are **new**?
- Which were **fixed**?
- Which are **still there**, and which **came back**?
- Which **files changed** since they were last checked?

Fidelis compares each finding with the **previous check of the same file**, one by one. It never compares just the totals.

## When should I use it?

- After the translator returns corrections: did they fix everything?
- When a new version of the files arrives: what is new?
- Before delivery: is anything still unresolved from last time?

## Before you begin

You need at least two checks of the project. Fidelis keeps every check automatically (see [How long checks are kept](#how-long-checks-are-kept)).

## How to use it

1. Open **QA History** in the sidebar (or type *history* in <kbd>Ctrl</kbd>+<kbd>K</kbd>).
2. **Compare** (1) shows which check you are looking at (the latest by default) and what it is compared with (*Previous scan of each file*, or a check you pick).
3. Read the figures. Click one, such as **New** (2) or **Resolved** (3), to list those findings.
4. Switch between the **Findings**, **Files** and **Runs** tabs (4).

![QA History: Compare (1), New (2), Resolved (3) and the Findings / Files / Runs tabs (4).](media/history-annotated.png "QA History of a project with three checks.")

![Going through QA History: Resolved and Recurring findings, then the Files and Runs tabs.](media/history.gif "Click a figure to list its findings; Files and Runs give the other views.")

## What should I expect?

### What the labels mean

| Label | Meaning |
|---|---|
| **New** | Found for the first time. |
| **Recurring** | Was resolved before, and is back. |
| **Changed** | Still found, but something is different: its translation, message, severity or place. |
| **Persisting** | Still found, unchanged: unresolved. |
| **Resolved** | Found last time, not found anymore. |
| **Not compared** | Not checked in both checks (for example the file could not be read, or a check was switched off). Never counted as resolved or new. |

Under the figures, a line shows errors, warnings and info before and now, for example *Error 53 → 39 (-14)*.

### The tabs

- **Findings**: each finding with its change label, the previous and the current translation.
- **Files**: each file, whether it changed since its previous check, and its new, recurring and resolved findings. Files needing attention come first.
- **Runs**: every check kept, newest first. **Look at** opens one; **Compare with** compares it with another.

### Files that changed

Fidelis knows whether a file's content changed since its last check (it compares a digital fingerprint of the file, not the date). The header says, for example, *Every file is unchanged since its last scan*, or offers **Re-QA N files** to check only the changed files.

> [!NOTE]
> Changes to the QA configuration, the TMs or the termbases are not detected from the files. When those change, check every file again.

## The history of one finding

On the Translation screen, open a finding and expand **QA history of this finding**: when it was first detected, in how many checks it was found, and in which checks it was resolved or came back.

![The history of one finding: found in Run #3, resolved in Run #2 and Run #1.](media/finding-history.png "QA history of this finding, in the details panel of the Translation screen.")

## How long checks are kept

**Settings → QA history**:

- **Runs kept per project**: the newest 50 by default (10, 25, 50, 100, 200 or all).
- **Remove runs older than**: never by default.
- **Clean up now** applies these settings at once, after confirmation.

The latest check of each project is always kept. Removing a check removes it from QA History, QA Results and Reports; your translation files are not affected.

## What should I do next?

- See the trend over many checks in [Analytics](analytics).
- Spot what is likely to go wrong next in [Risk](risk).

## Common mistakes

| Problem | Solution |
|---|---|
| Many findings are *Not compared* | A check was switched off in one of the two checks, a file could not be read, or a run covered only some files. Check the whole project with the same profile. |
| A fixed finding is not *Resolved* | The file was not checked again yet, or the correction was not saved. Run the check again. |
| Expecting external files here | External files have a history of their own. |
