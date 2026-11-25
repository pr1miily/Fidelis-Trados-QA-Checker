---
title: Checking terminology (termbase)
summary: Make sure translations use the approved terms of your termbase and avoid forbidden ones.
related: translation-resources, consistency, choose-checks, explain-findings
keywords: terminology, termbase, TB, terms, approved term, forbidden term, glossary, MultiTerm, GroupShare, term not used, termbase terms, add entry, import, export, synchronize
---

## What is this feature?

The **terminology check** compares each segment with the project's **termbase** (TB): the dictionary of approved terms for a client or subject. It reports two kinds of findings:

- **Termbase term not used**: the source contains a term from the termbase, but the translation does not use its approved translation.
- **Forbidden term used**: the translation uses a term the termbase marks as forbidden.

## When should I use it?

On every project that has a termbase, and especially for clients with strict terminology, such as product names, legal terms or UI labels.

> [!EXAMPLE]
> The termbase says *checkout* → *paiement* (approved) and *caisse* (forbidden). The translation "Passer au **caisse**" is reported as *Termbase term not used ("checkout")*, with *paiement* as the expected term.

## Before you begin

- The project has a termbase in Trados (see [Translation memories and termbases](translation-resources)).
- For a GroupShare termbase, you are signed in to the GroupShare server in Trados.
- The terminology check is on in your profile (category **Terminology** in QA Configuration). It is on by default.

![The Terminology and Consistency categories in QA Configuration.](media/qa-config-terms.png "QA Configuration: the checks of each category, with their severity.")

## How to use it

1. [Run a QA check](run-qa). The step *Checking terminology (termbase)* searches every source text in the project's termbases.
2. Open **QA Results** and choose **Category → Terminology** to see only terminology findings.

![QA Results filtered on the Terminology category.](media/terminology-findings.png "Terminology findings: the source term is underlined; the issue names the term.")

3. Open a finding (<kbd>Enter</kbd>). The details show the termbase entry: the approved term, any forbidden terms and the termbase's name.
4. Correct the translation (see [Correcting a translation](fix-translation)), or mark the finding as reviewed if the context justifies another term.

> [!TIP]
> Switch on **Settings → Results & review → Termbase lookup** to see the terms of every selected segment in a **Termbase** panel on the Translation screen, with **Copy** and **Insert** buttons.

![The Termbase panel next to the Translation memory panel.](media/resource-panels.png "The Termbase panel (right) shows the approved term and the forbidden one for the selected segment.")

## What should I expect?

- Each terminology finding names the term and the expected translation.
- If the termbase cannot be searched, the step is **Skipped** with the reason, and no terminology finding is reported. Skipped is never counted as passed.

## Maintaining the termbase

The **Termbases** screen (<kbd>Ctrl</kbd>+<kbd>4</kbd>) lets you look after the project's termbases without leaving Fidelis. It works **inside Trados Studio only**.

- **Search**: choose the termbase and language, type a term and press **Search**. An empty search lists the entries.
- **View** an entry in full: its fields, its terms in each language, who created and changed it.
- **Add entry**: type the term and click **Check for duplicates** first. Fidelis shows the entry only once it is really saved in the termbase.
- **Edit** and **Delete entry**: in a local termbase with Fidelis' own editor; in a GroupShare termbase through Trados' termbase editor and your rights on the server. Fidelis backs up a local termbase before its first change in a Trados session.
- **Import & synchronize**: bring in terminology from Excel, CSV, TBX, MultiTerm XML or another termbase. Compare first (**Compare (dry run)**), review every change, then **Apply**.
- **Download / export**: a copy of the termbase, or its terms as MultiTerm XML, TBX, Excel or CSV.

![Pending: the Termbases screen.](pending "The Termbases screen needs a real Trados project, so it cannot be shown with the fictional demo data used for this guide's screenshots.")

A change to the termbase is used immediately by the Termbase panel and by the next check. Translations are never changed by it.

## What should I do next?

- Look for translations that differ from each other: [Finding inconsistent translations](consistency).
- Check again after corrections and compare in [QA History](qa-history).

## Common mistakes

| Problem | Solution |
|---|---|
| *Skipped: the project has no termbase* | Add the termbase to the project in Trados, then **Reload from Trados**. |
| *Termbase not searched* | GroupShare: sign in to the server in Trados. Local termbase: check that the `.sdltb` file still exists. |
| Many findings for a term that is correct in context | Mark them as reviewed, or add an [ignore rule](explain-findings#stop-a-finding-from-coming-back). If the termbase is wrong, correct the entry. |
| The check is slow | Each different source text is one termbase search; a remote GroupShare termbase makes this slower. |
