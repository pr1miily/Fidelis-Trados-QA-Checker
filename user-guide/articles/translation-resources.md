---
title: Translation memories and termbases
summary: Which translation resources Fidelis uses, where they come from, and how to see their matches while you review.
related: terminology, consistency, open-a-project, settings
keywords: TM, translation memory, termbase, TB, resources, MultiTerm, GroupShare, lookup, connect, select resources
---

## What is this?

A **translation memory (TM)** stores sentences that were translated before, so the same text can be translated the same way again. A **termbase (TB)** is a dictionary of approved (and sometimes forbidden) terms for a client or subject.

Fidelis uses **the TMs and termbases of the Trados project**. You do not connect them in Fidelis: they are the ones set up in the project in Trados. Fidelis only reads them during a QA check.

## When should I use it?

- Before a check, to confirm that the right TM and termbase are in the project.
- While you review, to see the TM matches and terms of a segment next to its findings.

## Before you begin

> [!TRADOS]
> To add or change the project's TMs and termbases, use Trados: *Project Settings → Language Pairs → All Language Pairs → Translation Memory and Automated Translation* (TMs) and *Project Settings → Termbases*. Then click **Reload from Trados** in Fidelis.

## How to see which resources a project uses

1. Open **Projects** (<kbd>Ctrl</kbd>+<kbd>2</kbd>).
2. In the project details, look at **Translation memory** and **Termbase**.

## How to show TM matches and terms while you review

1. Open **Settings** (<kbd>Ctrl</kbd>+<kbd>9</kbd>) → **Results & review**.
2. Switch on **Translation memory lookup** (1) and **Termbase lookup** (2).

![Settings, Results & review: the Translation memory lookup (1) and Termbase lookup (2) switches.](media/settings-lookups.png "Two switches add a Translation memory and a Termbase panel to the Translation screen.")

3. Open the **Translation** screen and select a finding. Above the table, the **Translation memory** panel shows matches for the selected segment and the **Termbase** panel shows its terms.

![The Translation memory and Termbase panels above the findings table.](media/resource-panels.png "The TM panel shows an exact match whose target differs; the Termbase panel shows the approved term and a forbidden one.")

## What should I expect?

- A TM match shows its match percentage, the TM's name, and its source and translation. *Target differs* means the TM translates the same source differently.
- A term shows its approved translation, its status (for example *Approved* or *Forbidden*) and the termbase's name.
- **Copy**, **Apply to editor** and **Insert** help you reuse a match or a term while you [correct a translation](fix-translation).

> [!NOTE]
> Each selected segment is one search in each TM and termbase. With a large remote (GroupShare) termbase this can take a moment. The lookups work inside Trados Studio only; they never change the TM or the termbase.

## Managing TMs and termbases in Fidelis

Fidelis also has two screens of their own for the project's resources. They work **inside Trados Studio only**.

- **Termbases** (<kbd>Ctrl</kbd>+<kbd>4</kbd>): search the project's termbases, view entries in full, add, edit and delete entries, import and synchronize terminology files, and export. See [Checking terminology](terminology#maintaining-the-termbase).
- **Translation Memories**: search and browse the project's TMs, edit an entry, find duplicates and outdated entries (**Cleanup**), and **Export Translation Memory**.

![Pending: the Termbases and Translation Memories screens.](pending "These screens need a real Trados project: they cannot be shown with the fictional demo data used for this guide's screenshots.")

## Common mistakes

| Problem | Solution |
|---|---|
| The terminology step of a check says *Skipped: the project has no termbase* | Add a termbase to the project in Trados, then **Reload from Trados**. |
| A GroupShare termbase is *not searched* | Sign in to the GroupShare server in Trados (open the termbase in Trados once). |
| The panels do not appear on the Translation screen | Switch on the lookups in **Settings → Results & review**. |
