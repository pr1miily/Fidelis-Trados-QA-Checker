# Performance

How Fidelis's speed is measured, where the time goes, and what was changed for it. Numbers are from the real plug-in in Trados Studio 2024 on real projects, against a real GroupShare server, unless a section says otherwise.

## Measuring

| Command | What it does |
|---|---|
| `npm run perf -- [--src <folder>] [--heavy] [--repeat <n>] [--checks] [--profile] [--golden <file>] [--list <file>] <project.sdlproj>…` | The real services, QA engine and analytics on real project folders, outside Trados, with deterministic stand-ins for the termbase and TM. Prints times, reads and a hash of every finding. `--src` runs another source tree, to compare before and after on the same files. `--golden` writes every finding as text. |
| `npm run perf:live -- --out <file> --steps reload,screens,modal,bridge,lookups,project,qa,leak` | The Fidelis view inside a running Trados (`npm run trados:debug`) over the DevTools protocol: page start, screens, the project dialog, bridge calls, termbase and TM searches with fresh texts, project switches, real QA runs, memory after repeated navigation. Step `qa` adds runs to the QA history; step `cleanup --run-ids a,b` removes exactly those, with the risk and readiness assessments kept for them. |

Reports hold numbers and hashes only. `--golden` output holds project text: keep it out of the repository.

Two traps, both met while measuring:

- When UI files are copied into a running Trados, reload with the cache bypassed: WebView2 otherwise keeps serving the old `app.js`.
- GroupShare's speed changes by the hour (the same build varied by 1.6×). Before and after must be measured at the same time, one after the other; a baseline taken an hour earlier flatters the result.

## Where the time goes

From the diagnostic logs of 120 real QA runs (`stageMs`): **98% of a run is waiting on the termbase (73%) and the TM (25%)**; reading files 0.6%, every check together about 1%. Making the checks faster cannot be felt: searching can. A run of the median project (122 segments) took 37 s, the slowest 689 s.

## What was changed

| Root cause | Change | Effect |
|---|---|---|
| .NET allows two connections per server, so parallel requests queued on this computer (3 and 6 at once took the same time). It also forgets a higher limit after 100 s without traffic | `ServerConnections` allows six for the GroupShare server, set again before every search | See *QA runs* |
| The termbase was searched first, and the TM only when it had finished | The TM search starts with the termbase search. Findings are still added step by step, so their order does not change | Termbase and TM together: 16 s instead of 33 s for 80 texts |
| Requests in series | Batches of 20 texts, up to six at once (`TERM_PARALLEL`). A failure or a cancel stops the batches not yet sent | A QA run of 1,080 segments: 75 s with three, 37 s with six |
| A CSS animation on the loading circle made the page redraw 125 times a second during a run, about 55% of a core, against 1.4 s of script in 208 s | The cat GIF everywhere (decoded by the browser) | Redraws: 125 to 21 a second. WebView CPU of a run: 57.6 s to 13 s (the run is also shorter) |
| Each step of a run lasted at least 60 ms, for show | Removed | About 1.1 s per run. Without server waits, 365 projects: 674 s to 210 s in total |
| The app appeared only once the project had been read | The shell appears first; starting a run waits for the project | Page start: 2.2–3.0 s to 0.12 s (1.3 s the first time); settled: 2.3–3.1 s to 0.8 s |
| The hidden Termbases screen read whole termbases after every project switch | It waits until it is shown for that project | Background requests after a switch: about 90 s of them to none |
| Project files were read one at a time | Six at once, read ahead (`READS_AT_ONCE`) | First open, similar projects at the same time: 0.70–0.95 s to 0.30–0.61 s |
| Every option and card of long lists was laid out, shown or not | `content-visibility` on project options and project cards | Project dialog: 130–168 ms to 22–53 ms |
| Equal data set again redrew the screens | Recent projects and the project keep their object when nothing changed | Part of the screen times below, not measured apart |
| The checks masked the same text and extracted the same numbers again and again; the history normalized the same text for each comparison | Memoized per text in `qa/engine/text.ts` and `qa/history.ts` | Largest project, without server waits: history 56 ms to 21 ms, comparison 28 ms to 7 ms, analytics 250 ms to 104 ms |
| Findings of every run opened stayed in memory | Kept up to 50,000 findings, least recently used out first; IndexedDB keeps them all | Memory bounded; no finding or run removed |
| A log line for each of thousands of project listings | Logged only when slow (200 ms). A request over 10 s logs its method, time and number of texts, never the text | Logs stay small and show slow requests |

## Results

### QA runs

The same project, profile, termbases and TMs, one build right after the other. *Before* is the previous interface with the new connection limit, so it is the more demanding comparison.

| Project | Before | After | Before: browser work | After: browser work | Findings |
|---|---|---|---|---|---|
| 1,249 segments, 46 files | 127.8 s | 51.3–52.7 s | 25.8 s | 8.8–8.9 s | 1,157, identical |
| 1,080 segments, 17 files | 127.7 s | 37.5–50.9 s | 19.8 s | 4.6–5.8 s | 376, identical |
| 671 segments, 34 files | 96.8 s | 34.8–35.4 s | 16.9 s | 5.0–5.6 s | 268, identical |
| 261 segments, 28 files | 42.2 s | 18.0–18.9 s | 7.2 s | 3.1–3.3 s | 168, identical |
| 122 segments, 18 files | 18.1 s | 6.3–10.9 s | 3.2 s | 1.3–1.9 s | 15, identical |

The build as it was, with two connections, an hour earlier: 207.8 s (1,080 segments) and 32.6 s (122 segments).

Before the connection limit was set for every search, a run after a pause fell back to two connections: 103 s instead of 38 s for the 1,080 segments. With it, a run after 130 s without traffic took 37.8 s, after 5 minutes 39.0 s.

### QA accuracy

- **365 real projects** (7,214 files, 89,910 segments, 48,951 findings) through the old and the new engine, with the same stand-ins for the termbase and TM: every project has the same hash, and the full text of every finding is byte for byte identical (SHA-256 of 126.8 MB).
- **5 real projects inside Trados**, with their real termbases and TMs: the same findings in every run before and after, in the same order.
- A run cancelled while searching stops at once (0.1 s), sends no further request, and leaves no run behind. The next run has the same findings.

### Screens

Browser work (task time) in ms, two visits.

| Screen | Before | After |
|---|---|---|
| Dashboard | 9, 54 | 4, 17 |
| Projects | 321, 321 | 126, 104 |
| Translation | 103, 112 | 52, 42 |
| QA Configuration | 173, 73 | 60, 3 |
| QA Results | 116, 108 | 37, 52 |
| Reports | 243, 207 | 85, 73 |
| AI Settings | 96, 72 | 32, 24 |
| Settings | 504, 356 | 127, 94 |
| QA History | 178, 103 | 45, 34 |
| Analytics | 71, 50 | 24, 15 |

### Memory

- Moving through all screens, repeated: heap 23.4 to 24.2 MB over three rounds, nodes (about 1,490) and listeners (about 420) constant. Before: 5,066 nodes and 575 listeners, the hidden screens' lists.
- Six QA runs in a row: heap 20.5 to 21.2 MB, nodes (892) and listeners (315) constant. What remains per run is its record in the history, which is bounded by *QA runs to keep*.
- Eight runs of mixed sizes: heap between 19 and 27 MB. The findings of the runs opened stay in memory up to the 50,000-finding limit.
- Processes over those runs: Trados 419–501 MB, WebView2 740–970 MB, with no upward trend.

## What was measured and left alone

| Suspect | Measured | Decision |
|---|---|---|
| Bundle size (1.5 MB, every screen in one file) | Page loaded in 41–78 ms, first paint at 48–100 ms | No code splitting: nothing to gain |
| Setting up the termbase and TM before each search request | 1–3 ms a request, on the Trados UI thread | Left as it is |
| Progress updates during a run | 1.4 s of script in a 208 s run | Left as it is |
| Findings and run records in storage | 4,400 findings read in 117 ms | Left as it is |
| Listing projects (159 projects) | 12–16 ms | Left as it is; logged only when slow |
| More than six requests at once | The limit is six connections per server | Not tried: they would wait in line, and GroupShare is shared with other users |
| `content-visibility` on the sections of Settings | Tried: no gain (88–94 ms against 84 ms), and its section list landed up to 2,251 px off, because sections of very different heights were estimated | Not used |

Termbase and TM results are not cached across runs: GroupShare gives no way to tell that a termbase or TM changed, and QA, risk and readiness must not decide on stale results. Nothing here skips a check, changes a severity or removes history.
