---
title: Delivery readiness and quality gates
summary: Check a delivery against quality gates, record an approval or rejection, and export a Delivery Readiness Report.
related: risk, analytics, qa-history, reports
keywords: delivery readiness, quality gates, ready, blocked, needs review, not evaluated, approve, reject, exception, reviewer, sign off, delivery report, gates, approval
---

## What is this feature?

**Analytics → Readiness** answers one question before a delivery: **can it go?**

It checks the delivery, and each of its files, against **quality gates**: rules such as *no open errors* or *every file checked*. Then a reviewer records a decision. The result is one of these statuses:

| Status | Meaning |
|---|---|
| **Ready** | Approved, and every gate passes. |
| **Ready with warnings** | Approved, with a warning-only gate failing, or an approved exception. |
| **Needs review** | The gates allow it, but nobody has approved it for the files as they are now. |
| **Blocked** | A mandatory gate fails, or the latest decision is a rejection. |
| **Not evaluated** | No completed check yet, or a mandatory gate cannot be checked. |

> [!NOTE]
> Missing evidence never passes. A gate Fidelis cannot check is **Not checked**, never a pass.

## When should I use it?

Before every delivery to a client, and whenever someone needs to sign off.

## Before you begin

- At least one complete check of the project.
- Inside Trados, with the project open (Fidelis needs the files and resources as they are now).

## How to use it

1. Open **Analytics** and click the **Readiness** tab.
2. Read the status (1) and why it has it. **Reassess** (2) reads the files and decisions again. **Report** (3) exports the Delivery Readiness Report.
3. Open the sections: **Quality gates** (grouped as *Blocking the delivery* (4), *Needs attention* and *Passed*), **Files**, **Outstanding findings**, **Reviews** and **History**.
4. Click a gate to see what it checks, why it has its result, the files and findings affected, and the recommended action. Click a file to see its own gates on the right.

![Readiness: status (1), Reassess (2), Report (3), the gates blocking the delivery (4) and the reviewer box (5).](media/readiness-annotated.png "Readiness in the browser preview. Inside Trados, the files' current state is verified too; here it shows as Not verified.")

![Going through Readiness: a failing gate, the Files list, one file, and Reviews.](media/readiness.gif "Readiness sections: gates, files, outstanding findings and reviews.")

### Approve or reject

In the panel on the right (for the delivery, or the selected file):

1. Type your name under **Reviewer** (5). Fidelis has no user accounts: the name is recorded as you type it.
2. To approve despite a failed mandatory gate, tick it under **Approve as exceptions** and give a **Reason**. The gate still counts as failed in the report.
3. Click **Approve** or **Reject**. A rejection needs a reason.

**Approve** is not available while the status is *Not evaluated*. Nothing is ever approved automatically.

### Change the gates

Click **Configure gates** in *Quality gates*. Switch gates on or off, make them *Mandatory* or *Warning only*, and set thresholds. Then **Save for this project** or **Save as default for all projects**. Each save is a new version; earlier versions stay in *History*.

![Configure gates: each gate with Mandatory / Warning only and its threshold.](media/readiness-gates.png "Configuring the quality gates.")

### The default gates

| Gate | Checks | Default |
|---|---|---|
| QA coverage | Share of the project's files checked | Mandatory, 100% |
| Up-to-date QA results | No file changed since its latest check | Mandatory |
| No failed scans | No file that could not be read | Mandatory |
| Open errors | Error findings still open | Mandatory, 0 |
| Open warnings | Warning findings still open | Warning only, 0 |
| Findings per 1,000 segments | Open and reviewed findings per 1,000 segments | Off, 10 |
| Mandatory categories | Categories that must have no open finding | Off |
| Predicted risk | The highest [risk level](risk) allowed | Warning only, Moderate |
| TMs and termbases available | No TM or termbase missing | Mandatory |
| Nothing carried over | No finding still found by two deliveries in a row | Warning only |
| Approval | A reviewer approved it | Mandatory |

## What should I expect?

- Decisions are kept, never edited or deleted, with the evidence they were made on.
- A decision becomes **Outdated** when a file changes, a new check completes, a TM or termbase goes missing, the gates change, or the predicted risk changes. The status then returns to *Needs review* or *Blocked*.
- **Report** exports the Delivery Readiness Report as Excel, CSV, HTML or PDF: summary, gates, files and decisions.

## What should I do next?

Deliver when the status is **Ready** (or **Ready with warnings**, if your process accepts it), and attach the Delivery Readiness Report.

## Common mistakes

| Problem | Solution |
|---|---|
| *Not evaluated* | No complete check yet, or the project is not open in Trados. Run a check and open the project. |
| Your approval became *Outdated* | Something changed after you approved: a file, a check, the gates. Review again. |
| Approve is refused | The name is empty, an exception or rejection has no reason, or someone recorded a decision meanwhile. The message says which. |
