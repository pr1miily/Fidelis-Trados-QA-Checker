# GroupShare

Fidelis has **no GroupShare client of its own**. It never connects to a GroupShare server directly, stores no GroupShare credentials and calls no GroupShare REST API. GroupShare resources are reached only through Trados Studio, with the login Trados has stored.

| Resource on GroupShare | What Fidelis does | How |
|---|---|---|
| Server translation memory | Lists it (name, server, languages) as *Not checked* | `FileBasedProject.GetTranslationProviderConfiguration` |
| Server termbase | Lists it; **searches it** during QA when it is enabled in the project | `TerminologyProviderManager.GetTerminologyProvider("sdltb.https://server/\%\Termbase")`, `Search(..., SearchMode.Fuzzy)` (see [Project resources](../features/project-resources.md#termbases)) |
| Server TM set to *update* | Updated by *Update Main Translation Memories* when the user runs the batch task | Trados' own task (`RunAutomaticTasks`) |
| GroupShare (server-based) projects | Read like any project Trados has opened locally | Project Automation API |

Consequences:

- If Trados is not signed in to the server, the termbase search fails; the run reports the termbase check as *not run* with Trados' error.
- Termbase search makes one server request per distinct source text; remote servers make large runs slower.
- Availability of server resources is shown as *Not checked*: Fidelis does not test servers.

**Verification:** the listing of server resources was seen in a real Trados project (the user's screenshot of *Translation resources*, server TM and termbase). The termbase check against a GroupShare termbase was seen working in real Trados in an earlier version (the user's screenshot, before 0.17); it was not re-checked on 0.18.0. The search path is also covered by automated tests with a fake lookup and by the harness.
