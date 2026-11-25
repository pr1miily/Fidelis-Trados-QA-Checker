# QA History and change detection

Screen: *QA History* (sidebar, *Quality assurance*; command palette). Source: [`src/qa/history.ts`](../../src/qa/history.ts) (comparison), [`src/state/historyStore.ts`](../../src/state/historyStore.ts) (loading), [`src/screens/history/HistoryScreen.tsx`](../../src/screens/history/HistoryScreen.tsx), [`src/screens/history/FindingHistory.tsx`](../../src/screens/history/FindingHistory.tsx).

After a correction round or a new delivery, QA History answers: which errors are new, which were fixed, which are still there, which came back, and which files need attention, finding by finding, never by comparing totals.

## What is kept

Every completed QA run of a project is kept with its findings, review statuses and the SHA-256 of each file it read (the run history QA Results and Reports use; nothing is copied, nothing is invented). Each run also records the files it could not read and the segments it left out of the QA scope. How many runs are kept is set in *Settings → QA history* (below).

## How findings are matched

Each finding of a run is compared with the findings of the **previous successful scan of the same file**: the latest earlier run that read that file. A run on selected files therefore compares each of its files with that file's own last scan.

A finding is the same finding when it has:

- the same **file**: the Trados file id (a file updated by a return package or renamed keeps it); a file removed and added again under a new id is the same file when its name and target language are, and is shown as *Replaced*;
- the same **QA check**;
- the same **source text** of its segment: tags, character references, spacing and case left out, so a delivery segmented differently (other segment ids or numbers) still matches.

Within one file, check and source text, findings are paired by message and translation, then by message, then in segment order, so a source text repeated in the file is compared occurrence by occurrence.

| Change | Meaning |
|---|---|
| **New** | Not found in the previous scan of the file, and never found before |
| **Recurring** | Not found in the previous scan, but found in an earlier one: it had been resolved and is back |
| **Changed** | Still found, but its translation, its message, its severity, its category or its place (paragraph or segment) is different |
| **Persisting** | Still found, unchanged: unresolved |
| **Resolved** | Found in the previous scan, no longer found |
| *Not compared* | Not checked in both scans (below): counted apart, never as resolved or new |

A finding fixed by an edit in Fidelis after its run (a re-check after the edit found it resolved) no longer counts as a finding of that run. Review statuses (*Open*, *Reviewed*, *Ignored*) are the run's own and are not changed by the comparison: a persisting finding can be *Reviewed*, an ignored one can be *New*.

## Only what was checked in both scans

A finding is compared only when both scans checked it:

- the file was read in both runs: a file the run **could not read** (*Scan failed*), **left out** of a run on selected files (*Not in this run*) or **no longer in the project** (*Removed*) has none of its findings resolved;
- the **check ran** in both runs: a check switched off in the profile, or one that could not run (termbase or TM not searched, AI review not run), makes its findings *not compared*; QA History names the checks that ran in only one of the scans;
- the segment was **in the QA scope** of both runs (segment statuses, locked segments, exact and perfect matches, repetitions of the profile).

## File changes

| Since previous scan | Meaning |
|---|---|
| *First scan* | No earlier successful scan of the file |
| *Content changed* | Its SHA-256 differs from the previous scan (an edit, a return package, a new delivery): not the modification date |
| *Unchanged* | Same SHA-256 |
| *Change not known* | The previous scan was made before runs recorded file fingerprints (before this version): whether the file changed is not known; its findings are still compared |
| *Replaced* | Added again under another Trados file id |
| *Scan failed*, *Not in this run*, *Removed* | As above |

The *Now* column compares each file as it is now with its last scan (the SHA-256 read again, read-only): *Changed since · re-QA*, *Scan failed · re-QA*, *Not scanned*. **Re-QA N files** (in the header) runs QA on those files only; unchanged files are not checked again. Files needing attention (changed since, failed, with new or recurring findings) are listed first. Changes in the QA configuration or in the project's TMs and termbases are not detected from the files: when they changed, run QA on every file.

## The screen

- **Compare**: the run looked at (the latest by default) with the previous scan of each file, or with a run picked.
- **Figures**: findings of the previous scans and of this run; *New*, *Recurring*, *Changed*, *Persisting*, *Resolved* (a click filters the findings), *Not compared*; errors, warnings and info before and now.
- **Findings**: each finding with its change, severity, file, segment, source, previous and current translation, issue, and what changed. The details give the finding's history (below) and **Open in Translation** for a finding of the run looked at.
- **Files**: each file's change since its previous scan, its state now, the runs compared, findings before and now, and its new, recurring, changed and resolved findings.
- **Runs**: every run kept, newest first: date, profile, files (selected, failed), findings by severity with the difference from the run before; *Look at* a run, or *Compare with* an earlier one.

The runs are read once, then again only when a run is added or removed, or the open run's findings are fixed or added by a re-check. The screen stays as it was (comparison, tab, filters, selection, scroll) while other screens are open; another project starts with its own.

## A finding's history

In QA History's details and in Translation (**QA history of this finding** in the details panel, read when opened): when the finding was first detected, how many runs found it, the runs where it was resolved and those where it reappeared, and every run with its verdict (*Found*, with that run's translation, severity and category; *Not found (resolved)*; *Not checked*) and what changed since the previous run that found it (severity, category, translation). In Translation it also says how the finding compares with the previous scan (*New*, *Persisting*…).

## Retention and cleanup

*Settings → QA history*:

- **Runs kept per project**: the newest 10, 25, 50 (default), 100 or 200, or all; up to 500 runs in all projects together (the run records are kept in the plug-in's browser storage).
- **Remove runs older than**: never (default), 30, 90, 180 or 365 days.
- **Clean up now**: removes the runs beyond these settings at once, after confirmation.
- **False-positive feedback**: how many findings are marked as false positives on this computer; **Export** saves them (JSON, with the segment texts and notes), **Clear** removes them after confirmation (later runs report those findings again). See [False positives](qa-results.md#false-positives).

Runs beyond the settings are also removed after each completed QA run. A project's latest run and the run open are always kept. Removing a run removes it from QA History, QA Results and Reports, with its findings and review statuses; translation files and projects are not affected.

## Kept apart

- External files (*QA Run → External files*) have a history of their own and never appear in a project's QA History.
- QA History reads; it never changes translation files, projects, TMs, termbases or review statuses.

## Tests

`tests/history.test.ts`: three deliveries with new, changed (translation, severity, segment), persisting, resolved and recurring findings; a run picked for the comparison; a failed scan, a check that did not run, a segment outside the scope and a run on selected files (nothing resolved by them; each file compared with its own last successful scan); a file added again under a new id; findings fixed by an edit; review statuses unchanged; repeated source texts; retention per project.
