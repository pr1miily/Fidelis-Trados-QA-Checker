# Live testing in Trados (MCP)

An AI coding assistant (or a script) can drive the real Fidelis plug-in inside a running Trados Studio: open screens, run QA, read findings, change settings, take screenshots and read the diagnostic log. It connects to the plug-in's WebView2 over the Chromium DevTools protocol, wrapped in a small local MCP server.

Source: [`scripts/martell-mcp.mjs`](../../scripts/martell-mcp.mjs) (MCP server), [`scripts/trados-debug.mjs`](../../scripts/trados-debug.mjs) (starts Trados), `DevToolsPort` in [`MartellHostControl.cs`](../../plugin/Studio2024/Martell.TradosPlugin/MartellHostControl.cs), `.mcp.json` in the repository root (registration for Claude Code).

## Start a test session

1. Install the plug-in (0.19.7 or later) and close Trados Studio.
2. `npm run trados:debug` starts Trados with `MARTELL_DEVTOOLS_PORT=9333` (another port: `npm run trados:debug -- 9444`). The script refuses while Trados is already running, because the variable only reaches a new process.
3. Open the Fidelis view in Trados. The plug-in logs a warning *DevTools protocol open on 127.0.0.1:9333 for testing*.
4. In Claude Code (this repository), approve the `martell-trados` server the first time it is offered. `martell_status` shows whether the view is reachable.

Closing Trados ends the session. A Trados started the normal way opens no port.

## Tools

| Tool | What it does |
|---|---|
| `martell_status` | The Fidelis pages (view, sidebar), plug-in and Trados versions, screen, project, theme |
| `martell_open_screen` | Opens a screen with its shortcut (`Ctrl+1` … `Ctrl+9`); inside Trados the sidebar is a separate pane, not part of the view |
| `martell_screenshot` | PNG of the view or of one element (CSS selector) |
| `martell_text` | Visible text of the view or of a selector |
| `martell_click` | Real mouse click on an element found by visible text and/or selector |
| `martell_type` | Types into the focused field or a selector, optionally followed by a key |
| `martell_key` | A key with modifiers (`F5` runs QA, `k` + `ctrl` opens the command palette) |
| `martell_wait` | Waits for text or a selector |
| `martell_eval` | JavaScript in the page, for reading state |
| `martell_bridge` | Read-only plug-in methods (`getHostInfo`, `listProjects`, `getProject`, `getDocumentSegments`, `searchTerms`, `searchTm`, `logRead`, …) |
| `martell_logs` | Newest diagnostic log entries, optionally errors and warnings only |
| `martell_console` | Console messages and uncaught exceptions of the page |
| `martell_reload` | Reloads the view |

## Safety

- The port listens on `127.0.0.1` only, and only in a Trados started with `npm run trados:debug`. While it is open, any program of the same Windows user on this computer could control the Fidelis view: use it for test sessions, then close Trados.
- `martell_bridge` refuses every method that writes (edits, status changes, batch tasks, saving). Changes go through the interface, exactly as a user makes them, with Fidelis's own checks and backups.
- Clicks and `martell_eval` act with the user's rights in Fidelis: test on **copies** of projects, never on client deliveries in progress.
- Trados' own windows (ribbon, Editor, dialogs) are not part of the view and cannot be driven this way.

## Verified

0.19.7 on Trados Studio 18.1.4.6694 (2026-10-21): the port opened about two minutes after start with both Fidelis pages (view and sidebar); status, the read-only bridge (`listProjects`, `getHostInfo`, `logRead`), the refusal of `editFile`, all eight screens, a QA run started with `F5` (34 files, 93 findings, 2 min 46 s) and screenshots worked; the page console stayed empty.

## Testing the server

`tests/martellMcp.test.ts` checks the MCP handshake, the tool list, the message when Trados is not reachable and the refusal of write methods. `MARTELL_MCP_ORIGIN` points the server at another page (for example the browser preview in a Chromium started with `--remote-debugging-port`), so the tools can be tried without Trados.
