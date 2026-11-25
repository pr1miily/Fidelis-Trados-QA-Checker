---
title: Opening a Trados project
summary: Choose which Trados Studio project Fidelis checks, and see what it knows about the project.
related: translation-resources, run-qa, main-interface
keywords: project, select project, choose project, sdlproj, switch project, reload, Ctrl+O, projects screen
---

## What is this?

Fidelis always works on **one Trados project at a time**: the *current project*. Everything you see (files, findings, history, reports) belongs to that project. Fidelis checks all target languages of the project together.

## When should I use it?

- When you start Fidelis and want to check a project other than the one selected in Trados.
- When you move from one job to the next.

## Before you begin

The project must exist in Trados Studio 2024 on your computer. Trados Live (cloud) projects are not supported.

## How to choose a project

**Option A: in Trados.** Select the project in the Trados *Projects* view. Fidelis follows automatically.

**Option B: in Fidelis.**

1. Click the project name at the top left, or press <kbd>Ctrl</kbd>+<kbd>O</kbd>.
2. In **Select Trados project**, find the project. Type part of its name, path, language or customer in the search box to narrow the list. *Selected in Trados* marks the project selected in Trados.
3. Click the project, then **Open project**.

![The Select Trados project dialog with a list of projects, their languages, files, words and errors.](media/select-project.png "Select Trados project: each project shows its languages, size and the errors of its latest check.")

## What should I expect?

The project's name and languages appear in the top bar, and every screen now shows this project. The **Projects** screen shows its details:

![The Projects screen: the list of projects (1), the project's translation memory (2) and termbase (3), and Run QA Check (4).](media/projects-annotated.png "Projects: the project list on the left, the selected project's details on the right.")

1. **The project list**: recently checked projects, with their number of errors and their latest QA run.
2. **Translation memory**: the TMs the project uses.
3. **Termbase**: the termbases the project uses.
4. **Run QA Check**: checks this project.

Further down, **Files** lists every translated file with its *QA status* (for example *Passed* or *Findings detected*). See [Running a QA check](run-qa#check-only-some-files).

## What should I do next?

- Check the project's [translation resources](translation-resources).
- [Run a QA check](run-qa).

## Common mistakes

| Problem | Solution |
|---|---|
| A project is missing from the list | Fidelis lists the projects Trados knows. Click **Reload from Trados**. Cloud projects are not supported. |
| You changed something in Trados (a file, a resource) and Fidelis does not show it | Click **Reload from Trados** on the Dashboard or the Projects screen. |
| The word count differs from Trados | Fidelis uses Trados' analysis when it is complete; otherwise it counts words itself. Run *Analyze Files* in Trados for identical numbers. |
