# AI integration: AI review and Fix with AI

AI is optional and **off by default**. When it is on and connected, it adds two functions:

- **AI review:** an extra step of the QA run that reviews meaning (the five AI checks of the [QA engine](qa-engine.md#ai-assisted-checks)).
- **Fix with AI:** a corrected translation for a segment with findings, written with the tags unchanged.

Screen: *AI Settings* (`Ctrl+8`). Provider details: [AI providers](../integrations/ai-providers.md). Sign-in and keys: [Authentication](authentication.md). Setup steps: [AI setup guide](../guides/ai-setup.md).
Source: [`src/services/ai/aiService.ts`](../../src/services/ai/aiService.ts), [`src/services/ai/providers.ts`](../../src/services/ai/providers.ts), [`src/screens/ai/AiSettingsScreen.tsx`](../../src/screens/ai/AiSettingsScreen.tsx), [`plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs`](../../plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs).

![AI Settings (demo data)](../images/ai-settings.png)

## Where AI works

| Host | AI review, Fix with AI | Why |
|---|---|---|
| Trados plug-in | yes (API keys; ChatGPT sign-in for OpenAI) | The plug-in stores keys and sends requests |
| Browser preview | no | A browser page cannot keep a key safely |

## AI Settings screen

| Card | Content |
|---|---|
| AI assistance | *Enable AI assistance* switch; *Provider* list showing what is set up for each provider (for example *DeepSeek (default) · key stored*); for the chosen provider: *Sign in with* (OpenAI only: API key or ChatGPT account), region or endpoint, workspace ID (Qwen), model list with *Refresh*, reasoning setting, API key field with *Remove key*, *Test connection* and its result, *Set as default*, *Withdraw text sharing* |
| Status | Default connection, last test, model |
| AI findings | What each AI finding includes: an explanation, a suggested correction. Which AI checks run (mistranslations, omissions and additions, contextual terminology, suspicious translations, contextual comparison) and their severity is set only in the QA profile (QA Configuration, *AI-assisted checks*); *Contextual comparison* sends the neighbouring segments even when *Include neighbouring segments as context* is off. |
| Data sent to the provider | *Segments to review*: flagged by the rule-based checks only (default) or all in scope; *Include neighbouring segments as context* (on); *Segments per request* (25) |
| Usage limits | *Time limit per request* (300 s), *Max segments per QA run* (2,000), *Max requests per minute* (60), *Monthly token budget* (2,000,000), *Skip AI checks when a limit is reached* (on) |
| Usage this month | Tokens, requests, segments reviewed (counted on this computer) |
| Privacy & security | Where keys are stored, what is sent, what is logged |

Changes are saved with *Save*; unsaved changes are marked. The draft is not lost when the key hint refreshes.

## AI review in a QA run

```mermaid
sequenceDiagram
  participant E as QA engine (page)
  participant S as AiService
  participant H as Host gateway (AiGateway.cs / aiGateway.cjs)
  participant P as Provider API
  E->>S: review(language pair, checks, segments, flagged, signal)
  S->>S: Text sharing approved for this provider? (ask once)
  S->>S: Limits: segments per run, requests per minute, monthly budget
  loop batches of N segments
    S->>H: aiRequest(provider, endpoint, body, timeout)
    H->>H: Add key or account token, check provider origin
    H->>P: HTTPS request
    P-->>H: JSON answer
    H-->>S: answer (never the key)
    S->>S: Validate each finding
  end
  S-->>E: findings + usage
```

- **What is sent:** a system prompt with the source and target language codes and the enabled AI checks with their descriptions; per segment, a number, the source and the translation (tags as their text, for example `<p1>` or `{0}`), and, when *Include neighbouring segments as context* is on, the previous and next translation. No file names, project names, termbase or TM content.
- **Which segments:** those in the run scope with a translation; by default only segments already flagged by a rule-based check.
- **Batches:** one language pair at a time, `batchSize` segments per request (default 25).
- **Retries:** rate limits (429) and overloaded or failing servers (408, 5xx, 529) are retried twice, after 2 s and 8 s. A rejected key, an empty balance (402, quota) and a cancelled run are not retried.
- **Time limit and cancel:** each request is stopped after *Time limit per request*. Cancelling the run aborts the request in the host (`aiCancel`).
- **Validation:** a finding must name a segment of the batch and an enabled AI check and describe a problem; other items are dropped. The confidence is clamped to 0–1 (0.5 when the model gives none). A correction equal to the translation is dropped. Problem, explanation and correction are cut to 200, 2,000 and 10,000 characters.
- **Budget:** when the monthly token budget is reached during a run, the remaining segments are not sent and the run notes say how many.
- **JSON:** JSON mode is requested; a model that refuses it is asked again once without it. Reasoning text (`reasoning_content`) is never read as the answer.
- **Attribution:** each AI finding records who produced it, for example *DeepSeek · API key · deepseek-flash*. It appears in the issue details and in the reports' *Origin* column.
- **Failure:** if the provider cannot be reached or rejects the request, the AI checks are reported as *not run*, never as passed. Findings from batches that succeeded before a failure are kept, and the log says where it stopped.

## Fix with AI

Available in the issue details and as a bulk action when AI is connected and the host can write (Trados).

1. Fidelis sends the source, the translation with its tags written as themselves (`<b>`, `{0}`) or, where ambiguous, as numbered markers (`⟨1⟩`, `⟨/1⟩`, `⟨2/⟩`), the legend of those markers and the problems (every finding of the segment, with a rule's suggested correction when there is one), and asks for a corrected translation as JSON.
2. The answer is accepted only if every tag marker is present, once, in the same order (`parseEditable`). Otherwise nothing is written and the reason is shown.
3. The correction is written like a manual edit (see [Translation screen and segment editing](translation-editor.md#how-an-edit-is-written)). Status: the status chosen last, otherwise *Translated* for untranslated or draft segments.
4. The segment is re-checked; its AI findings are marked *Reviewed*.
5. The change is shown above the findings (*Fixed with AI*) with **Undo**, which writes the previous text and status back. Trados refuses the undo if the segment changed since.

A bulk fix can be stopped with *Stop*: the segment in progress finishes, corrections already received are written, the rest is not sent.

## Content approval

Before the first request to a provider, Fidelis asks whether segment text may be sent to it (organization and content owner policy). The answer is stored per provider (`approvedProviders`) and can be withdrawn with *Withdraw text sharing*; Fidelis then asks again.

## Costs and usage

Requests are billed by the provider to the key's account (or count against the ChatGPT plan when signed in with ChatGPT). Fidelis shows tokens and requests, not prices. The monthly token budget is counted on this computer only.

## Verification status

| Provider / function | Status |
|---|---|
| Request building, answer parsing, retries, validation for all providers | Automated, against mocked answers built from each provider's documentation (`tests/ai.test.ts`, `tests/aiProviders.test.ts`) |
| AI review and Fix with AI flow end to end | Harness with a mock provider (AI20 group) |
| Any provider with a real key | **Unverified**: no provider credentials were available during the audit |
| Sign in with ChatGPT in real Trados | **Unverified**: two attempts timed out (see [Defect register](../audit/defect-register.md)) |
