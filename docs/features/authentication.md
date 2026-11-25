# Authentication: API keys and Sign in with ChatGPT

Fidelis has no user accounts of its own. Authentication exists only towards AI providers, and only when AI assistance is used. There are two methods:

| Method | Providers | Hosts |
|---|---|---|
| **API key** (the user's own key) | all nine: OpenAI, Google Gemini, Anthropic Claude, xAI Grok, Alibaba Qwen, DeepSeek, Moonshot Kimi, Azure OpenAI, custom OpenAI-compatible endpoint | Trados plug-in |
| **Account sign-in** | OpenAI only: *Sign in with ChatGPT* (uses the ChatGPT plan) | Trados plug-in only |

Why other providers have no account sign-in: see [AI providers](../integrations/ai-providers.md#account-sign-in).

Source: [`plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs`](../../plugin/Studio2024/Martell.TradosPlugin/AiGateway.cs), [`plugin/Studio2024/Martell.TradosPlugin/ChatGptAccount.cs`](../../plugin/Studio2024/Martell.TradosPlugin/ChatGptAccount.cs).

## API keys

- **Entry:** *AI Settings → AI assistance → API key*, then *Save*. The field is cleared after saving; the page only ever receives a hint such as `sk-…1234` (`apiKeyHint`).
- **Storage, Trados plug-in:** `%LOCALAPPDATA%\Martell.TradosPlugin\ai\<provider>.key`, encrypted with Windows DPAPI (`ProtectedData.Protect`, scope `CurrentUser`, with fixed additional entropy). Only the same Windows user on the same computer can decrypt it.
- **Use:** the page sends the request body to the host; the host adds the key header (`Authorization: Bearer`, `x-api-key` for Anthropic, `x-goog-api-key` for Google, `api-key` for Azure) and sends the request. The page may set only `content-type`, `anthropic-version` and `anthropic-beta`.
- **Origins:** a key is sent only to its provider's official HTTPS origins:

| Provider | Allowed origins |
|---|---|
| OpenAI | `https://api.openai.com` |
| Anthropic | `https://api.anthropic.com` |
| Google | `https://generativelanguage.googleapis.com` |
| xAI | `https://api.x.ai`, `https://us.api.x.ai` |
| DeepSeek | `https://api.deepseek.com` |
| Moonshot | `https://api.moonshot.ai`, `https://api.moonshot.cn` |
| Qwen | `https://dashscope-intl.aliyuncs.com`, `https://dashscope-us.aliyuncs.com`, `https://cn-hongkong.dashscope.aliyuncs.com`, `https://dashscope.aliyuncs.com`, and workspace domains `https://<id>.<region>.maas.aliyuncs.com` |
| Azure OpenAI, custom | the endpoint origin saved together with the key; a key is never sent to another origin |

- **Remove key** deletes the stored file. Keys are never written to the log (redacted: `sk-…`, `AIza…`, `xai-…`, bearer tokens, key headers).

## Sign in with ChatGPT (OpenAI, Trados plug-in)

Uses OpenAI's documented flow for locally hosted apps ([developers.openai.com/siwc](https://developers.openai.com/siwc/token-sharing-open-source)). Requests are paid by the user's ChatGPT plan (Plus, Pro; Business, Enterprise and Edu when the workspace admin allows plan usage).

```mermaid
sequenceDiagram
  participant U as User
  participant P as Fidelis page
  participant C as ChatGptAccount.cs
  participant B as System browser
  participant O as OpenAI (auth.openai.com)
  U->>P: Continue with ChatGPT
  P->>C: aiConnectAccount (6 min limit)
  C->>C: PKCE verifier + challenge, state, nonce
  C->>C: Listen on http://127.0.0.1:<free port>/
  C->>O: dynamic client registration (first time, then reused)
  C->>B: Open the authorize URL
  B->>O: User signs in, consents
  O->>B: Redirect to 127.0.0.1 with code
  B->>C: code, state
  C->>O: Exchange code + verifier for tokens
  C->>C: Validate ID token (signature, issuer, audience, expiry, nonce)
  C->>C: Encrypt tokens with DPAPI → ai\openai.account
  C-->>P: connected (email, plan usage yes/no)
```

| Item | Value |
|---|---|
| Grant | Authorization code with PKCE (S256) |
| Redirect | `http://127.0.0.1:<port>/` loopback, only for the duration of the sign-in |
| Client | `dynamic_agent_client` registration; the issued `oaiapp_…` client is stored and reused |
| Scopes | `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` |
| Resource | `https://api.openai.com/v1` |
| ID token checks | Signature against OpenAI's published keys, issuer, audience, expiry, nonce |
| Plan usage | Counts only when the `chatgpt.tokens.use.direct` scope was granted |
| Token storage | `%LOCALAPPDATA%\Martell.TradosPlugin\ai\openai.account` (DPAPI); host id in `chatgpt-host-id` |
| Token use | Only `GET /v1/models` and `POST /v1/responses` (streamed, `store: false`); never sent to the page |
| Refresh | Near expiry, one refresh at a time, rotating refresh token |
| Disconnect | Revokes the refresh token at OpenAI and deletes the file; if OpenAI does not confirm, Fidelis says so |
| Cancel | *Cancel* while waiting stops the sign-in (`aiCancelConnect`); logged as cancelled, not as an error |
| Time limits | 6 minutes for the whole sign-in in the page; 60 s for each HTTP call to OpenAI |

Errors explained to the user: usage limit reached (with *Manage usage*), not eligible for plan usage, expired sign-in, OpenAI's `error_description`. Only *temporarily unavailable* is retried (twice).

Diagnostic log entries for each stage: *browser opened, waiting for OpenAI's answer*; *answer received from the browser* (whether a code, an error, the issued client); *tokens received, checking the ID token* (granted scope). They contain no tokens.

### Fallback to the API key

*Offer my OpenAI API key when the ChatGPT plan cannot be used* (off by default). When it is on and the plan cannot be used (not signed in, expired, plan usage not allowed), Fidelis **asks** before the run or fix whether to use the OpenAI API key for it. Fidelis never switches by itself; a usage limit reached during a run stops the AI step without switching.

### Status

**Unverified with a real ChatGPT account.** The flow is tested against a local server that follows OpenAI's documentation (`ChatGptAccountTests.cs`: PKCE, state, ID token validation, refresh, revoke, cancel, `error_description`). In the real Trados session of this audit, OpenAI's sign-in page opened correctly, but two sign-in attempts timed out without a redirect reaching Fidelis. The root cause is not known. Cancel, stage logging and clearer timeout messages were added (0.18.0) so the next attempt shows where it stops. See DEF-03 in the [defect register](../audit/defect-register.md).

## What is never done

- Fidelis never asks for or stores a provider password.
- Tokens and keys never reach the web page, the log, reports or exports.
- No credentials are sent anywhere except the provider's own origins listed above.
