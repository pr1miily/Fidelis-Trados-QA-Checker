# Translation quality analytics

**Analytics** (sidebar, *Quality assurance*, under *QA History*) shows the QA results of a project over its QA runs: an overview, trends, breakdowns, resolution performance and hotspots, with the findings behind every figure. It is computed from the QA history kept on this computer (the completed runs and the findings stored with them, see [QA History](qa-history.md)): nothing is estimated, sampled or stored apart, and nothing is changed. Findings and their statuses, files, TMs, termbases and project configurations are only read.

## What the figures measure

They count what the QA checks of the profile found. They measure **QA results, not linguistic quality**: a segment without findings can still be mistranslated, and a finding can be acceptable in context (mark it a false positive). The checks find technical and consistency problems (numbers, tags, punctuation, terminology, length…); meaning, style and fluency are for a linguist to judge. Figures compare like with like only: the same checks, language pairs and files, and enough segments. The screen and every export say so.

## Choosing what to look at

| Control | What it does |
|---|---|
| Project | The project open (default) or another project with QA runs kept; its history is read when chosen. Its findings open in Translation and QA Results once the project is open (*Open project*). |
| Date range | *All runs kept*, the last 7, 30 or 90 days, or a custom range (local dates, inclusive). |
| Period | *Run*, *Day*, *Week* (from Monday) or *Month*: how runs are grouped for the trends. |
| Run, Language pair, File, Category, Severity | Filters: deliveries (QA runs) chosen, source → target pairs, files, categories, severities. A finding filter (category, severity) changes the findings counted, never the segments: a rate stays per 1,000 segments in scope. |
| Export | Excel (one sheet per part), CSV (the parts one after the other), HTML or PDF, for the project, range and filters shown. |

Every figure, chart and table follows the same choices. They, the tab and what is drilled into are kept while you open findings in Translation or QA Results and come back.

## How things are counted

- **Files scanned** are distinct files: a file scanned several times in the range counts once, with its **latest scan** there. Rescans are never added up.
- **Findings** are the open and reviewed findings of those latest scans. **Ignored** findings (by a reviewer), findings **ignored by an Ignore Rule** and **false positives** are counted apart, never as findings and never as resolved. Findings fixed in Fidelis after the run (and re-checked) are no longer findings of that run.
- **AI findings** (suggestions to verify) and findings **with a suggested correction** are shown apart.
- **Per 1,000 segments**: findings ÷ the segments in QA scope of the files scanned × 1,000. Segments the QA profile leaves out (status, locked, matches) are not in the denominator.
- **New, recurring, resolved** come from comparing each run with the previous successful scan of each of its files, exactly as in QA History, counted **per rescan**. A finding is resolved only when a later scan checked it (the file read, the check run, the segment in scope) and no longer found it, and it was not ignored. A finding ignored when it was last found and then gone is *gone while ignored*, not resolved. Failed, skipped and partial scans never resolve anything, and missing history is never read as a resolution.
- **Persisting**: findings of the latest scan of each file that the previous scan of the file found too.
- **Coverage**: files whose latest attempt in the range could not be read, project files no run of the range scanned, and runs on selected files only, are listed above the tabs and in the *Overview*.

## Overview

The tiles: files scanned (with the segments in scope), findings (by severity), findings per 1,000 segments, **without findings** (the QA indicator below), new, recurring, resolved and persisting. Each opens the findings behind it.

The *Overview* tab:

- **QA indicator: segments without findings**: the segments in QA scope of the latest scan of each file without a finding that is open or reviewed, divided by all those segments. No weighting (one finding or five in a segment count the same); ignored findings and false positives do not lower it. *The findings that lower it* lists them. It is a QA result, not a translation quality score, and is compared only between comparable periods.
- **Coverage**: files scanned of the files in the project, scans and runs, segments in scope and left out, failed files, files not scanned, runs on selected files.
- **Findings by category** and **by severity**, each bar opening its findings, and what is not counted (ignored, ignored by rule, false positives) and what is to verify (AI findings, suggestions).

## Trends

Two charts, with legends and a tooltip on every column (a click lists its findings): **findings per 1,000 segments** by period, by severity, and **new and resolved findings** by period. A table of the periods: runs, files and segments, findings, the rate, segments without findings, the comparison with the period before, new / recurring / resolved, and the largest category changes.

Rates, not totals: a period with fewer files or segments is not an improvement because it has fewer findings. A period is **compared** with the one before only when both have at least 200 segments in scope, the same language pairs, the same checks, and at least 80% of their files in common. Otherwise it is **Not comparable**, with the reasons (a dashed column in the chart). Comparable periods are **Improving** or **Declining** when the rate changes by 10% or more (and at least half a finding per 1,000 segments), otherwise **Stable**. The first and the last period are compared the same way.

## Breakdown

The findings by **project** (each project's own runs kept; the range, language pair, category and severity filters apply; a row opens that project's analytics), **delivery** (each run with its own scans), **language pair**, **file**, **worksheet**, **category**, **rule**, **severity** or **status**: findings by severity, share of all findings, segments and rate (by project, delivery, language pair and file), and the ignored ones and false positives. A file is marked **Unusually high** when its rate is at least twice the median of the files with 50 segments in scope or more (at least three such files) and 5 more per 1,000 segments, with 5 findings or more. `Enter` or a double-click on a row lists its findings.

## Resolution

- **Time to resolve**: average and median days from the scan that first found a finding to the scan that no longer found it, for findings resolved in the range.
- **Resolution rate**: per rescan, the findings (not ignored) of a previous scan that the next scan no longer found, of all those compared with a next scan. The denominator is shown.
- **Recurrence**: of the findings resolved in the range and checked again later, those found again.
- **Persisting** and **unresolved across deliveries** (still found at the end of the range by two scans in a row or more, a rescan of an unchanged file not counted again; a file not read in between is skipped, not resolved), with the run that first found each one.
- **False positives**, tracked apart; **Fixed in Fidelis** (edits and *Fix with AI* after the run).
- **Most recurring rules**: the checks whose findings came back after being resolved, with how many are still open.

## Hotspots

Files, language pairs, categories or rules that keep producing findings, from the runs of the range: runs with findings of all runs that checked it, findings, errors, findings repeated across deliveries (found by two runs or more), findings unresolved across deliveries, and the rate in the first and the last period. Labels, only with at least 3 runs that checked the area (otherwise *Not enough history*):

| Label | When |
|---|---|
| Frequent | Findings in at least 3 of every 4 runs that checked it, 3 findings or more |
| Repeated | 3 findings or more found by two runs of the range or more |
| Errors | 3 errors or more, at least 30% of its findings |
| Unresolved | 3 findings or more still found by two scans in a row or more |
| Deteriorating | The first and last periods comparable, the rate 25% higher or more and at least 3 more findings |

## Findings behind a figure

The *Findings* tab lists the findings of the figure chosen (a tile, a bar, a chart column, a row, a hotspot), with their run, file, segment, severity, rule and status. `Enter` or a double-click opens one in Translation (in its run). **Show in QA Results** opens the run in QA Results filtered to the files, checks and severities of the findings listed; when they come from several runs, it opens the latest of them (its number and how many of the findings are in it are on the button). For a project that is not open, *Open project* opens it first.

## Export

The export holds the same figures, from the same records, for the same project, range and filters: an executive overview (what the figures measure, every figure with how it is counted, the QA indicator, persisting and unresolved findings), the trends, the categories and rules by severity, the files, the unresolved findings, the resolution performance with its denominators, and every finding of the latest scans with its run, file, segment and finding ID. It is saved in *Downloads* (inside Trados) or downloaded.

## Performance

The figures are computed from the history already read for QA History (each run's findings are read once and kept); another project's history is read when it is chosen. A history of 40 deliveries of 50 files with 20 findings each (40,000 findings) is analysed in a few seconds; tables show only the rows in view.
