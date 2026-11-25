# Fidelis 0.17.0: seven AI providers

Date: 2026-10-18. Scope: the "Expand AI Integration to Seven Providers" request. 0.16.0 (account sign-in, [AI-CONNECTIONS-0.16.0.md](AI-CONNECTIONS-0.16.0.md)) is kept as it was.

## 1. Compatibility matrix

**Status key:**
- **Mocked:** automated tests against fake answers built from the provider's documentation.
- **Route checked:** the official URL answered an unauthenticated request with an authentication error (HTTP 401/400), so the route exists. No key was used.
- **Live:** real inference with a real key or account. **None of the seven is live-verified**; no keys were available.

| Provider | API key | Account sign-in | Endpoints | Models | Reasoning setting | Status |
|---|---|---|---|---|---|---|
| OpenAI / ChatGPT | yes | **Sign in with ChatGPT**, plan usage (OpenAI's documented flow; 0.16.0) | `api.openai.com/v1` | `GET /v1/models` (chat models), or the plan's catalog | model default | Mocked; C# sign-in flow tested against a local server |
| Google Gemini | yes | not offered: no Google sign-in lets other apps use a Gemini subscription | `generativelanguage.googleapis.com` | `GET /v1beta/models` (`generateContent` models) | model default | Mocked |
| Anthropic Claude | yes | not offered: Anthropic forbids third-party Claude.ai sign-in | `api.anthropic.com` | `GET /v1/models` (all pages) | model default | Mocked |
| xAI Grok | yes | not offered: X/xAI sign-in only identifies the user; SuperGrok / X Premium do not pay for API requests | `api.x.ai/v1`, `us.api.x.ai/v1` (keys work on both) | `GET /v1/language-models`: text-output models, aliases, accepted `reasoning_effort` levels | `reasoning_effort`, only the levels the model lists | Mocked; route checked |
| Alibaba Qwen (Model Studio) | yes | not offered: Qwen OAuth ended 15 April 2026; Coding Plan keys (`sk-sp-`) are for interactive coding tools only and are refused | Singapore, US (Virginia), Hong Kong, Beijing (`…/compatible-mode/v1`); optional workspace domain `{WorkspaceId}.<region>.maas.aliyuncs.com` | `GET /compatible-mode/v1/models`, non-chat models filtered out | `enable_thinking` on / off | Mocked; route checked |
| DeepSeek | yes | not offered: keys and prepaid balance only | `api.deepseek.com` | `GET /models`: name, context, effort levels | `thinking` off, or on with `reasoning_effort` (the model's levels) | Mocked; route checked |
| Moonshot Kimi | yes | not offered: Kimi sign-in is for Kimi's own apps; Kimi Code membership keys are for coding agents | `api.moonshot.ai/v1` (platform.kimi.ai keys), `api.moonshot.cn/v1` (platform.kimi.com keys) | `GET /v1/models`: reasoning and image support | model default | Mocked; route checked |

**No hard-coded model IDs.** Every list comes from the provider with the user's key, so retired models disappear and new ones appear. A model ID can still be typed; a model the key cannot use is reported as "not offered any more".

## 2. What changed

### Provider adapters

All in `src/services/ai/providers.ts`.
- **Shared request path:** xAI, Qwen, DeepSeek and Kimi share the OpenAI-compatible path (chat completions, JSON mode). The base URL is per provider and region.
- **Model lists:** read per provider (formats above).
- **Reasoning:** `reasoningFields` sends the documented switch only when the user chose a setting. `reasoning_content` is never read as the answer.
- **JSON mode:** a model that refuses it is asked again once without it.
- **Errors:**
  - xAI's HTTP 400 "Incorrect API key" is reported as a rejected key.
  - DeepSeek's 402 (no balance) and Qwen's quota 429 are reported as "no credit", not retried.
  - A 401 from Qwen or Kimi adds that keys are bound to their region or platform.

### Per-provider settings

- **Storage:** `AiSettings.connections` holds each provider's sign-in, model, region or endpoint, reasoning setting and last test. The default provider stays in the top-level fields, which the AI requests use; settings of 0.16.0 load unchanged.
- **Switching the default:** *Set as default* (`setDefaultProvider`) keeps the previous default's settings and never stores or removes a key.
- **Keys:** a key is stored for the provider it was typed for (`saveSettings(…, keyFor)`).

### Time limit and cancellation

- **Time limit:** *Usage limits → Time limit per request*, 300 s by default (10–1800).
- **Hosts:** the host stops the request at the limit (`AiGateway.cs` with a per-request `CancellationTokenSource`; `electron/aiGateway.cjs` with an `AbortController`).
- **Cancelling a QA run:** aborts the request in progress through `aiCancel`. Before, the run waited for the answer.

### Gateway (`AiGateway.cs`, `electron/aiGateway.cjs`)

- **Origins:** each provider's official origins, regions included. Qwen workspace domains are matched by pattern (`*.{cn-beijing|us-east-1|ap-southeast-1|ap-northeast-1|cn-hongkong}.maas.aliyuncs.com`). The Coding Plan endpoint is not allowed.
- **Keys:** sent as a bearer header to the four new providers; Qwen `sk-sp-` keys are refused when stored.
- **Sign-in calls** (Sign in with ChatGPT) now have their own 60 s limit.

### Consent and identification

- **Approval per provider:** before the first AI request to a provider (QA run or Fix with AI), Fidelis asks the user to allow sending segment text to it: "company's and client's policies". It names the provider, sign-in and model. The approval is kept per provider and can be withdrawn in the connections list.
- **Finding origin:** each AI finding stores `aiModel` (e.g. *DeepSeek · API key · deepseek-flash*). It is shown in the details panel and in the report *Origin* column.

### Response validation

- **Kept:** findings of a segment and check that were sent, with a non-empty problem.
- **Clipped:** explanations to 2,000 characters, corrections to 10,000.
- **Dropped:** a "correction" equal to the current translation.
- **Confidence:** forced into 0..1; a missing or invalid value becomes 0.5.
- **Translations:** never changed by AI except through Fix with AI, which needs a click.

### UI (AI Settings)

- **AI assistance** (0.17.1: one card with the on/off switch and the provider settings; the separate *AI connections* list and *AI provider* card of 0.17.0 were merged into it). Its *Provider* list holds every provider, with what is set up ("xAI Grok · key stored", "(default)"), and configures any provider, not only the default. It shows:
  - the sign-in switch (OpenAI);
  - the region select (xAI, Kimi), or region + workspace ID (Qwen);
  - the model list with what the provider says about each model;
  - the reasoning select (only where supported);
  - the key (with *Remove key*), the test and the error;
  - *Set as default* and *Withdraw text sharing*.

  Providers without account sign-in show only the API key; the reasons stay in section 1.
- **Demo mode** lists all seven providers.

## 3. Tests

| Suite | Result | New |
|---|---|---|
| `npm test` (TypeScript, mocked) | 128/128 | `tests/aiProviders.test.ts` (14), plus 2 in `tests/ai.test.ts`. Covers:<ul><li>seven providers and their sign-in reasons;</li><li>model lists and reasoning per provider;</li><li>xAI 400 key error, DeepSeek 402, Qwen quota (not retried);</li><li>region hints on 401;</li><li>Qwen region and workspace URLs, Kimi China endpoint;</li><li>time limit sent; cancellation before and during a request;</li><li>provider settings kept across default switches, no key touched;</li><li>0.16.0 settings get the new defaults;</li><li>answer validation; non-JSON answers;</li><li>AI findings carry provider and model; cancelling a run aborts its AI request.</li></ul> |
| `npm run plugin:test` (C#) | 53/53 | New provider origins and look-alikes; Coding Plan key refused; keys kept per provider; time limit and cancellation through a test HTTP handler (no network) |
| UI harness (simulated Trados host, built plug-in UI, fake provider answers) | 158/158 | PV1–PV15: <ul><li>all seven listed;</li><li>Coding Plan key refused;</li><li>Qwen, xAI, Kimi and DeepSeek keys tested and models listed;</li><li>DeepSeek reasoning choices from the model list;</li><li>default switched with every key kept;</li><li>approval asked before the first DeepSeek request;</li><li>QA run sent to DeepSeek with thinking at Max;</li><li>findings name the model;</li><li>one key removed, the others kept;</li><li>no key in the log.</li></ul> AI7a: approval before the first Anthropic run. |
| `npm run plugin:build` | `release\Martell.sdlplugin` 0.17.0 | Package checked: the DLL holds the new origins, the Coding Plan guard and `aiCancel`; the UI bundle holds the new adapters, the approval and the time limit |

**Fixed during the audit:**
- **AI Settings test result lost (UI):** a key test that stored a key refreshed the saved settings, which reset the unsaved form, including the test result and *Enable AI*. Now only the key hint is taken over.
- **Harness races (test-only):** a run was started before *Save settings* had finished, and an earlier added section changed what later checks saw.

**Mocked vs live:**
- Every provider test above is mocked or runs against a local server.
- Live verification needs a key per provider and approved test content:
  1. In Trados, open *AI Settings → <provider> → Connect with API key*.
  2. Click *Test* (lists the models; no inference cost).
  3. Make the provider the default and run QA on a test project.

## 4. Limitations

- **No live inference** has been verified for any of the seven providers in this session.
- **Qwen:**
  - Tokyo is not offered: it has a workspace domain only, and the UI builds workspace domains from the four shared regions.
  - Models that answer only in streaming mode (some open-source Qwen models) are not supported.
- **Reasoning:** OpenAI, Gemini, Anthropic and Kimi requests use the model's default; their parameters differ per model. xAI, DeepSeek and Qwen offer the setting.
- **Fix with AI:** *Stop* still finishes the segment in progress. Cancelling a QA run stops its AI request at once.
- **Retry-After:** not read. Rate limits are retried twice after 2 s and 8 s, then reported.
- **Account sign-in:** only OpenAI. Each of the six others documents no third-party subscription sign-in (reasons in the table).
