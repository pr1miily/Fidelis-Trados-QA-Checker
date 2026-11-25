---
title: Predicting risks
summary: See which files, language pairs and categories are likely to cause problems next, and why, before you deliver.
related: analytics, readiness, qa-history, monitoring
keywords: predictive QA, risk, risk detection, early warning, critical risk, high risk, moderate, low, insufficient data, prediction, preventive action, false alarm
---

## What is this feature?

**Analytics → Risk** looks at a project's QA history and current state, and shows **where problems are likely next**. Each file, language pair, category, the project and the latest delivery get a level:

| Level | Meaning |
|---|---|
| **Critical risk** | Serious warning signs, for example an error still found in three checks in a row. |
| **High risk** | At least one strong warning sign. |
| **Moderate risk** | At least one warning sign. |
| **Low risk** | No warning sign, with at least two checks of history. |
| **Insufficient data** | Not enough history to say. |

> [!IMPORTANT]
> Risks are **predictions, not findings**. Only a QA check reports errors. A risk tells you where to look first.

The rules behind each level are transparent: every risk lists its evidence, the findings it rests on and a recommended preventive action. No hidden score.

## When should I use it?

- Before a delivery, to decide which files to review more closely.
- When planning a review with limited time.
- When the same problems keep coming back.

> [!EXAMPLE]
> *homepage.sdlxliff* is at **Critical risk**: 16 findings have been carried over from delivery to delivery, and terminology problems keep coming back. The recommended action: review the unresolved findings before completing the delivery.

## Before you begin

The project needs some QA history: with fewer than two checks, most levels are *Insufficient data*.

## How to use it

1. Open **Analytics** and click the **Risk** tab. (On the QA Run screen, **See the risks** in the warning bar takes you there too.)
2. Read **Project risk** (1) and **Latest delivery** (2): the level, after which check, and the files to review before completing the delivery.
3. Under **Early warnings**, read the project's own warning signs.
4. Open **Files**, **Language pairs** or **Categories** and click an item to expand it.

![The Risk tab: Project risk (1) and Latest delivery (2).](media/risk.png "Analytics → Risk for a project with a critical risk.")

![An expanded file: each warning sign with why, its evidence, the findings it rests on and a recommended action.](media/risk-file.png "Each warning sign explains itself and links to its findings.")

For each warning sign you see:

- **Why**: the rule, with its thresholds.
- The **evidence**, with numbers.
- **The findings it rests on**: opens them, and from there in Translation.
- **Recommended**: a preventive action, with a box to record that you took it.

Tell Fidelis whether a risk helped with **Useful** or **False alarm**. **History** lists earlier assessments and what actually happened in the next check.

> [!TIP]
> With the optional [AI review](ai-review) on, **Summarize with AI** writes a short summary and review plan from the risks and their evidence (no segment text is sent). It is labelled *AI-generated · not verified*.

## What should I expect?

- Levels update after every check.
- The risk uses every check kept for the project; the date range and filters of Analytics do not apply.
- Nothing is changed: not a translation, a finding nor its status.

## What should I do next?

- Review the files at high or critical risk first.
- Check [delivery readiness](readiness): its *Predicted risk* gate uses these levels.

## Common mistakes

| Problem | Solution |
|---|---|
| Everything says *Insufficient data* | Run more checks; two are needed for a level. |
| Treating a risk as an error | A risk is a prediction. Look at the findings it rests on. |
| A risk was wrong | Click **False alarm**: Fidelis keeps the feedback and compares predictions with what happened. |
