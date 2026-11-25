# Predictive QA and risk detection

**Analytics → Risk** shows where quality problems are likely next in a project: its files, language pairs, QA categories and latest delivery, each rated **Critical, High, Moderate or Low risk**, or **Insufficient data**. A warning on the *QA Run* screen shows it before a run starts.

Risks are **predictions, not findings**. They come from transparent rules over the QA history (the same runs, findings and comparisons as [QA History](qa-history.md) and [Analytics](quality-analytics.md)) and the project as it is now. Only a QA run reports errors; a risk is never shown as one. No machine-learning model is used: rules first, measured against what actually happened (see *History*), before anything else is considered.

## How a level is decided

| Level | When |
|---|---|
| Critical | An indicator is critical (an error still found by 3 scans in a row or more), or two indicators or more are high |
| High | At least one high indicator |
| Moderate | At least one moderate indicator |
| Low | No indicator, and at least 2 scans (of the file; runs for a pair or category) |
| Insufficient data | No indicator, and fewer than 2 scans: too little history to call it low |

The project's level is the highest of its own indicators and of its files, language pairs and categories; with fewer than 2 runs and nothing found it is *Insufficient data*, never low. There is no numerical score.

## The indicators

Each has a threshold, its evidence (the facts with their numbers, and the previous findings it rests on), how much history it rests on (*strong*: 4 scans or more; *some*: 2–3; *limited*: fewer) and a recommended preventive action. Only indicators the data supports are evaluated.

| Indicator | Applies to | Moderate | High | Critical |
|---|---|---|---|---|
| Unresolved across deliveries (still found by 2 scans in a row or more; a rescan of an unchanged file, same SHA-256, does not count again) | File | 1–2 findings | 3 or more | An error found by 3 scans in a row or more |
| | Language pair, project | 3 or more | 10 or more | |
| | Category | | 3 or more (hotspot label) | |
| Repeated findings (the same check on the same source text, found by 2 runs or more) | File | 3 or more | 10 or more | |
| | Category | Frequent or repeated (hotspot labels) | | |
| Corrections that did not hold (resolved, then found again) | File | 1–2 | 3 or more | |
| Unusually high density (twice the median of the files, and 5 more per 1,000 segments) | File | without errors | with errors | |
| Above the project rate (1.5 times, 200 segments or more) | Language pair | yes | | |
| Recurring terminology problems (terminology findings found by 2 runs or more) | File | 2 or more | 5 or more | |
| | Language pair | 3 or more | 10 or more | |
| The same kind of problem in every recent scan (the same check in each of the last 3 scans) | File | yes | | |
| Sudden increase (findings per 1,000 segments, last run against the run before, the two comparable) | Project, language pair, delivery | 25% more | 50% more | |
| Occurring more often (first and last period comparable, 25% more and 3 more findings) | Category | | yes | |
| Changed since its last QA scan (SHA-256) | File | yes | with unresolved or repeated findings | |
| Never checked | File | yes | | |
| Its last QA scan failed | File, project | | yes | |
| Files not checked as they are now (changed or never scanned) | Project | yes | | |
| No TM / no termbase in the project | Project | yes | | |
| A TM or termbase of the project missing | Project | | yes | |
| Checks switched off that found problems before | Category | yes | | |
| Many new or returning findings (10 or more) | Delivery | yes | | |

The project's state now (changed or new files, TMs and termbases, checks switched off) is assessed for the project open only. The risk uses every run kept for the project: the range and filters of Analytics do not apply to it.

## What the screen shows

- **Project risk**: the level, after which run, when it was assessed and with which profile, and the count of files by level. **Summarize with AI** (with AI on in AI Settings) sends the risks and their evidence, no segment text, to the AI connection once you allow it, and shows a summary and a preventive review plan, labelled *AI-generated · not verified*. The AI is told to use only that evidence. Everything else works without AI.
- **Latest delivery**: its level, the project's level after the run before, its own indicators and the **files to review before completing it** (high or critical).
- **Early warnings**: the project's own indicators.
- **Files, Language pairs, Categories**: the ones at moderate risk or more (or all), each expandable: for every indicator, what may go wrong, why (the rule), the evidence, **The findings it rests on** (they open in the *Findings* tab, and from there in Translation and the Translation Context), and the recommended action, with a box to record that it was taken. **Useful / False alarm** records your verdict.
- **History**: every assessment kept, and what followed.

Nothing changes a translation, a finding or its status.

## History and measurement

An assessment is kept on this computer whenever the runs, the rules version, the profile or a level changes (up to 200), with the levels and indicators of the time, your feedback and the actions taken. Each file of an assessment is compared with the **next scan of that file**:

| Outcome | When |
|---|---|
| Confirmed | Rated at risk (moderate or more), and that scan found findings |
| False alarm | Rated at risk, and that scan found none |
| Missed | Rated low, and that scan found new or returning findings |
| Correctly low | Rated low, and that scan found nothing new |
| Not scanned yet | No later scan of the file |

The counts are shown as they are; no accuracy is claimed beyond them. The rules have a version (now 2: since version 2, a rescan of an unchanged file is not counted as another delivery), recorded with every assessment; a threshold is never changed without a new version, so earlier assessments stay traceable.
