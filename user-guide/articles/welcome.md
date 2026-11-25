---
title: Welcome to Fidelis
summary: Fidelis checks the translations of a Trados Studio project for errors and helps you understand and fix what it finds.
related: install-and-open, first-walkthrough, main-interface
keywords: introduction, overview, about, what is, plug-in, plugin, Trados, QA
---

## What is Fidelis?

Fidelis is a **quality assurance (QA) tool for Trados Studio 2024**. It works inside Trados as a plug-in: a small add-on you open from the Trados window, like the Projects or Editor views.

You choose a Trados project, click **Run QA Check**, and Fidelis reads every translated file of the project. It looks for problems that are easy to miss when you translate or review segment by segment, for example:

- a number that is different in the translation ("20%" became "30%"),
- a missing tag or placeholder, such as `{0}`,
- double spaces or wrong punctuation for the target language,
- a term that does not match the approved term in your termbase,
- the same sentence translated in two different ways.

Each problem Fidelis finds is called a **finding** (you may also see the word *issue*). Fidelis lists the findings, shows you where they are and explains why each one was flagged. You decide what to do with them.

![The Fidelis Dashboard, with the sidebar (1), the project selector (2), search (3), the Run QA Check button (4), the latest results (5) and the status bar (6).](media/dashboard-annotated.png "The Dashboard: the first screen you see when you open Fidelis. The numbered areas are explained in Understanding the main interface.")

> [!IMPORTANT]
> **Checking never changes your files.** Fidelis only reads the project's files during a QA check. A translation changes only when *you* correct it in Fidelis or in Trados.

## What can I do with it?

| Task | Where in Fidelis | Learn more |
|---|---|---|
| Check a whole project, or only some files | QA Run | [Running a QA check](run-qa) |
| Decide which checks run and how strict they are | QA Configuration | [Choosing what to check](choose-checks) |
| Review the findings, mark them reviewed or ignore them | QA Results, Translation | [Reviewing QA findings](review-findings) |
| Understand why something was flagged | Translation (details panel) | [Understanding a finding](explain-findings) |
| Correct a translation | Translation | [Correcting a translation](fix-translation) |
| Check approved terms and consistent translations | QA Configuration, Translation | [Checking terminology](terminology), [Finding inconsistent translations](consistency) |
| Compare this check with the previous one | QA History | [QA History](qa-history) |
| See how quality develops over time | Analytics | [Translation quality analytics](analytics) |
| Spot files likely to cause problems | Analytics → Risk | [Predicting risks](risk) |
| Decide whether a delivery can go | Analytics → Readiness | [Delivery readiness](readiness) |
| Share the results | Reports | [Reports and export](reports) |

## Who should use it?

- **Translators** who want to catch technical mistakes before they deliver.
- **Reviewers and proofreaders** who check other people's translations and want a list of likely problems to start from.
- **Project managers** who need to know whether a project is ready, which files need attention, and want a report for the client or the team.

You do not need any technical knowledge. If you can open a project in Trados Studio, you can use Fidelis.

## What Fidelis does not do

- It does not judge style, tone or meaning on its own. Its checks find technical and consistency problems. An optional [AI review](ai-review) can look at meaning, if your organization allows it.
- It never applies a correction by itself. Suggested corrections are only suggestions.
- It works with projects you open in **Trados Studio 2024** on your computer. Trados Live (cloud) projects are not supported.

## Where to go next

New to Fidelis? Follow these three short articles in order:

1. [How to install and open Fidelis](install-and-open)
2. [Your first QA check: a walkthrough](first-walkthrough)
3. [Understanding the main interface](main-interface)
