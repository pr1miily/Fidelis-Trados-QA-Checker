---
title: Understanding a finding
summary: Why Fidelis flagged a segment, what it expected, how sure it is, and what to do when a finding is not an error.
related: review-findings, fix-translation, translation-context, ai-review
keywords: explainable QA, why flagged, explanation, definite error, potential issue, evidence, suggested correction, false positive, ignore rule, assisted resolution, expected behavior, detected issue
---

## What is this feature?

Every finding explains itself. The details panel on the **Translation** screen says **what** is wrong, **why** it was flagged, **what evidence** the check used and, when possible, **how to correct it**. This is sometimes called *explainable QA*.

## When should I use it?

Whenever you are not sure whether a finding is a real error, or you want to correct it quickly.

## Before you begin

Open a finding on the Translation screen: double-click it in QA Results, or select it on the Translation screen and click **Show details** (<kbd>Enter</kbd>).

## How to use it

### Read the details panel

![The details of a finding: severity and check, the source and translation with highlights, and the other findings of the segment.](media/finding-details.png "The top of the details panel: the check, the file and segment, the source and translation with the problem highlighted.")

From top to bottom:

1. **Severity and check**, for example *Error · Numbers · Changed numbers*, and the finding's position in the list.
2. **The title** of the finding and its location (file and segment number).
3. **Source** and **Translation**, with the problem highlighted. Small boxes show spaces and tags that are hard to see.
4. **N findings in this segment**: a segment can have several findings; each is listed.
5. **Detected issue**: what is wrong, in words. **Expected behavior**: what the check expected.

### See why it was flagged

![Why it was flagged (1), Mark as false positive (2) and the suggested correction (3).](media/why-flagged.png "Further down: the rule, the evidence, the false-positive option and the suggested correction.")

**Why it was flagged** (1) names the rule and labels the finding:

- **Definite error**: the segment breaks a technical rule, for example a number that differs from the source.
- **Potential issue**: likely wrong, but it depends on context.

Below it, the **evidence**: what was found in the source and in the translation, and where relevant the TM match, the termbase entry, the other translations of the same text, the length limit or the reviewer comments.

### Use the suggested correction

When Fidelis can propose a fix, **Suggested correction** (3) shows it, marked *Suggestion only · not applied*.

- **Use in editor** puts it into **Edit translation**, where you can change it before saving. Nothing is saved until you save the edit.
- Suggestions are **never applied automatically**.

### When the finding is not an error: mark it as a false positive

A **false positive** is a finding that is not actually a mistake, for example a number that was changed on purpose.

1. Click **Not an error? Mark as false positive** (2).
2. Optionally say why, for example *a brand name, or an intended difference*.
3. Click **Mark as false positive**.

![The false-positive form with an optional reason.](media/false-positive.png "Mark as false positive: the finding is ignored and your note is kept.")

The finding is ignored, and later checks ignore it again as long as the segment and the message stay the same. The QA rules themselves do not change. You can export or clear this feedback in **Settings → QA history → False-positive feedback**.

### Stop a finding from coming back

For a finding that will keep returning (a product name that always stays in English, for example), add an **ignore rule**:

1. Click **Ignore Rules → Add to Ignore Rules…**
2. Choose where it applies: this exact segment, translations that contain a given text, everywhere in this file, or the whole project.
3. Save. Findings that match are left out of later checks; QA Results counts them as *suppressed by ignore rules*.

![The Ignore Rules menu.](media/ignore-rules.png "Ignore Rules: add a rule, or manage the existing rules.")

**Manage Ignore Rules** opens the list in QA Configuration, where you can remove a rule.

### See the history of a finding

**QA history of this finding** shows when it was first found, in which checks, and whether it was resolved and came back. See [QA History](qa-history#the-history-of-one-finding).

## What should I expect?

- Explanations and evidence are always available, without AI.
- With the optional [AI review](ai-review) switched on, **AI suggestions** add a verdict (is it likely a real error here?) and up to three alternative translations, each with a reason and a confidence.

## What should I do next?

[Correct the translation](fix-translation), or mark the finding as reviewed and move on with <kbd>↓</kbd>.

## Common mistakes

| Problem | Solution |
|---|---|
| Using **Ignore** for something that comes back in every check | Use an ignore rule or **Mark as false positive** instead. |
| Switching a whole check off because of one wrong finding | Keep the check: one false positive is better handled with the options above. |
| Expecting the suggestion to be saved | Suggestions are only proposals. Use **Use in editor**, then save the edit. |
