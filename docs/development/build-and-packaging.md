# Build and packaging

## Trados plug-in

`npm run plugin:build` ([`scripts/build-plugin.mjs`](../../scripts/build-plugin.mjs)):

1. `tsc --noEmit` (typecheck).
2. Checks that Trados Studio 2024 is installed (`Sdl.Desktop.IntegrationApi.dll` in `Studio18`).
3. Finds MSBuild with `vswhere` (Visual Studio 2022+ or Build Tools). If MSBuild has no .NET SDK resolver, points it at the newest installed .NET SDK.
4. `vite build --mode plugin`: the UI is built into `plugin/Studio2024/Martell.TradosPlugin/ui/` with stable names (`index.html`, `app.js`, `app.css`, `icon.png`).
5. MSBuild `Martell.TradosPlugin.csproj` (Release, .NET Framework 4.8, strong-named with `Martell.snk`). Trados assemblies are referenced from the installation (`HintPath $(TradosStudioDir)`), not copied.
6. `plugin/Studio2024/tools/Pack-MartellPlugin.ps1` (called by the project) uses RWS' build libraries from the NuGet package `Sdl.Core.PluginFramework.Build` 18.0.1 to generate the plug-in manifest and the `.sdlplugin` package. Plug-in resources are compiled by MSBuild first, because RWS' task needs `ResGen.exe` from the Windows SDK.
7. Copies the package to `release\Fidelis.sdlplugin`.

Package content: `Martell.TradosPlugin.dll`, the plug-in manifest, `pluginpackage.manifest.xml` (name *Fidelis*, version, Trados 18.0–18.9), `ui\index.html`, `ui\app.js`, `ui\app.css`, `ui\icon.png`.

### Versioning

The version is declared in four places and must match:

| File | Field |
|---|---|
| `package.json` | `version` (also shown in the UI through `__MARTELL_VERSION__`) |
| `package-lock.json` | root `version` |
| `plugin/Studio2024/Martell.TradosPlugin/Martell.TradosPlugin.csproj` | `<Version>` (assembly version, shown in *About* inside Trados) |
| `plugin/Studio2024/Martell.TradosPlugin/pluginpackage.manifest.xml` | `<Version>` (four parts) |

### Installation

- **Interactive:** double-click `release\Fidelis.sdlplugin`; the Trados plug-in installer opens. When updating from a version installed as `Martell.sdlplugin`, remove that package first (Trados *Plug-in Management*, or delete `Packages\Martell.sdlplugin` with Trados closed), so the plug-in is not loaded twice.
- **Scripted:** `npm run plugin:install` copies the package to `%APPDATA%\Trados\Trados Studio\18\Plugins\Packages\Fidelis.sdlplugin`, moves a `Packages\Martell.sdlplugin` left by a version from before the rename out of the way (so the plug-in is not loaded twice), and deletes `Plugins\Unpacked\Fidelis` (named after the package file; also `Martell` or `Martell QA` from older versions) so Trados unpacks the new version on its next start.
  - It **refuses to install while Trados is running** (`SDLTradosStudio.exe`), because Trados locks the unpacked plug-in. Nothing is changed in that case.
  - The packages being replaced are copied to `release\previous\Fidelis-before-<timestamp>.sdlplugin` (and `Martell-before-<timestamp>.sdlplugin`) first.

### Rollback

1. Close Trados Studio.
2. Copy the kept package from `release\previous\` into `%APPDATA%\Trados\Trados Studio\18\Plugins\Packages\` under the name it had (`Fidelis.sdlplugin`, or `Martell.sdlplugin` for a version from before the rename), and remove the other one, so only one package of the plug-in is there.
3. Delete `%APPDATA%\Trados\Trados Studio\18\Plugins\Unpacked\Fidelis` (and `Martell` or `Martell QA` if there).
4. Start Trados.

User data (`%LOCALAPPDATA%\Martell.TradosPlugin`) is kept across versions; settings saved by an older version are completed with new defaults.

### Product name and kept technical names

Everything a user sees is named **Fidelis**: the Trados view, ribbon button and plug-in name (`PluginResources.resx`), the assembly product name, the app, the reports and exports (`Fidelis …`, `fidelis-diagnostics-….zip`), the log files (`fidelis-yyyyMMdd.jsonl`) and the temporary files (`*.fidelis-…`, `%TEMP%\fidelis-…`). A few technical names keep *Martell* on purpose, because changing them would break existing installations, settings or stored sign-ins:

| Kept name | Why |
|---|---|
| Assembly, namespace and strong-name key `Martell.TradosPlugin`, `Martell.snk`; class names (`MartellLog`, `MartellHostControl`, …) | The plug-in's identity for Trados; never shown to users |
| `%LOCALAPPDATA%\Martell.TradosPlugin` (logs, AI keys and sign-ins, backups, task reports) | Holds the stored API keys and sign-ins (protected with Windows DPAPI under entropy strings that must not change), the logs and backups of existing installations |
| Virtual host `https://martell.local`, storage keys `martell.*`, IndexedDB `martell-local`, theme ids `martell-dark` / `martell-light`, channel `martell-sidebar` | The page's origin and stored settings: a new name would start every user with empty settings, run history and review statuses |
| JSON format ids `martell-log`, `martell-diagnostics` | Identify the file formats for tools that read them |
| Developer tools (`scripts/martell-mcp.mjs`, `martell_*` MCP tools, `npm` cache names, the repository folder) | Not part of the plug-in package |

The author's name in *Settings → About* is a person's name, not the product's.

### Signing

The assembly is strong-named with `Martell.snk` (committed; strong naming is identity, not security). The package is **not signed by the RWS AppStore**, so Trados treats it as a third-party plug-in. Authenticode signing of the DLL is not done.

## Documentation PDFs

`npm run docs:pdf` builds `docs/pdf/*.pdf` and the ZIP from the Markdown in `docs/` (see [`scripts/docs-pdf.mjs`](../../scripts/docs-pdf.mjs)). It prints with the Microsoft Edge installed on Windows (headless, DevTools protocol `Page.printToPDF`; Google Chrome or `MARTELL_PDF_BROWSER` also work), so no extra PDF tool is needed; `marked` (Markdown), `mermaid` (diagrams) and `pdfjs-dist` (page numbers for the table of contents) are dev dependencies.

## Release checklist

1. `npm test` and `npm run plugin:test` pass.
2. Version updated in the four files above; release notes written.
3. `npm run plugin:build`.
4. Install on a test PC with a copy of a real project; start Trados; check the *About* version, a QA run, an edit and the log.
5. Keep the previous package for rollback.
6. Tag the release in git **only after approval**.
