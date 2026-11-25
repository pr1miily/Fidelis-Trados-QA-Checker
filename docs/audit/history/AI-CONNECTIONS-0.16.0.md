# Fidelis 0.16.0: AI connections (API key or account)

Date: 2026-10-18. Scope: authentication and connection management for AI-assisted QA, per the
"Multi-Provider AI Authentication and Connection Management" request.

## 1. What each provider officially allows (checked 2026-10-18)

| Provider | API key | Account sign-in for AI requests from a third-party app | Fidelis |
|---|---|---|---|
| OpenAI / ChatGPT | Yes | **Yes:** *Sign in with ChatGPT* with ChatGPT plan usage. Documented OAuth 2.0 + PKCE flow for locally hosted apps ([developers.openai.com/siwc](https://developers.openai.com/siwc/token-sharing-open-source)). | API key + **Continue with ChatGPT** |
| Anthropic Claude | Yes | **No:** "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications" ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). | API key; account option disabled with that reason |
| Google Gemini | Yes | **No subscription path:** no Google sign-in lets other apps use a Google AI Pro / Gemini subscription. The Gemini API OAuth quickstart bills a Google Cloud project like a key, needs the organisation's own OAuth client, and Google calls it "appropriate for a testing environment" ([ai.google.dev](https://ai.google.dev/gemini-api/docs/oauth)). | API key; account option disabled with that reason |
| Azure OpenAI, custom endpoint | Yes | Entra ID exists but needs an app registration in the customer's tenant. | API key (not built in) |

OpenAI eligibility, from its docs:
- Plan usage needs the `chatgpt.tokens.use.direct` scope, granted by the user at sign-in.
- Plus and Pro are named.
- For Business, Enterprise and Edu workspaces, admins set app permissions under *External access* (OpenAI release notes); the docs do not list workspace plans as eligible. Fidelis asks OpenAI and reports its answer (`subscription_sharing_user_not_eligible` → "not available for this account or workspace").
- The self-serve flow is documented for "open-source and locally hosted apps". Paid or remotely hosted apps must use OpenAI's interest form. Fidelis runs locally inside Trados; if it is distributed commercially, confirm with OpenAI.

## 2. Architecture

```
AI Settings (page) ──bridge──▶ HostBridge.cs ──▶ AiGateway.cs ──HTTPS──▶ provider
                                     │              ├─ API key (DPAPI file per provider)
                                     │              └─ auth "account" ─▶ ChatGptAccount.cs (tokens, DPAPI)
                                     └─ aiAccountStatus / aiConnectAccount / aiDisconnectAccount
```

- **Provider definitions:** in `src/services/ai/providers.ts` (`AI_PROVIDERS`).
  - Each provider has `account` (button label, billing text) or `accountUnavailable` (the reason).
  - A new provider is one entry, plus its request format in `listModels` / `complete`.
- **Settings:** `AiSettings` adds:
  - `method` (`apiKey` | `account`): the sign-in of the default connection;
  - `fallbackToApiKey` (off by default);
  - `models`: the last model per connection, e.g. `openai:account`.
- **Connections list:** `AiService.getConnections()` returns, per provider, the key hint and the account state. The store keeps it as `aiConnections`.
- **Ready check:** `aiReady(settings, connections)` decides whether AI can run with a given method:
  - API key: AI is on and a key is stored.
  - Account: AI is on and the account is connected with plan usage.
- **Gateway (`AiGateway.Send`):**
  - An account request (`auth: "account"`) is allowed only for `GET https://api.openai.com/v1/models` and `POST https://api.openai.com/v1/responses`. Any other route or provider is refused before a token is read.
  - The page never receives a key or token.
- **The desktop app (Electron):** keeps API keys only. Account requests are refused there with a message that sign-in is in the Trados plug-in.

## 3. Sign in with ChatGPT (`plugin/Studio2024/Martell.TradosPlugin/ChatGptAccount.cs`)

**Sign-in steps:**
1. Fidelis starts a loopback listener on `127.0.0.1` at a random port, path `/auth/callback`.
2. The system browser opens `https://auth.openai.com/api/accounts/authorize` with:
   - `client_id=dynamic_agent_client` (later sign-ins use the saved `oaiapp_…` ID);
   - `agent_name_hint=Fidelis`;
   - `ext_agent_host_id`, a stable `urn:uuid` per computer;
   - `scope=openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`;
   - `resource=https://api.openai.com/v1`;
   - `state`, `nonce`, and an S256 PKCE challenge.
3. On the callback, Fidelis checks:
   - `state`;
   - `error=access_denied`;
   - on registration, that a client ID was issued;
   - on a later sign-in, that no different client ID came back.
4. The code is exchanged at `/api/accounts/oauth/token` with the verifier, the redirect URI and the resource. No client secret is sent.
5. The ID token is verified:
   - RS256 signature, against the keys at the `jwks_uri` from the discovery document;
   - `iss`, `aud`, `exp` and `nonce`;
   - `sub`, which must match the earlier account on a later sign-in.
6. Plan usage counts only if the granted scopes include `chatgpt.tokens.use.direct`. Without it, the sign-in is kept but not used, and the UI says so.

**Storage and use:**
- **Storage:** `%LOCALAPPDATA%\Martell.TradosPlugin\ai\openai.account`, encrypted with DPAPI (current user) and written atomically.
- **Refresh:**
  - Runs within 2 minutes of expiry, one at a time; refresh tokens rotate.
  - `invalid_grant` and the other terminal refresh errors drop the tokens and mark the sign-in *expired*. The registration is kept, so signing in again reuses it with `id_token_hint`.
- **Requests:** go to `POST /v1/responses` with:
  - `stream: true`, `store: false`;
  - the system prompt as `instructions`;
  - no `temperature` or token limit (both rejected on this route).

  The answer counts only after `response.completed`. `response.failed` and `error` events carry the plan-usage error codes.
- **Disconnect:** revokes the refresh token at the discovery `revocation_endpoint` (only accepted on `auth.openai.com`) and deletes the file. If OpenAI does not confirm, the UI says it was removed on this computer only.
- **Error messages** follow OpenAI's errors-and-recovery page:

  | Error | Meaning in Fidelis | Retried? |
  |---|---|---|
  | `subscription_sharing_usage_limit_exceeded` | Usage limit, with *Manage usage* (chatgpt.com/settings/usage) | No |
  | `subscription_sharing_user_not_eligible` | Not available for this account or workspace | No |
  | `subscription_sharing_invalid_user` | Sign in again | No |
  | `subscription_sharing_unsupported_capability` | The request has something the route does not support | No |
  | `subscription_sharing_usage_unavailable`, `subscription_sharing_user_unavailable` (HTTP 503) | Temporary | Twice (bounded) |

## 4. Selection and fallback

- **Default connection:** the provider plus sign-in chosen in *AI Settings → Provider and model*. It processes every request. Every QA run names it in the AI step, e.g. *Running AI-assisted checks (OpenAI · ChatGPT plan · gpt-…)*; so does the Fix with AI confirmation.
- **Fallback:** off by default; *Offer my OpenAI API key when the ChatGPT plan cannot be used*.
  - When the plan cannot be used (not signed in, expired, plan usage not allowed), Fidelis asks before the run or fix: "Use your OpenAI API key …? Requests made with the API key are billed to your OpenAI API account".
  - *Cancel* runs QA without AI. With fallback off, AI is skipped with the reason.
  - Fidelis never switches by itself. A usage limit during a run stops the AI step (no retry, no switch).
- **Independence:** an API key never needs an account, and an account never needs an API key. Both can be set up for one provider.

## 5. UI changes (`src/screens/ai/AiSettingsScreen.tsx`)

- **AI connections card:** one row per provider, showing:
  - the account state (connected with email, plan usage not allowed, expired, not connected, not offered);
  - the API key hint;
  - the model;
  - a *Default* badge;
  - *Continue with ChatGPT* / *Sign in again*, *Disconnect*, *Remove key* and *Set up*;
  - the reason when no account sign-in is offered.
- **Provider and model:**
  - a *Sign in with* switch (API key / ChatGPT account);
  - models from the plan's catalog (*Using ChatGPT plan · n models offered to your plan*);
  - an account box with *Manage usage*;
  - the fallback checkbox;
  - *Test ChatGPT connection*, which lists the models and uses no plan quota.
- **First plan sign-in:** shows "You're using your ChatGPT plan" with a *Got it* button, as OpenAI's UI guidelines ask.
- **Status and privacy cards:** show the sign-in and fallback.

## 6. QA engine integration

- **Rule-based checks:** unchanged. AI stays a separate step whose findings are marked as AI.
- **AI failures:** a failure, expiry or limit reports the AI step as *not run* with the reason. The other checks complete.
- **Translations:** change only through Fix with AI, after the user clicks.
- **Approval:** segment text goes only to the provider of the default connection while AI assistance is on. Switching to a paid method needs the user's confirmation.

## 7. MCP

Not implemented. MCP would let an AI client (ChatGPT, Claude) call Fidelis as a tool. It does not authenticate Fidelis to a model or pay for one, and the AI review does not need it. No use with a clear purpose was found.

## 8. Tests

| Suite | Result | New coverage |
|---|---|---|
| `npm test` (TypeScript) | 112/112 | `tests/aiAccount.test.ts`, 9 tests: plan models and Responses streaming; stream without `completed` or ending in `failed`; usage limit and not-eligible not retried, 503 bounded; account only, key only, both, neither, expired, plan usage not allowed; per-run switch to the key uses the key route and its model; providers without account sign-in explain why; the desktop host never shows it as working; the test stores no key; JWT redaction |
| `npm run plugin:test` (C#) | 50/50 | `ChatGptAccountTests.cs`, 8 tests: PKCE; authorize URLs (registration and returning); callback refusals; ID token checks (forged, other key, audience, issuer, nonce, expiry). Whole flow against a local server that answers like `auth.openai.com`: sign-in, encrypted storage, refresh with rotation, refused refresh → expired (not retried), sign-in again with the saved client, disconnect with revocation. Also: no plan usage → not used; account tokens only on the two documented routes; JWT redaction |
| UI harness (simulated Trados host, built plug-in UI) | 142/142 | CG1–CG16: connections list; sign-in and welcome; plan models; run on the plan (Responses, streamed, not stored); run label; expired with fallback off; fallback asked, declined, accepted (API key route); usage limit (1 request, no switch); disconnect; no key or prompt text in the log |
| `npm run plugin:build` | `release\Martell.sdlplugin` 0.16.0 | — |

**Not verified:**
- Sign in with ChatGPT against OpenAI with a real ChatGPT account. A plain request to the authorize URL gets HTTP 403 from OpenAI's bot protection, so only a browser sign-in in Trados can prove it.
- API-key AI with a funded key (open since 0.15.1).

## 9. Remaining blockers

- **Live sign-in test:** needs a ChatGPT Plus/Pro account, or a workspace whose admin allows Fidelis under *External access*: *AI Settings → Continue with ChatGPT* in Trados.
- **Eligibility:** if Fidelis is distributed as a paid product, OpenAI's interest form applies instead of the self-serve flow.
- **Anthropic and Google:** account sign-in stays unavailable until those providers document a third-party flow.
