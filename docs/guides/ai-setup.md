# AI setup

AI is optional. Set it up only if your organization and the owners of the content (for example your clients) allow sending segment text to the provider you choose. Requests are billed by the provider to your API account, or count against your ChatGPT plan.

## Before you start

- Get an API key from your provider's console (or, for OpenAI, a ChatGPT plan that allows plan usage, see below).
- AI needs the Trados plug-in. The browser preview cannot send AI requests.
- Test on a **copy** of a project with non-confidential content.

## Set up a provider with an API key

1. Open **AI Settings** (`Ctrl+8`).
2. In **AI assistance**, choose the **Provider**.
3. If shown, choose the **Region** (xAI, Qwen, Kimi) or type the **Endpoint URL** (Azure OpenAI, custom). For Qwen, the **Workspace ID** is optional.
4. Paste the **API key** and click **Save**. The field shows only a hint such as `sk-…1234` afterwards. The key is stored encrypted for your Windows account.
5. Click **Test connection**. Fidelis asks the provider which models your key can use. No translation is sent and no inference is billed.
6. Choose a **Model** from the list. Set **Reasoning** if the provider offers it (leave *Model default* if unsure).
7. Click **Set as default** if you set up more than one provider.
8. Switch **Enable AI assistance** on and **Save**.

## Sign in with ChatGPT (OpenAI)

Uses your ChatGPT plan instead of an API key. Available inside Trados only.

1. *AI Settings → Provider: OpenAI → Sign in with: ChatGPT account*.
2. Click **Continue with ChatGPT**. Your browser opens OpenAI's sign-in page.
3. Sign in and allow access. The browser then shows a page from `127.0.0.1` saying you can return to Trados.
4. Fidelis shows your account and whether your plan allows plan usage.

If nothing happens after you signed in, click **Cancel** in Fidelis and see [Troubleshooting](troubleshooting.md#chatgpt-sign-in-does-not-finish). Plan usage is decided by OpenAI and, for Business, Enterprise and Edu, by your workspace admin.

**Known issue (0.18.0):** sign-in with a real ChatGPT account has not yet been confirmed to work; two attempts during testing timed out. Use an API key if you depend on AI.

## Decide what is sent

In **Data sent to the provider**:

| Setting | Recommended | Effect |
|---|---|---|
| Segments to review | *Flagged only* (default) | Only segments that already have a rule-based finding are sent: fewer tokens, less content shared |
| Include neighbouring segments as context | on (default) | The previous and next translation are sent with each segment |
| Segments per request | 25 (default) | Larger batches use fewer requests but longer answers |

In **Usage limits**: time limit per request (300 s), segments per run (2,000), requests per minute (60), monthly token budget (2,000,000), and whether to skip AI checks when a limit is reached.

In the QA profile (*QA Configuration → AI-assisted checks*), choose which AI checks run.

## First AI run

1. Run QA (`F5`). Before the first request, Fidelis asks whether segment text may be sent to this provider. Answer according to your policy. The answer is remembered per provider; withdraw it with **Withdraw text sharing**.
2. The run shows *Running AI-assisted checks (provider · method · model)*.
3. AI findings appear with an **AI** badge, an explanation and a confidence.
4. **Fix with AI** in the details writes a corrected translation and offers **Undo**.

## Remove AI

- *Remove key* deletes a stored key; *Disconnect* signs out of ChatGPT and revokes the sign-in at OpenAI.
- Switch **Enable AI assistance** off to stop all AI requests.

Details: [AI integration](../features/ai-integration.md), [AI providers](../integrations/ai-providers.md), [Authentication](../features/authentication.md).
