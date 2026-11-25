# Delivery readiness and quality gates

**Analytics → Readiness** answers one question before a delivery: *can it go?* It checks the delivery and each of its files against **quality gates**, records the reviewers' decisions, and exports a **Delivery Readiness Report**. It sits in the same workflow as the rest of Fidelis: Check (QA Run) → Understand (QA Results, Translation) → Track (QA History) → Predict (Analytics → Risk) → Approve for delivery (Analytics → Readiness).

Readiness is computed from what Fidelis already has: the QA results and history kept on this computer (see [QA History](qa-history.md)), the predicted risk (see [Predictive QA](predictive-qa.md)) and the project's files and resources as they are now. Nothing is changed: not a finding, a status, a file or a risk. **Missing evidence never passes**: a gate that cannot be checked is *Not checked*, never a pass. The gates measure QA results, not linguistic quality.

## The screen

One workspace, in three parts. The range, period and filters of Analytics do not apply to it and are hidden, with the figures and the Analytics export.

- **Header**: the delivery's status, the project's language pairs, files, latest QA run, the gates version, when it was assessed and why it has its status. **Reassess** reads the files (SHA-256) and the decisions recorded again (inside Trados, for the project open). **Report** exports the Delivery Readiness Report. Under it, the overview: quality gates passed, failed (blocking), warnings (and approved exceptions), not checked, files needing attention, pending reviews, and how current the evidence is (*Current*, *n changed*, *Checking…*, *Not verified* outside Trados, or *Not known* for a project not open; read more than 15 minutes ago, it asks to reassess). Each opens the section behind it.
- **Sections**: *Quality gates*, *Files*, *Outstanding findings*, *Reviews* and *History*.
- **The panel on the right**: the delivery, or the file selected anywhere in the sections, with its review. For a file: its status, why, its quality gates and its outstanding findings. *Back to the delivery* returns to the delivery.

The section, the file selected, the search and filter of the files and the gates opened are kept while you open findings in Translation or QA Results and come back.

| Indicator | Meaning |
|---|---|
| Ready · Ready with warnings · Blocked · Needs review · Not evaluated | The status of the delivery or a file |
| Passed · Failed · Warning | A gate's result: failed blocks when the gate is mandatory, a warning does not |
| Results outdated · Not scanned · Scan failed · Resource missing | A gate that fails for missing or stale evidence (a changed file, a file never scanned, a failed scan, a missing TM or termbase), not for a quality problem |
| Not checked (dashed outline) | The evidence is not known: never a pass |
| Approved exception | A failed gate a reviewer accepted with a reason: it still fails |
| Pending · Approved · Rejected · Outdated · Not required | A review: none yet, in force, or made on evidence or gates that changed since |

Every indicator has a label and an icon; color is never the only cue.

**Quality gates** are grouped as *Blocking the delivery*, *Needs attention* (warnings, exceptions, not checked, reviews pending) and *Passed* (hidden until shown). Each row shows the gate, whether it is mandatory or warning only, the actual result against the requirement, the files and findings affected and its result; opening it shows what it checks, why it has its result, the exception if any, the files (each selects the file), the findings (they open in the *Findings* tab), the QA run and the recommended action. They are the gates of the delivery, or of the file selected.

**Files**: every file of the delivery with its status, language pair, the gates not passing, its outstanding findings, its last successful scan, its evidence (*Current*, *Changed since scan*, *Not scanned*, *Scan failed*) and its review. Search by name or language, filter by status (or *Needing attention*), sort by status, name, findings or last scan. Selecting a file shows it on the right; `Enter` or a double-click opens its outstanding findings.

**Outstanding findings**: the open findings behind the gates not passing, by rule, with their severity and files; each rule, or all of them, opens in the *Findings* tab (and from there in Translation and QA Results).

**Reviews**: whether approval is required, the review state of the delivery and the files, and every decision recorded with its state (*In force*, *Outdated*, *Superseded*).

**History**: the assessments kept and every gate configuration saved.

## Statuses

| Status | When |
|---|---|
| Not evaluated | No completed QA run, or a mandatory gate cannot be checked (the project not open, the files' state not known yet) |
| Blocked | A mandatory gate fails and no reviewer approved it as an exception, or the latest decision is a rejection still in force |
| Needs review | The gates allow it, but no reviewer approved it for the evidence as it is now (no decision, or an outdated one) |
| Ready with warnings | Approved, with a warning-only gate failing or not checked, or with an approved exception |
| Ready | Approved, and every enabled gate passes |

The delivery and every file have their own status, with the reasons in words. The delivery's gates cover all its files; a file's gates cover that file.

## Gates

| Gate | Checks | Default |
|---|---|---|
| QA coverage | The share of the project's files a completed QA run has read | On, mandatory, 100% |
| Up-to-date QA results | No file changed since its latest scan (SHA-256) | On, mandatory |
| No failed scans | No file whose latest QA attempt could not read it | On, mandatory |
| Open errors | Error findings still open (not reviewed, not ignored, not false positives) in the latest scans | On, mandatory, 0 |
| Open warnings | Warning findings still open | On, warning only, 0 |
| Findings per 1,000 segments | Open and reviewed findings per 1,000 segments in QA scope | Off, 10 |
| Mandatory categories | QA categories that must have no open finding | Off |
| Predicted risk | The highest risk level allowed (Analytics → Risk) | On, warning only, Moderate |
| TMs and termbases available | No TM or termbase of the project missing | On, mandatory |
| Nothing carried over | No finding still found by two deliveries in a row or more | On, warning only |
| Approval | A reviewer approved it, for the evidence as it is now | On, mandatory |

**Configuring the gates.** *Configure gates* (in *Quality gates*) edits them in place: enable or disable a gate, make it mandatory or warning only, set its threshold (or the highest risk level, or the categories), reorder the gates, and say why. **Save for this project** or **Save as default for all projects**. Every save is a new version (one numbering for all projects); earlier versions are kept and listed under *History*. The gates in force are the project's latest version, else the default's, else the built-in defaults (version 1). A decision made with an earlier version is outdated.

## Decisions

A reviewer approves or rejects the delivery or a file, in the panel on the right (for the delivery, or the file selected). Fidelis has no user accounts: the reviewer name is **as entered**, not verified, and remembered on this computer for the next decision.

- **Approving over a failed mandatory gate** needs that gate chosen as an exception, with a reason. The gate still fails; the report and the screen list it as an *approved exception*, never as a pass.
- **A rejection** needs a reason.
- *Approve* is not available while the status is *Not evaluated*.
- Nothing is approved automatically.

Every decision is kept with the evidence it was made on (the latest run, the gates version, the files' states and every gate's result). Decisions are **append-only**: never edited or removed. A decision is refused, with the reason, when:

- another decision was recorded meanwhile (another window, the sidebar pane): review again;
- it repeats the decision in force;
- the evidence changed since the screen showed it;
- the reviewer name is empty, an exception or a rejection has no reason, or a failed mandatory gate is not among the exceptions.

## Revalidation

A decision is in force only while its evidence holds. It becomes **outdated**, and the status goes back to *Needs review* or *Blocked*, when:

- a file changes (its SHA-256 differs from its latest scan);
- a new QA run completes, or findings change;
- a scan fails, or a TM or termbase goes missing;
- the gates configuration changes (a new version);
- the predicted risk level changes (with the *Predicted risk* gate on).

The screen says so ("outdated, the evidence or the gates changed since"). An assessment is kept on this computer whenever the status or the evidence changes (up to 500), listed under *History*.

## Delivery Readiness Report

**Delivery Readiness Report** (Excel, CSV, HTML or PDF), saved in *Downloads* (inside Trados) or downloaded:

- **Summary**: project, status and reasons, latest QA run, when assessed, gates version, files by status, the delivery decision.
- **Gates**: every gate of the delivery and each file, with its result, actual and expected values, approved exception, files, finding IDs, run and recommended action.
- **Files**: status, reasons and decision of each file.
- **Decisions**: every decision recorded, with its reviewer, exceptions, reason, gates version, and whether it is still in force.

## Limits

- The project's files, their changes and its resources are known for the project open only. For another project, the status is *Not evaluated*.
- Checks of external files (*QA Run → External files*) are kept in a history of their own and never count in a project's gates (see [External files](external-files.md)).
- The range and filters of Analytics do not apply: readiness uses every run kept for the project.
- Everything is kept on this computer (see [Data retention](../legal/data-retention-policy.md)); decisions are not shared with other computers.
