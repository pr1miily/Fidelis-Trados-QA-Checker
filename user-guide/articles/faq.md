---
title: Frequently asked questions
summary: Short answers to the questions new users ask most.
related: welcome, glossary, run-qa
keywords: FAQ, questions, answers, help
---

## Does Fidelis change my translations?

Not during a QA check: a check only reads the files. Your translation changes only when you correct a segment with **Edit translation**, use **Fix with AI**, change segment statuses, or run a Trados task from Fidelis. Suggested corrections are never applied by themselves.

## Do I have to save in Trados before a check?

Yes. Fidelis checks the saved files. Save in the Trados Editor first.

## Can I check only a few files?

Yes. **Projects → Files**, tick the files, click **Run QA on files**. See [Running a QA check](run-qa#check-only-some-files).

## Which languages does Fidelis support?

Every language Trados Studio 2024 offers. Fidelis applies language rules (number format, spacing, punctuation, script, text direction) for each target language. **QA Configuration → Project languages** shows the rules used for your project.

## Does Fidelis work with Trados Live (cloud) projects?

No. It works with projects opened in Trados Studio 2024 on your computer.

## Does Fidelis need the internet?

Not for QA checks. Only the optional AI review, and GroupShare termbases, use the network.

## Is my content sent anywhere?

Not by the QA checks. Only the optional [AI review](ai-review) sends segment text to the AI provider you choose, after you confirm it is allowed.

## What is the difference between Ignore, Reviewed and false positive?

- **Reviewed**: you checked it; it stays in the list and in reports.
- **Ignore**: not a problem in this check; hidden from *Open* and, by default, from reports.
- **Mark as false positive**: not an error; ignored again in later checks while the segment stays the same.

See [Understanding a finding](explain-findings).

## Why does the same problem come back after every check?

The file was not corrected, or the correction was not saved before the check. If it is not a real problem, use an ignore rule or **Mark as false positive**.

## Is the "Without findings" percentage a quality score?

No. It counts segments without technical or consistency findings. It does not judge meaning, style or fluency. See [Translation quality analytics](analytics).

## Does Fidelis check automatically when files change?

No. You start each check. Fidelis does notice which files changed and offers to check only those (**Recently updated**, **Re-QA**). See [Keeping an eye on quality over time](monitoring).

## Can two reviewers approve the same delivery?

Each decision is recorded with the reviewer name as entered. Fidelis has no user accounts, and decisions are kept on the computer where they were made. See [Delivery readiness](readiness).

## Where are my settings and QA history kept?

On your computer, for your Windows account. They are kept when you update Fidelis.

## Can I try Fidelis without a real project?

Yes: **Settings → Demo data → Show demo data**. Fictional projects are loaded; **Exit demo** returns to your projects.
