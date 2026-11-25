# AI providers

Fidelis supports nine provider choices. No model is built in: every model list comes from the provider with the user's credentials, so retired models disappear and new ones appear without a Fidelis update.

Source: [`src/services/ai/providers.ts`](../../src/services/ai/providers.ts) (request building, model lists, errors), [`AiGateway.cs`](../../plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs) (credentials, origins, time limit), [`ChatGptAccount.cs`](../../plugin/Studio2024/Martell.TradosPlugin/ChatGptAccount.cs).

## Compatibility matrix

| Provider | API key | Account sign-in | Endpoints | Model list | Reasoning setting | Verification |
|---|---|---|---|---|---|---|
| OpenAI | yes | **Sign in with ChatGPT** (Trados) | `api.openai.com/v1` | `GET /v1/models` (chat models) or the plan's catalog | model default | Mocked. **Trados:** a real API-key request reached `api.openai.com`; OpenAI answered HTTP 429 *no credits remaining*, which Fidelis reported correctly (*AI review not run*, not retried). No successful review yet. ChatGPT sign-in: **unverified** (DEF-03). |
| Google Gemini | yes | not offered | `generativelanguage.googleapis.com` | `GET /v1beta/models` (`generateContent` models) | model default | Mocked. **Unverified** live. |
| Anthropic Claude | yes | not offered | `api.anthropic.com` | `GET /v1/models` (all pages) | model default | Mocked. **Unverified** live. |
| xAI Grok | yes | not offered | `api.x.ai/v1`, `us.api.x.ai/v1` | `GET /v1/language-models` (text models, aliases, effort levels) | `reasoning_effort` (levels the model lists) | Mocked; route answered 401 without a key. **Unverified** live. |
| Alibaba Qwen (Model Studio) | yes | not offered | Singapore, US (Virginia), Hong Kong, Beijing `…/compatible-mode/v1`; workspace domain `{WorkspaceId}.<region>.maas.aliyuncs.com` | `GET /compatible-mode/v1/models` (chat models) | `enable_thinking` on/off | Mocked; route checked. **Unverified** live. |
| DeepSeek | yes | not offered | `api.deepseek.com` | `GET /models` (context, effort levels) | `thinking` off, or on with `reasoning_effort` | Mocked; route checked. **Unverified** live. |
| Moonshot Kimi | yes | not offered | `api.moonshot.ai/v1` (international keys), `api.moonshot.cn/v1` (China keys) | `GET /v1/models` (reasoning, image support) | model default | Mocked; route checked. **Unverified** live. |
| Azure OpenAI | yes (`api-key`) | not built in | the resource endpoint saved with the key | deployments where the resource allows listing; otherwise typed | model default | Mocked. **Unverified** live. |
| Custom OpenAI-compatible | yes (bearer) | no | the endpoint saved with the key (`/models`, `/chat/completions`) | `GET /models` | model default | Mocked. **Unverified** live. |

*Route checked* means the official URL answered an unauthenticated request with an authentication error, so the route exists; no key was used (0.17.0 audit).

## Request path

- **OpenAI-compatible path** (OpenAI with a key, xAI, Qwen, DeepSeek, Kimi, Azure, custom): chat completions with JSON mode. A model that refuses JSON mode is asked again once without it.
- **Anthropic:** Messages API (`anthropic-version` header).
- **Google:** `generateContent`.
- **OpenAI with ChatGPT sign-in:** `POST /v1/responses`, streamed, `store: false`.
- **Reasoning text** (`reasoning_content`, thinking blocks) is never read as the answer. The reasoning switch is sent only when the user chose a setting.
- **Time limit:** *Time limit per request* (300 s by default, 10–1800 s) enforced by the host; cancelling stops the request (`aiCancel`).

## Error handling

| Answer | Meaning shown | Retried |
|---|---|---|
| 401, 403; xAI 400 *Incorrect API key* | Key rejected (Qwen/Kimi: keys are bound to their region or platform) | no |
| 402 (DeepSeek), 429 with *quota* / *no credits* (OpenAI, Qwen) | No credit or quota left | no |
| 429 rate limit | Rate limited | twice, after 2 s and 8 s |
| 408, 5xx, 529 | Provider overloaded or failing | twice, after 2 s and 8 s |
| Model not in the key's list | *No longer offered*; choose another model | no |
| Time limit, cancel | Stopped | no |

`Retry-After` is not read.

## Account sign-in

Only OpenAI offers a sign-in that lets a third-party, locally hosted app use the user's subscription. For the others:

| Provider | Why there is no account sign-in |
|---|---|
| Google | No Google sign-in lets other apps use a Google AI Pro / Gemini subscription. Gemini API OAuth bills a Google Cloud project like a key and needs the organisation's own OAuth client. |
| Anthropic | Anthropic does not allow third-party apps to use Claude.ai sign-in or Claude plans. |
| xAI | Signing in with X or xAI only identifies the user; SuperGrok and X Premium do not pay for API requests. |
| Qwen | Qwen OAuth ended on 15 April 2026. Coding Plan keys (`sk-sp-`) may only be used in interactive coding tools and are refused by Fidelis. |
| DeepSeek | Keys and prepaid balance only. |
| Kimi | Kimi sign-in is for Kimi's own apps; Kimi Code membership keys are for coding agents. |
| Azure | Entra ID sign-in needs an app registration in the customer's tenant; not built in. |

## How to verify a provider live

Requires a key and approved, non-confidential test content.

1. In Trados: *AI Settings → AI assistance → Provider*, choose the provider, paste the key, *Save*.
2. *Test connection*: lists the models (no inference cost).
3. Choose a model, *Set as default*, enable AI assistance.
4. Run QA on a **copy** of a test project with *Segments to review: flagged only*. Expect the *Running AI-assisted checks (provider · API key · model)* step to finish with findings or *no issues found*.
5. Check the diagnostic log for `ai` entries (no key appears).

## Limitations

- No live inference has been verified for any provider.
- Qwen in Tokyo is not offered (workspace domain only); streaming-only Qwen models are not supported.
- OpenAI, Gemini, Anthropic and Kimi use the model's default reasoning.
- Costs are the provider's; Fidelis counts tokens and requests, not money.

History: [0.16.0 account sign-in notes](../audit/history/AI-CONNECTIONS-0.16.0.md), [0.17.0 provider expansion notes](../audit/history/AI-PROVIDERS-0.17.0.md).
