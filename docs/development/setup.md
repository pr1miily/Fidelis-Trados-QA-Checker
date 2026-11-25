# Development setup

## Requirements

| Tool | Version | Needed for |
|---|---|---|
| Windows | 10 or 11 | everything (DPAPI, WebView2, Trados) |
| Node.js | 22 or later (developed on 24.15) | UI build, tests, documentation PDFs |
| npm | 10 or later (developed on 11.12) | dependencies |
| Trados Studio 2024 | 18.x (developed against 18.1.4.6694), installed in `C:\Program Files (x86)\Trados\Trados Studio\Studio18` | building and testing the plug-in (its assemblies are referenced from the installation) |
| Visual Studio 2022 or later, or the Build Tools | with MSBuild; the .NET SDK (8 or later) when the *.NET desktop development* workload is missing | building the plug-in |

No other global tools. Every npm package is a dev dependency compiled into the UI bundle.

## First run

```powershell
git clone <repository> martell
cd martell
npm install
npm test              # 15 test files, 132 tests (about 5 s)
npm run dev           # browser preview at http://127.0.0.1:5173
```

The browser preview reads two local folders next to `package.json`, which are **not** in git because they hold client projects:

- `Reference Files\`: Trados projects (`.sdlproj` with their language folders), workbooks.
- `Settings & Templates\`: project templates (`.sdltpl`), file type settings (`.sdlftsettings`).

Without them, switch on demo data (*Settings → Local data → Show demo data*; inside Trados the section is called *Data source*). Use only synthetic or approved test projects in these folders. The folders can be moved with `MARTELL_REFERENCE_DIR` and `MARTELL_SETTINGS_DIR`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with the local-data middleware (`scripts/localData.cjs`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | typecheck + production UI build into `dist/` |
| `npm test` | Unit and integration tests (`scripts/test.mjs`: rolldown bundles, `node --test`) |
| `npm run plugin:build` | typecheck, UI build for the plug-in, MSBuild, `release\Fidelis.sdlplugin` |
| `npm run plugin:test` | Builds and runs the plug-in tests in 32-bit PowerShell against Trados' assemblies |
| `npm run plugin:install` | Build and install into the current user's Trados (refuses while Trados runs; keeps the replaced package) |
| `npm run trados:debug` | Starts Trados with the DevTools port for live testing ([Live testing](live-testing.md)) |
| `npm run docs:pdf` | Builds the documentation PDFs (the four product documents and the legal documentation) and the ZIP of the four in `docs/pdf/`; `npm run docs:pdf -- --only legal` builds only the legal PDF |

## Working on the plug-in

1. Close Trados Studio.
2. `npm run plugin:install`.
3. Start Trados; open the *Fidelis* view.
4. Diagnose with *Settings → Diagnostics & Logs* or the files in `%LOCALAPPDATA%\Martell.TradosPlugin\logs`.

Test against **copies** of projects. Editing and batch tasks write to project files and translation memories.

The WebView2 developer tools are not enabled in release builds. For UI work, use `npm run dev` with demo data or local copies; the UI is the same bundle.

## Repository conventions

- TypeScript strict mode; no `any` in new code.
- Screens call store actions; store actions call services; services implement `src/services/types.ts`.
- Check logic is pure (no I/O) and tested in `tests/`.
- Plug-in code never writes outside the documented folders and never changes a Trados project without a user action.
- User-visible text: short, plain English sentences.

See [Codebase reference](codebase-reference.md) and [Extending the plug-in](extending-the-plugin.md).
