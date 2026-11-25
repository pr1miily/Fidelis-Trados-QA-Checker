---
title: Running a QA check
summary: Check every file of a project, or only some files, and follow the check while it runs.
related: choose-checks, review-findings, qa-history, trouble-qa
keywords: run QA, check translations, quality assurance, F5, start check, scan, run on selected files, cancel, background, skipped step
---

## What is this feature?

A **QA check** (or *QA run*) reads the translated files of your project and applies a set of checks to every segment: numbers, tags, placeholders, spacing, punctuation, terminology, consistency and more. Everything it finds is listed as a **finding**.

## When should I use it?

- Before you deliver a translation, to catch mistakes you could not see segment by segment.
- When you receive a translation to review, to get a list of likely problems first.
- After corrections, to confirm that the problems are fixed.

> [!EXAMPLE]
> You finished a 20-file website project in French. Before delivery you press <kbd>F5</kbd>. When the check is complete, Fidelis shows 39 errors, among them a discount that became "30%" instead of "20%", and a `{0}` placeholder that disappeared.

## Before you begin

> [!TRADOS]
> **Save your work in the Trados Editor.** Fidelis checks the saved files, so unsaved changes are not checked.

- The right project is selected (see [Opening a Trados project](open-a-project)).
- Optional: choose which checks run in [QA Configuration](choose-checks). The defaults work well for a first check.

## How to use it

### Check the whole project

1. Press <kbd>F5</kbd> from any screen, or click **Run QA Check** on the Dashboard, the Projects screen or the **QA Run** screen.
2. The **QA Run** screen shows the progress: the current step, the current file, files and segments processed, and the findings so far.
3. When it says **QA check complete**, click **View results** (or press <kbd>Enter</kbd>).

![The QA Run screen before a check, with Run QA Check (1), an early warning with See the risks (2), and the Project files / External files switch (3).](media/qa-run-start.png "The QA Run screen before a check. The warning comes from the project's QA history.")

![A QA check from start to finish.](media/run-qa.gif "A complete check: Run QA Check, the steps, then View results.")

### Check only some files

1. Open **Projects** (<kbd>Ctrl</kbd>+<kbd>2</kbd>) and scroll to **Files**.
2. Tick the files you want to check. **Recently updated** shows only the files changed since their last check.
3. Click **Run QA on files**.

![The Files list on the Projects screen, with All files (1), Recently updated (2), the QA status column (3) and Run QA on files (4).](media/project-files.png "Select files, then Run QA on files. QA status shows the result of each file's latest check.")

### While it runs

- **Run in background** lets you use other screens. The sidebar shows the progress.
- **Cancel run** stops the check.

## What should I expect?

![The QA Run screen after a check: View results (1) and Create report (2).](media/qa-run-complete.png "When the check is complete, each step shows how many issues it found.")

- Each step shows how many issues it found.
- A step can be **Skipped**, with the reason, for example *The project has no termbase* or *AI assistance is disabled*. Skipped checks are not counted as passed.
- Inside Trados, the last step confirms that the check did not change any file.
- The check is saved: you find it again in **QA Results**, **QA History** and **Reports**.

## What should I do next?

- [Review the findings](review-findings).
- [Create a report](reports) for your client or team.
- After corrections, run the check again and look at [QA History](qa-history).

## Common mistakes

| Problem | Solution |
|---|---|
| A correction you just made is still reported | It was not saved in Trados when the check ran. Save the file, then check again. |
| The terminology or TM step is *Skipped* | The project has no termbase or TM, or Trados could not open it. See [Problems during a QA check](trouble-qa#a-step-is-skipped). |
| *Files changed on disk during the run* | Trados saved a file while Fidelis was reading it. Run the check again. |
| The check takes long | A remote (GroupShare) termbase is the usual cause. See [Problems during a QA check](trouble-qa#the-check-is-slow). |
