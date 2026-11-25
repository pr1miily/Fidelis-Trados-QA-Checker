---
title: Problems during a QA check
summary: What to do when a step is skipped, a check is slow, or a finding looks wrong.
related: run-qa, explain-findings, terminology, consistency
keywords: skipped, step skipped, slow, termbase not searched, files changed during run, wrong finding, false positive, TM target inconsistency, not found, QA check problem
---

## A step is Skipped

Each skipped step shows its reason. Skipped checks are never counted as passed.

| Reason shown | What it means | What to do |
|---|---|---|
| *The project has no termbase* | No termbase is set up in the project. | Add it in Trados, then **Reload from Trados**. |
| *Termbase lookups need the Fidelis plug-in in Trados Studio* | You are in the browser preview. | Use Fidelis inside Trados. |
| *Termbase not searched: …* | Trados could not open or search the termbase. | See [Termbase not searched](#termbase-not-searched). |
| *AI assistance is disabled or not connected* | The AI review is off. | Only if you want it: see [Optional AI review](ai-review). |
| *No AI check is enabled in the QA profile* | AI is on, but no AI check is chosen. | Choose AI checks in QA Configuration. |
| *AI review failed: …* | The AI provider answered with an error. | Read the error; see [Optional AI review](ai-review#common-mistakes). |

## Termbase not searched

- **GroupShare termbase**: sign in to the server in Trados (open the termbase in Trados once).
- **Local termbase**: check that the `.sdltb` file still exists where the project expects it.

## The check is slow

- A remote (GroupShare) termbase is the most common cause: each different source text is one search on the server.
- *Translation memory consistency* searches every segment in every TM. Switch it off when you do not need it.
- The AI step depends on the provider: choose *Only segments flagged by rules* in AI Settings.
- The other checks are fast: several thousand segments per second.

## "Files changed on disk during the run"

Trados (or another program) saved a file while Fidelis was reading it. Fidelis did not write it. Run the check again to check the saved version.

## A correction is still reported

The file was not saved when the check ran. Save in the Trados Editor and check again.

## A finding is not actually an error

1. Open its details and read **Expected behavior** and **Why it was flagged**.
2. A one-off: click **Ignore**.
3. It will come back: use **Mark as false positive**, or **Ignore Rules → Add to Ignore Rules…**. See [Understanding a finding](explain-findings#stop-a-finding-from-coming-back).
4. The rule seems wrong for a language: tell support, with the language, the source and the translation (use a made-up example if the content is confidential).

## TM target inconsistency, but the TM panel shows no match

The TM may have changed since the check. Click **Refresh** in the Translation memory panel, and check that the TM is not hidden. If the finding comes from an older version of Fidelis, run the check again.
