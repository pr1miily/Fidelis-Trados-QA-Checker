---
title: Finding inconsistent translations (TM)
summary: Find text translated in different ways across the project, and translations that differ from your translation memory.
related: terminology, translation-resources, translation-context, choose-checks
keywords: consistency, inconsistent, translation memory, TM, same source, repetitions, TM target inconsistency, exact match, fuzzy match, different translation
---

## What is this feature?

The **Consistency** category of QA Configuration has three checks:

| Check | Finds | On by default? |
|---|---|---|
| **Inconsistent translations** | The same source text translated differently. Fidelis compares across **all** files of the project. | Yes |
| **Inconsistent sources** | The same translation used for different source texts. | No |
| **Translation memory consistency** | Translations that differ from the project's **translation memory (TM)**. A 100% TM match with another translation is a *TM target inconsistency*, with the TM's translation as the suggested correction. Works inside Trados only. | No: every segment is searched in every TM, which takes time |

## When should I use it?

- On projects with many repetitions, such as software strings, help centers and product catalogs.
- When several translators worked on one project.
- When the client's TM must be followed exactly.

> [!EXAMPLE]
> "Request a refund" is translated *Demander un remboursement* in one file and *Demander une rétrocession* in another. Both segments are reported, so you can choose one translation and use it everywhere.

## Before you begin

- Check that the consistency checks you want are on in your profile: **QA Configuration → Consistency**. Changing a check needs a profile of your own (see [Choosing what to check](choose-checks#change-checks)).
- For **Translation memory consistency**: the project has a TM in Trados. Its option *Compare with TM matches of at least* is 100% by default; lower it (down to 70%) to also see differences from close matches.

## How to use it

1. [Run a QA check](run-qa).
2. In **QA Results**, choose **Category → Consistency**.

![QA Results filtered on the Consistency category.](media/consistency-findings.png "Consistency findings: the differing words are underlined.")

3. Open a finding. Under **Why it was flagged**, the evidence shows how the same source text is translated elsewhere in the project.
4. Decide which translation is right and correct the others. For consistency findings, **Edit translation** can apply your correction to the matching segments too.

> [!TIP]
> **Filters → Same source** shows every segment whose source text appears more than once, with or without findings. Handy to review repetitions in one go.

### Compare with the translation memory while you review

Switch on **Settings → Results & review → Translation memory lookup**. The Translation screen then shows a **Translation memory** panel with the TM matches of the selected segment.

![The Translation memory panel with an exact match marked Target differs.](media/resource-panels.png "Target differs: the TM translates the same source differently from the current translation.")

- *Exact 100%* means the TM has the same source text.
- **Target differs** means the TM's translation is different from the one in your file.
- **Copy** and **Apply to editor** reuse the TM's translation in **Edit translation**.

## What should I expect?

- Consistency findings name the segments that disagree.
- TM findings keep their match: the TM's name, the match percentage and its translation.
- A fuzzy TM match (below 100%) translates a slightly different text, so it is a difference to check, not a definite error.

## What should I do next?

- See all the context of a segment, including its TM matches and terms, in [Translation Context](translation-context).
- After corrections, update the TM from Trados (see [Correcting a translation](fix-translation#what-should-i-do-next)).

## Common mistakes

| Problem | Solution |
|---|---|
| No TM findings at all | *Translation memory consistency* is off by default. Switch it on in QA Configuration, Consistency category. |
| *TM target inconsistency*, but the TM panel shows no match | The TM may have changed since the check: click **Refresh** in the panel, and check that the TM is not hidden. Findings from older versions of Fidelis: run the check again. |
| The same segment is flagged in many files | Correct one, then use **Edit translation** to apply the change to the matching segments. |
