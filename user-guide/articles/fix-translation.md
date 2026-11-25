---
title: Correcting a translation
summary: Fix a segment directly from its finding, safely, and know what Fidelis does with your change.
related: review-findings, explain-findings, run-qa, trouble-editing
keywords: edit translation, correct, fix, save to file, save document, tags, segment status, backup, Trados editor, update TM, generate targets, corrected
---

## What is this feature?

**Edit translation** lets you correct a segment without leaving Fidelis. Fidelis checks your change, saves it, and checks the segment again at once.

> [!IMPORTANT]
> This is the one place where Fidelis changes your translation, and only when you click save. QA checks themselves never change files.

## When should I use it?

For quick corrections found during review: a wrong number, a missing space, a term. For larger rewrites, or segments with tracked changes or comments, use the Trados Editor.

## Before you begin

- Fidelis runs inside Trados Studio, on a real project (with demo data, nothing is written anywhere).
- The segment is not locked and has no tracked changes or comments.

## How to use it

1. Open the finding on the **Translation** screen (see [Reviewing QA findings](review-findings)).
2. Click **Edit translation** at the bottom of the details panel.
3. Correct the text in the edit box. Tags appear as they are, for example `<b>…</b>` or `{0}`. Change the text around them only.
4. Choose the segment status next to the save button (for example *Translated*).
5. Click **Save to file**.

![Edit translation: the edit box, the segment status, Save to file and Cancel.](media/edit-translation.png "Editing a segment in the details panel.")

> [!TIP]
> **Use in editor** in the *Suggested correction* box fills the edit box with Fidelis' suggestion, so you only have to check it and save.

## What should I expect?

It depends on whether the file is open in the Trados Editor:

| The file is… | What happens when you save |
|---|---|
| **Not open** in the Trados Editor | The change is written into the file. Fidelis checks the new file first, and keeps a backup of the previous version. |
| **Open** in the Trados Editor | The change goes into the open document. Save it with **Save document** in the details panel, or save in Trados. Undo with <kbd>Ctrl</kbd>+<kbd>Z</kbd> in the Trados Editor. |

Then:

- The segment is checked again immediately. Findings that are fixed become *Reviewed* with the note *Fixed by edit*.
- The **Corrected** tile in QA Results counts the segments you corrected.

## What should I do next?

> [!TRADOS]
> Corrections in the files do not update the translation memory by themselves. **Corrected in QA** (in QA Results) lists the files you corrected; **Update TM & generate targets** runs the Trados tasks that update the TM and create the target files. It asks for confirmation first.

Then [run QA again](run-qa) and check [QA History](qa-history) to confirm the problems are resolved.

## Common mistakes

| Message or problem | What to do |
|---|---|
| *Tag … is missing / was moved / appears more than once* | Keep every tag once, in the same order. To change tags, use the Trados Editor. |
| *Fidelis cannot edit segment N because …* (locked segment) | Edit it in the Trados Editor. |
| *This segment contains tracked changes, comments or markers* | Edit it in the Trados Editor. |
| *Segment N changed in the file after you started editing* | Someone (or Trados) changed it meanwhile. Reload the segment and edit it again. |
| The edit shows as *Unsaved* | The file is open in the Trados Editor: click **Save document**. |
