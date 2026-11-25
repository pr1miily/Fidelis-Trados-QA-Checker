# MCP (Model Context Protocol)

**Status: no MCP for users.** The plug-in contains no MCP server and no MCP client. For development only, `scripts/martell-mcp.mjs` is an MCP server that drives the Fidelis view in a Trados started with `npm run trados:debug` (read-only bridge methods, interface clicks): see [Live testing](../development/live-testing.md). It is not part of the `.sdlplugin` and does nothing in a normally started Trados. This page records the evaluation of MCP for users so that a future decision starts from the facts.

## What MCP would and would not do

- MCP lets an AI client (for example a desktop chat or coding assistant) call tools that an application exposes, or lets an application call tools of other servers.
- It is **not** a way to authenticate to a model provider or to pay for model usage. The AI review and Fix with AI call the providers' own APIs and do not need MCP.

## Possible uses evaluated

| Idea | Value | Risk | Decision |
|---|---|---|---|
| Fidelis as an MCP server: `list_projects`, `run_qa`, `get_findings`, `export_report` | An assistant could run QA and summarise findings | Exposes client content to whatever AI client connects; needs authentication and an allow-list; the plug-in runs inside Trados' process | Not built |
| Fidelis as an MCP client calling a terminology or style-guide server | Richer AI review context | Sends segment text to more parties; overlaps with the termbase check | Not built |
| Read-only MCP server limited to run summaries (no text) | Low-risk reporting | Little benefit over the existing reports | Not built |

## If it is built later

Minimum conditions: off by default; local transport only (stdio or loopback); explicit per-client approval like the AI content approval; tools that return counts and ids by default and text only with consent; every call logged with the same redaction rules; no write tools (edits and batch tasks stay in the UI with confirmation).
