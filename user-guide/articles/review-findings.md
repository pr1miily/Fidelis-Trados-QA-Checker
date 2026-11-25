---
title: Reviewing QA findings
summary: Find your way through the results of a check, filter them, and mark each finding as reviewed or ignored.
related: explain-findings, fix-translation, translation-context, reports
keywords: QA results, findings, issues, filter, search, severity, category, status, open, reviewed, ignored, bulk, mark as reviewed, ignore, reopen, segment numbers, export
---

## What is this feature?

After a check, every finding is listed in two places:

- **QA Results** (<kbd>Ctrl</kbd>+<kbd>6</kbd>): the overview of a check, with totals, filters and export.
- **Translation** (<kbd>Ctrl</kbd>+<kbd>3</kbd>): the same list, with a **details panel** where you review and correct.

Each finding has a **status**:

| Status | Meaning |
|---|---|
| **Open** | Nobody has decided yet. |
| **Reviewed** | Someone checked it. It stays in the list. |
| **Ignored** | Not a problem. Hidden from *Open* and, by default, left out of reports. |

## When should I use it?

Right after every check, and whenever you continue reviewing a project.

## Before you begin

You need at least one completed check. See [Running a QA check](run-qa).

## How to use it

### Get an overview in QA Results

![QA Results: the tiles (1), the status filter (2), search (3), Filters (4), Translation context (5) and Export (6).](media/qa-results-annotated.png "QA Results shows the latest check of the current project.")

1. **Tiles** (1): files and segments checked, total issues, critical issues (errors), warnings, passed checks, duration and corrected segments. Click a tile such as *Critical issues* to filter by it.
2. **Status** (2): **All**, **Open**, **Reviewed** or **Ignored**.
3. **Search** (3), or <kbd>Ctrl</kbd>+<kbd>F</kbd>: look for words in the source, translation, issue or file name.
4. **Severity**, **Category** and **Filters** (4) narrow the list further.
5. **Translation context** (5) shows everything about the selected segment. See [Translation Context](translation-context).
6. **Export** (6) saves the findings as a file. See [Reports and export](reports).

The run selector next to **Export** opens an earlier check of the project.

### Narrow the list with filters

![Filtering: Open findings, Severity Error, Category Numbers, then the Filters menu.](media/filters.gif "Combine the status, Severity, Category and the other filters. Each active filter appears as a chip you can remove.")

**Filters** holds every filter, including those not shown in the bar:

![The Filters menu.](media/filters-menu.png "Filters: tick Show in bar to keep a filter visible in the bar.")

- **Segment QA status**: all segments, segments with or without findings, or segments not checked.
- **Same source**: segments whose source text appears more than once.
- **Finding status**, **Severity**, **Category**, **File**.
- **Segment numbers**: type `10-80`, or several separated by commas, such as `1, 4, 10-80`.
- **Reset filters** clears them all. Fidelis remembers your filters for next time.

### Review findings one by one on the Translation screen

1. In QA Results, double-click a finding or press <kbd>Enter</kbd>. It opens on the **Translation** screen.
2. The details panel on the right shows the problem, with the source and translation highlighted.
3. Decide, using the buttons at the bottom of the panel:

![The actions of a finding: Mark as Reviewed (1), Ignore (2), Ignore Rules (3), Edit translation (4) and Open in Trados Editor (5).](media/review-actions.png "The actions at the bottom of the details panel.")

| Button | Key | What it does |
|---|---|---|
| **Mark as Reviewed** (1) | <kbd>R</kbd> | You checked it. A reviewed finding shows **Reopen** instead. |
| **Ignore** (2) | <kbd>I</kbd> | Not a problem. |
| **Reopen** | <kbd>U</kbd> | Back to *Open*. |
| **Ignore Rules** (3) | | Ignore this kind of finding from now on. See [Understanding a finding](explain-findings#stop-a-finding-from-coming-back). |
| **Edit translation** (4) | | Correct the segment. See [Correcting a translation](fix-translation). |
| **Open in Trados Editor** (5) | | Opens the file in Trados at this segment. |

Use <kbd>↑</kbd> and <kbd>↓</kbd> to move to the previous or next finding. Drag the left edge of the panel to make it wider.

![Reviewing two findings in a row.](media/review-finding.gif "Select a finding, show its details, then Mark as Reviewed or Ignore.")

### Act on many findings at once

On the Translation screen, tick several findings (or select them and press <kbd>Space</kbd>). The bulk actions then apply to all of them, including **Set segment status** (inside Trados).

## What should I expect?

- The counters of the status filter change as you review.
- With **Settings → Results & review → Move to the next issue after review** on, the next finding is selected automatically.
- Statuses belong to the check: they are kept with it, in reports and in QA History.

![The Translation screen: QA status of the segments (1), status filter (2), the findings table (3) and the details panel (4).](media/translation-annotated.png "The Translation screen with a finding's details open.")

## What should I do next?

- Not sure why something was flagged? See [Understanding a finding](explain-findings).
- Ready to correct? See [Correcting a translation](fix-translation).
- Done? [Create a report](reports) or [check delivery readiness](readiness).

## Common mistakes

| Problem | Solution |
|---|---|
| You pressed <kbd>R</kbd> on QA Results and nothing happened | The review keys work on the Translation screen. Press <kbd>Enter</kbd> first to open the finding there. |
| The list is empty | A filter is active. Click **Clear all filters**. |
| An ignored finding appears in a report | Choose *All except ignored* in the report options (the default). |
