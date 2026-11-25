---
title: Translation Context
summary: See everything about one segment in one place, its neighbors, TM matches, terms, row details and findings, without changing anything.
related: review-findings, consistency, terminology, explain-findings
keywords: translation context, context, surrounding segments, Excel cell, view full cell, TM matches, terms, details, QA findings, neighbours, neighbors
---

## What is this feature?

**Translation Context** opens a window with everything Fidelis knows about the selected segment, in tabs:

| Tab | Shows |
|---|---|
| **Cell** | For files translated from Excel: the whole Excel cell, with the segment highlighted. |
| **Segments** | The segments around it, as they are now. Click one to select it. |
| **TM & terms** | Its translation memory matches and termbase terms. |
| **Details** | The Excel row: sheet, cells, columns, comments and length limit (for Excel files). |
| **QA findings** | The findings of the segment (and of its Excel cell), with why they matter. |
| **AI** | On request, an AI explanation with a suggestion (needs the optional [AI review](ai-review)). |

It only reads: nothing in this window changes the translation, the workbook, the TMs or the termbases.

## When should I use it?

When a segment cannot be judged on its own: a short UI label, a sentence split across segments, a cell of a spreadsheet, or a term that depends on what comes before.

> [!EXAMPLE]
> The finding says "Save 20% today" was translated with the wrong number. In **Segments** you see the next segment repeats the offer, so you correct both.

## Before you begin

Select a finding on the **Translation** or **QA Results** screen.

## How to use it

1. Click **Translation context** at the end of the filter bar.
2. Click the tabs to see each kind of context.
3. Use <kbd>Alt</kbd>+<kbd>↑</kbd> and <kbd>Alt</kbd>+<kbd>↓</kbd> (or the arrows next to the segment number) to move to the previous or next segment.
4. Drag the corner to resize the window, or use the expand button. <kbd>Esc</kbd> closes it.

![Opening Translation context and going through its tabs.](media/translation-context.gif "Translation context for a terminology finding: Segments, TM & terms, Details, QA findings and AI.")

![The Translation context window on the Segments tab, with the tabs (1) and the previous/next arrows (2).](media/translation-context-segments.png "The Segments tab: the selected segment with the three segments before and after it.")

## What should I expect?

- For files that were not translated from Excel, the **Cell** tab says so; the other tabs still work.
- **TM & terms** searches only when the TM and termbase lookups are on (**Settings → Results & review**) or when you click **Search this segment**. It works inside Trados Studio.
- **AI** needs an AI connection in [AI Settings](ai-review).

## What should I do next?

Close the window and [correct the translation](fix-translation), or mark the finding as reviewed.

## Common mistakes

| Problem | Solution |
|---|---|
| The button is disabled | Select a segment first. |
| *TM and termbase lookups are off* | Click **Search this segment**, or switch on the lookups in Settings. |
| Trying to edit in this window | It is read-only on purpose. Use **Edit translation** in the details panel. |
