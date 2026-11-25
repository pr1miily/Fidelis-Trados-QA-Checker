---
title: Choosing what to check
summary: Pick a QA profile, switch checks on or off, set how serious each one is, and decide which segments are checked.
related: run-qa, explain-findings, terminology, consistency
keywords: QA configuration, profile, checks, rules, severity, scope, custom checks, custom rules, forbidden word, load profile, save profile, built-in, Trados QA settings, segment status, locked
---

## What is this feature?

**QA Configuration** decides what a check looks for. The checks are grouped in categories (Spacing, Numbers, Punctuation, Tags, Terminology, Consistency…). A saved set of checks and their settings is a **QA profile**.

Each check has a **severity**:

| Severity | Meaning |
|---|---|
| **Error** | Almost certainly wrong, for example a changed number. |
| **Warning** | Probably wrong; worth a look. |
| **Info** | Worth knowing; often fine. |

## When should I use it?

- A client has special requirements, for example a brand name that must stay in English.
- A check reports things that are correct in this kind of project, for example length differences in legal texts.
- You want a quicker check (tags, numbers and placeholders only) or a stricter one.

## Before you begin

By default every project uses **its own Trados QA settings**: the QA Checker settings saved in the Trados project. That profile is read-only, so to change it you first save a copy.

## How to use it

![QA Configuration with Load Profile (1), Save Profile (2), a category of checks (3) and the Scope panel (4).](media/qa-config-annotated.png "QA Configuration: the profile at the top, the checks in the middle, the scope on the right.")

### Use another profile

1. Open **QA Configuration** (<kbd>Ctrl</kbd>+<kbd>5</kbd>).
2. Click **Load Profile** (1) and choose one. Built-in profiles include *Default*, *Full QA (strict)*, *Quick check: tags, numbers & placeholders* and *Software / UI strings*.

### Change checks

1. In each category (3), switch checks on or off, and choose **Error**, **Warning** or **Info** next to each check. Some checks have options under them (for example the French no-break space before `: ; ! ?`). Press <kbd>/</kbd> to search the checks by name.
2. The profile bar shows **Unsaved changes**. To keep them:
   - in your own profile: click **Save Profile** (2) or press <kbd>Ctrl</kbd>+<kbd>S</kbd>;
   - in a read-only profile (built-in, or the project's Trados QA settings): click **⋯** next to **Save Profile**, choose **Save as new profile…** and give it a name.
3. Changed your mind? **⋯ → Revert unsaved changes**. **Reset to Default** returns every check to the factory defaults.

### Choose which segments are checked (Scope)

In **Scope** (4):

- **Segment status**: for example, check only *Translated* and *Translation approved* segments.
- **Include locked segments**, **Check repetitions only once**, **Skip 100% and context matches**.

### Add your own checks

Under **Custom checks**, add a rule such as a forbidden word, or a brand name that must stay as it is. A rule says:

- **When the source contains** (optional): for example `Northwind`. Leave it empty to check every segment.
- **Flag the segment when the translation** *contains* or *does not contain*: for example *does not contain* `Northwind`.
- **Match mode**: *Contains text*, *Whole word* or *Regular expression* (a search pattern, for advanced users).

> [!EXAMPLE]
> To catch the French phrase "cliquez ici" (a style your client forbids): leave the source empty, choose *contains*, type `cliquez ici`, severity **Warning**.

> [!TIP]
> **Project languages** (on the right) shows the language rules Fidelis applies to your target languages: number format (*1 234,56* in French), script, text direction, French spacing, Spanish ¿ ¡… You do not set these yourself.

## What should I expect?

The header shows how many checks are enabled and how many will run (for example *37 of 41 checks enabled · 33 will run*). The next check uses the profile shown in the top bar under **Profile**.

## What should I do next?

[Run a QA check](run-qa) with the new profile and compare it with the previous check in [QA History](qa-history). Note that a check switched off in one run and on in the next is *not compared* there.

## Common mistakes

| Problem | Solution |
|---|---|
| **Save Profile** says built-in profiles are read-only | Use **⋯ → Save as new profile…** to keep your changes as your own profile. |
| AI-assisted checks are greyed out | AI is off. See [Optional AI review](ai-review). |
| A check reports something that is correct for one segment only | Do not switch the check off: ignore that finding, or add an [ignore rule](explain-findings#stop-a-finding-from-coming-back). |
| To make the profile the default for every project | **Settings → General → Default QA profile**. |
