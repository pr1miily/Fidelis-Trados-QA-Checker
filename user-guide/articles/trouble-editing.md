---
title: Problems with corrections, reports and AI
summary: Messages you may see when you correct a segment, create a report or use the AI review, and what to do.
related: fix-translation, reports, ai-review, getting-help
keywords: edit refused, tag missing, locked segment, tracked changes, unsaved, backup, restore, report error, folder, AI error, key rejected, quota, rate limit, ChatGPT sign-in
---

## Correcting a segment

| Message | What to do |
|---|---|
| *Tag … is missing / was moved / appears more than once* | Keep every tag once, in the same order. To change tags, use the Trados Editor. |
| *Fidelis cannot edit segment N because …* | The segment is locked. Edit it in the Trados Editor. |
| *This segment contains tracked changes, comments or markers* | Edit it in the Trados Editor. |
| *Segment N changed in the file after you started editing* | Reload the segment and edit it again. |
| *Check failed: … The file was not changed* | Fidelis' safety check refused the new file. Your file is untouched. Send the reference to support. |
| The edit shows as *Unsaved* | The file is open in the Trados Editor: click **Save document** (or save in Trados). |

### Getting a previous version back

Before writing a correction into a closed file, Fidelis keeps a backup of the file (the newest 20 per file). Ask your IT team or support to restore one if needed; the file must be closed in Trados first.

## Reports

| Message | What to do |
|---|---|
| *Choose a full folder path* | Type a full path such as `C:\QA Reports`, or use the folder button. |
| *Drive X: does not exist* | Choose a folder on a drive that exists. |
| The report is named `… (2).xlsx` | A report with that name already existed; Fidelis never overwrites. |

## Trados batch tasks

| Message | What to do |
|---|---|
| *A file of this project has unsaved changes in the Trados Editor* | Save the file in Trados, then start the task again. |
| *Finished with missing targets* | Trados did not write some target files. Open the task report from the task card to see Trados' messages. |

## AI review

| Message | What to do |
|---|---|
| *Key rejected* | Wrong key, or a key for another region. Paste the key again. |
| *No credit or quota left* | Add credit in the provider's billing settings. |
| *Rate limited* | Lower *Max requests per minute* or *Segments per request*. |
| *No longer offered* | The provider retired the model: choose another in AI Settings. |
| *The AI provider did not answer within N s* | Raise *Time limit per request*, or lower *Segments per request*. |
| *Fix with AI: the AI correction changed the tags … Not applied* | Nothing was written. Correct it yourself, or try again. |

### ChatGPT sign-in does not finish

1. Click **Cancel** in Fidelis, then **Continue with ChatGPT** again.
2. After signing in, the browser should say that Fidelis received the sign-in.
3. If the browser cannot connect, check that it can open local addresses (`127.0.0.1`) without a proxy, or ask IT.
