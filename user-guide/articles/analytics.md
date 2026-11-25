---
title: Translation quality analytics
summary: Follow the QA results of a project over its checks, with trends, breakdowns, resolution figures and hotspots.
related: qa-history, risk, readiness, monitoring
keywords: analytics, quality analytics, trends, breakdown, hotspots, resolution, per 1,000 segments, without findings, QA indicator, coverage, export, dashboard, statistics, metrics
---

## What is this feature?

**Analytics** turns the history of your checks into figures and charts: how many findings there are per 1,000 segments, whether that is improving, where findings concentrate, and how quickly they get resolved.

> [!IMPORTANT]
> These figures measure **QA results, not linguistic quality**. A segment without findings can still be mistranslated, and a finding can be acceptable in context. Meaning, style and fluency are for a linguist to judge.

## When should I use it?

- To report on a project's quality to a client or a manager.
- To see whether a translator's or vendor's deliveries improve over time.
- To find the files, languages or categories that keep producing problems.

## Before you begin

The project needs completed checks. Trends need at least two comparable periods.

## How to use it

1. Open **Analytics** in the sidebar.
2. Choose the project, the date range (*All runs kept*, the last 7, 30 or 90 days, or a custom range) and how to group the checks: **Run**, **Day**, **Week** or **Month** (1).
3. Filter by run, language pair, file, category or severity if you like.
4. Read the tiles, then open the tabs (4).

![Analytics: Run/Day/Week/Month (1), findings per 1,000 segments (2), segments without findings (3), the tabs (4) and Export (5).](media/analytics-annotated.png "The Analytics Overview of a project with three checks.")

![Going through the Trends, Breakdown, Resolution and Hotspots tabs.](media/analytics.gif "The analysis tabs of Analytics.")

### The tiles

| Tile | Meaning |
|---|---|
| **Files scanned** | Files checked, with the segments in scope. |
| **Findings** | Open and reviewed findings, by severity. |
| **Per 1,000 segments** (2) | Findings divided by segments, times 1,000. Lets you compare projects and periods of different sizes. |
| **Without findings** (3) | The share of segments with no finding: Fidelis' *QA indicator*. |
| **New**, **Recurring**, **Resolved**, **Persisting** | As in [QA History](qa-history#what-the-labels-mean), counted over the checks of the period. |

Every figure can be clicked to list the findings behind it.

### The tabs

| Tab | Shows |
|---|---|
| **Overview** | The QA indicator, coverage (what was checked) and findings by category and severity. |
| **Risk** | Where problems are likely next. See [Predicting risks](risk). |
| **Readiness** | Whether the delivery can go. See [Delivery readiness](readiness). |
| **Trends** | Findings per 1,000 segments and new versus resolved findings, period by period. |
| **Breakdown** | Findings by project, delivery, language pair, file, worksheet, category, rule, severity or status. |
| **Resolution** | How long findings take to be resolved, how many are resolved, and how many come back. |
| **Hotspots** | Files, language pairs, categories or rules that keep producing findings. |
| **Findings** | The findings behind the figure you clicked. <kbd>Enter</kbd> opens one in Translation. |

![The Trends tab with two charts.](media/analytics-trends.png "Trends: findings per 1,000 segments by severity, and new versus resolved findings, for each check.")

## What should I expect?

- Periods are compared only when they are comparable (enough segments, the same checks, languages and mostly the same files). Otherwise they are marked **Not comparable**, with the reason.
- **Improving** or **Declining** appears only for real changes (10% or more).
- Ignored findings and false positives are counted apart, never as findings.

## What should I do next?

- **Export** (5) the analytics as Excel, CSV, HTML or PDF for your report.
- Open the findings behind a hotspot and review them.
- Check the **Risk** and **Readiness** tabs before a delivery.

## Common mistakes

| Problem | Solution |
|---|---|
| A period looks better because it has fewer findings | Use the rate (*per 1,000 segments*), not the total. Fewer files means fewer findings. |
| *Not comparable* | The periods used different checks, languages or files. Check with the same profile each time. |
| Presenting the QA indicator as a translation quality score | It counts technical and consistency findings only. Say so when you share it. |
