---
title: Understanding the main interface
summary: The parts of the Fidelis window and what each one is for.
related: main-sections, navigation, open-a-project
keywords: layout, window, screen, sidebar, top bar, status bar, banner, dashboard, interface
---

Every Fidelis screen has the same frame around it. Once you know these parts, every screen feels familiar.

![The Fidelis window with six numbered areas.](media/dashboard-annotated.png "The parts of the Fidelis window, shown on the Dashboard.")

## 1. The sidebar

The list of screens, in three groups:

- **Workspace**: Dashboard, Projects, Translation, Termbases, Translation Memories.
- **Quality assurance**: QA Configuration, QA Run, QA Results, QA History, Analytics, Reports.
- **Setup**: AI Settings, Settings.

The number next to **QA Results** is the count of findings still open in the latest check.

> [!TRADOS]
> Inside Trados Studio, this menu sits in the Trados navigation pane, above the list of Trados views. When the pane is collapsed, use <kbd>Ctrl</kbd>+<kbd>K</kbd> or the keyboard shortcuts in [Basic navigation](navigation).

## 2. The project selector

Shows the project Fidelis is working on, with its source and target languages (for example *en-US → fr-FR*). Click it, or press <kbd>Ctrl</kbd>+<kbd>O</kbd>, to choose another project. See [Opening a Trados project](open-a-project).

## 3. Search screens, files and actions

Type what you are looking for, such as *history*, a file name or *run*, and press <kbd>Enter</kbd>. Open it from anywhere with <kbd>Ctrl</kbd>+<kbd>K</kbd>.

To the right of it, **Profile** shows which set of checks (the QA profile) is in use. See [Choosing what to check](choose-checks).

## 4. The main action

On the Dashboard, **Run QA Check** starts a check of the whole project. You can start a check from any screen with <kbd>F5</kbd>.

## 5. The content of the screen

Here, the Dashboard: the current project with its files, words and segments, the results of the latest check, the issues by category and the files that need the most attention. Click a category or a file to see its findings.

## 6. The status bar

The thin bar at the bottom shows where Fidelis reads its data from, a reminder that QA only reads files (*QA read-only*), the project file, and the latest QA run. **Shortcuts** (or <kbd>?</kbd>) lists every keyboard shortcut.

## Banners you may see

| Banner | Meaning |
|---|---|
| Yellow **Demo data** | Fidelis shows fictional projects for practice. Click **Exit demo** to see your real projects. |
| Red **Trados Studio is not answering** | Trados is busy, for example with a dialog or a long batch task. Fidelis tries again every 10 seconds. See [Troubleshooting](trouble-start#trados-studio-is-not-answering). |
