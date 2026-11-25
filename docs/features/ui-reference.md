# UI reference

Every screen, the application shell and the design system. Screenshots were taken from the real application in **demo mode** (fictional data); they do not show client content.

Source: [`src/layout/`](../../src/layout), [`src/screens/`](../../src/screens), [`src/components/`](../../src/components), [`src/styles/`](../../src/styles), [`src/ui/`](../../src/ui).

## Application shell

| Element | Content | Source |
|---|---|---|
| Sidebar | Nine screens in order (`Ctrl+1` … `Ctrl+9`) *QA Run* (no shortcut: project runs and External files) and *QA History* (no shortcut), open-issue count on *QA Results*, QA run progress, unsaved profile marker. Inside Trados the sidebar is a separate copy in the Trados navigation pane (`index.html?pane=sidebar`) that mirrors the view's state over a `BroadcastChannel` and forwards clicks. In the browser preview it can be collapsed (`Ctrl+B`, *Settings → Appearance*). | `Sidebar.tsx`, `SidebarPane.tsx` |
| Top bar | Project and language pair (opens *Select project*, `Ctrl+O`), search (`Ctrl+K`), active QA profile; while a QA run is in progress, its progress (opens *QA Run*). Runs start with `F5`, *Run QA Check* on the *QA Run* screen, or the command palette. | `TopBar.tsx` |
| Status bar | Host (*Running inside Trados Studio 2024*, desktop, browser), *QA read-only* indicator, project state. | `StatusBar.tsx` |
| Banners | *Trados Studio is not answering* (red, with the time of the last loaded state; retries every 10 s); *Demo data (fictional)* with *Exit demo*. | `HostBanner.tsx` |
| Command palette | `Ctrl+K`: screens, files, actions, themes. | `CommandPalette.tsx` |
| Keyboard shortcuts | `?` | `ShortcutsDialog.tsx` |
| Select project dialog | Search, recent projects, *Selected in Trados*, *Browse for .sdlproj…* (desktop). | `SelectProjectDialog.tsx` |

## Screens

| # | Screen | Shortcut | Purpose | Documentation | Screenshot |
|---|---|---|---|---|---|
| 1 | Dashboard | `Ctrl+1` | Current project, latest run, issues by category, files needing attention, history, recent projects | [Projects](projects.md#dashboard) | ![Dashboard](../images/dashboard.png) |
| 2 | Projects | `Ctrl+2` | Project list, files, resources, batch tasks, reports and packages, QA history | [Projects](projects.md) | ![Projects](../images/projects.png) |
| 3 | Translation | `Ctrl+3` | Findings table with row selection and bulk actions, details and fixing in a resizable side panel, editing with tags locked | [Translation editor](translation-editor.md) | ![Translation](../images/translation.png) |
| 4 | Termbases | `Ctrl+4` | The project's termbases (local and GroupShare) searched and read in full; entries added, edited and deleted (GroupShare through Trados' editor and provider); import, synchronization, download and saved profiles; kept while other screens show | [Termbase management](termbases.md) | — |
| 5 | QA Configuration | `Ctrl+5` | Profiles, checks, custom rules, scope, ignore rules, target markets | [QA configuration](qa-configuration.md) | ![QA Configuration](../images/qa-configuration.png) |
| — | QA Run | (during a run) | Steps, progress, activity log, live findings | [QA run](qa-results.md#qa-run-screen) | ![QA Run](../images/qa-run.png) |
| 6 | QA Results | `Ctrl+6` | Findings, filters, checks summary, corrections | [QA results](qa-results.md) | ![QA Results](../images/qa-results.png) |
| 7 | Reports | `Ctrl+7` | Excel, CSV, HTML, PDF reports | [Reports](reports.md) | ![Reports](../images/reports.png) |
| 8 | AI Settings | `Ctrl+8` | AI assistance, providers, sign-in, data sent, limits, usage | [AI integration](ai-integration.md) | ![AI Settings](../images/ai-settings.png) |
| 9 | Settings | `Ctrl+9` | Preferences, appearance, diagnostics, data | below | ![Settings](../images/settings.png) |

The Translation screenshot shows demo data, with one finding open in the side panel.

## Settings sections

| Section | Settings |
|---|---|
| General | *Open the last project on startup* (on), *Default QA profile* (Project QA settings), *Language display* (code / name) |
| Appearance | *Theme* (18 themes), *Table density* (comfortable / compact), *Collapse the sidebar* (desktop and browser only) |
| Results & review | *Move to the next issue after review* (on), *Confirm before ignoring issues* (off), *Always show whitespace* (off; `·` space, `°` no-break space) |
| Reports | *Default report format* (Excel), *Default output folder* |
| Keyboard shortcuts | The shortcut list |
| Demo data | *Simulated QA run speed* (fast / realistic / slow), *Reset demo data* |
| Diagnostics & Logs | See [Diagnostics](diagnostics.md) |
| Local data (browser preview) / Data source (Trados) | Folder paths and what was found, *Rescan folders*, Trados templates, file type settings, *Show demo data*, *Reset app data* |
| About | Product name, version (the host's version inside Trados), developer |

Changes are saved automatically. Keys and defaults: [Configuration reference](../development/configuration.md).

## Keyboard shortcuts

| Scope | Keys |
|---|---|
| Global | `Ctrl+K` command palette · `Ctrl+O` select project · `F5` or `Ctrl+Enter` run QA · `Ctrl+1`–`9` screens · `Ctrl+B` sidebar (not inside Trados) · `?` shortcuts |
| QA Results | `Ctrl+F` search · `↑`/`↓` · `PgUp`/`PgDn`/`Home`/`End` · `Enter` open in Translation · `C`/`Shift+C` copy source/translation |
| Translation | The same, and `Enter` details · `R` reviewed · `I` ignore · `U` reopen · `Space` select · `Esc` close |
| QA Configuration | `/` search checks · `Ctrl+S` save profile |

## Design system

**Tokens** ([`src/styles/tokens.css`](../../src/styles/tokens.css)): every color is a CSS custom property; themes ([`themes.css`](../../src/styles/themes.css)) redefine them.

| Group | Tokens |
|---|---|
| Surfaces | `--bg-app`, `--bg-sidebar`, `--surface-*`, `--overlay`, `--hover` |
| Lines | `--border-subtle`, `--border`, `--border-strong` |
| Text | `--text-1`, `--text-2`, `--text-3` |
| Accent | `--accent`, `--accent-strong`, `--accent-text`, `--accent-soft`, `--on-accent` |
| Status | `--error`, `--warning`, `--info`, `--success`, each with `-text` and `-soft` |
| Highlights | `--hl-issue-bg/line` (problem in a segment), `--hl-suggestion-bg/line` (change in a suggestion), `--tag-text` (tags), `--ph-text` (placeholders) |
| Shape | `--radius-sm` 4 px, `--radius` 6 px, `--radius-lg` 8 px, `--shadow-pop` |
| Type | `--font-ui` (Segoe UI Variable Text, Segoe UI, system-ui), `--font-mono` (Cascadia Mono, Consolas) |
| Layout | `--sidebar-w` 236 px (collapsed 60 px), `--topbar-h` 52 px, `--statusbar-h` 26 px, `--control-h` 32 px (small 28 px) |

**Themes** (18): Fidelis Dark (default), Fidelis Light, Midnight, Graphite, Nord, Dracula, One Dark, Tokyo Night, Catppuccin Mocha, Catppuccin Latte, GitHub Dark, GitHub Light, Solarized Dark, Solarized Light, Gruvbox Dark, Gruvbox Light, Sepia, High Contrast.

**Components** ([`src/components/`](../../src/components)):

| Component | Use |
|---|---|
| `Button`, `Kbd` | Buttons with icon, loading state, variants; keyboard key labels |
| `Badges` | Severity, status, origin, category badges |
| `DataTable` | Virtualized table (`@tanstack/react-virtual`): sorting, selection, keyboard navigation |
| `DataViz` | KPI tiles, bars, small charts |
| `FormControls` | Toggle, Checkbox, Select, SegmentedControl, TextInput, Field |
| `FilterDropdown` | Multi-select filters with counts |
| `Modal`, `Popover`, `Feedback` | Dialogs, menus, toasts, empty and loading states |
| `SegmentText` | Segment text with tag and placeholder styling, highlights, whitespace markers |
| `SegmentEditor` | Editing with protected tags (shown as themselves, or as numbered markers where ambiguous) |
| `FileName` | Long file names with break opportunities at `. _ # -` |
| `SplitHandle` | Drag handle of the resizable details panel (Translation screen) |
| `ErrorBoundary` | Catches a screen's rendering error, logs it with a reference and shows it |
| `Layout`, `NoProjectState` | Page header, cards, the *no project selected* state |

**Icons:** lucide-react. **Accessibility:** controls have labels (`aria-label` where there is no visible text), keyboard operation for every list and dialog, focus kept in dialogs, *High Contrast* theme, highlights use both color and underline. **Contrast:** every theme meets WCAG AA (4.5:1 for text, 3:1 for status marks) where its colors are used: text on every surface, status and tag colors on their tints, text on primary buttons and highlights, muted text in selected rows (mapped to `--text-2` there). `tests/themes.test.ts` checks it; component styles use only the tokens, and states such as ignored rows use the muted color instead of opacity.

## UI/UX findings of the 0.18 audit

Fixed: long file names overflowing table cells (break opportunities added); the *About* section showing the UI build version instead of the installed plug-in version; two redundant warnings (*N file changed in Trados after run #N* on QA Results and *the target file may be out of date* on Projects) removed at the user's request. Open findings are in the [product audit](../audit/product-audit.md#uiux-findings).
