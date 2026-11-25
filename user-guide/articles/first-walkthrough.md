---
title: "Your first QA check: a walkthrough"
summary: A ten-minute tour from opening a project to your first corrected finding.
related: run-qa, review-findings, fix-translation
keywords: tutorial, first time, beginner, tour, quick start, getting started, demo data, try
---

This walkthrough takes you through a complete first check. You do not need to change any settings: Fidelis' defaults are fine for a first run.

> [!TIP]
> Want to practise first? **Settings → Demo data → Show demo data** loads fictional projects and results, so you can try everything without touching a real project. A yellow banner shows while demo data is on; click **Exit demo** to go back. All screenshots in this guide use this demo data.

## Before you begin

- Fidelis is installed and opens in Trados Studio (see [How to install and open Fidelis](install-and-open)).
- The project you want to check is in the Trados *Projects* view.

> [!TRADOS]
> Save your work in the Trados Editor first. Fidelis checks the **saved** files.

## Step 1: Choose the project

1. In Trados, select the project in the *Projects* view.
2. Open Fidelis. The project's name appears at the top left of Fidelis.

To pick another project from inside Fidelis, click the project name or press <kbd>Ctrl</kbd>+<kbd>O</kbd>. See [Opening a Trados project](open-a-project).

## Step 2: Run the check

1. Click **Run QA Check** on the Dashboard, or press <kbd>F5</kbd>.
2. Fidelis opens the **QA Run** screen and shows each step as it works through the files.
3. When it says **QA check complete**, click **View results**.

![A QA check from start to finish: Run QA Check, the progress of each step, then View results.](media/run-qa.gif "A complete QA check of a 20-file sample project, from Run QA Check to the results.")

## Step 3: Look at the results

**QA Results** lists every finding. The tiles at the top count them: total issues, critical issues (errors), warnings, and so on.

- Click **Open** above the table to see only the findings nobody has looked at yet.
- Use **Severity** to start with errors, the most serious findings.

See [Reviewing QA findings](review-findings) for every filter.

## Step 4: Open a finding

1. Double-click a finding (or select it and press <kbd>Enter</kbd>). It opens on the **Translation** screen with a details panel on the right.
2. Read **Detected issue**: what is wrong. **Expected behavior** says what Fidelis expected instead.
3. Look at the highlighted part of the source and translation.

## Step 5: Decide

| If the finding is… | Do this |
|---|---|
| A real error | Click **Edit translation**, correct the text and save. See [Correcting a translation](fix-translation). |
| Correct, but you checked it | Click **Mark as Reviewed** (or press <kbd>R</kbd>). |
| Not a problem at all | Click **Ignore** (or press <kbd>I</kbd>). For a rule that is wrong in this context, use **Mark as false positive**. |

![Reviewing findings: select a finding, show its details, mark it as reviewed, then ignore the next one.](media/review-finding.gif "Selecting a finding, opening its details and deciding with Mark as Reviewed and Ignore.")

## Step 6: Check again

After you correct translations, run QA again (<kbd>F5</kbd>). **QA History** then shows which findings are resolved, which are new and which are still there. See [QA History](qa-history).

## You are done

That is the whole cycle: **check → review → correct → check again**. When you are ready, learn how to [share a report](reports) or [check whether a delivery is ready](readiness).
