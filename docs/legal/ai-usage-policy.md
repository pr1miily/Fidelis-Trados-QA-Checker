---
id: ai
order: 3
title: AI Usage & Data Processing Policy
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# AI Usage & Data Processing Policy

## 1. Purpose

Fidelis can send translation segments to an external AI service for a meaning review (*AI review*) and for corrected translations (*Fix with AI*). This policy states what is sent, to whom, under which conditions, and who is responsible for it. AI features are **off by default** and are never required for quality assurance.

## 2. Supported providers and authentication methods

| Provider | Authentication | Where requests go |
|---|---|---|
| OpenAI | API key, or *Sign in with ChatGPT* (Trados plug-in only) | `api.openai.com` |
| Google Gemini | API key | `generativelanguage.googleapis.com` |
| Anthropic Claude | API key | `api.anthropic.com` |
| xAI Grok | API key | `api.x.ai` or `us.api.x.ai` |
| Alibaba Qwen (Model Studio) | API key | Singapore, US (Virginia), Hong Kong or Beijing endpoint, or a workspace domain in those regions |
| DeepSeek | API key | `api.deepseek.com` |
| Moonshot Kimi | API key | `api.moonshot.ai` (international) or `api.moonshot.cn` (China) |
| Azure OpenAI | API key | the account owner's own Azure resource endpoint |
| Custom OpenAI-compatible endpoint | API key | the endpoint entered by the user |

Fidelis sends a key only to the official addresses of the provider it belongs to (for Azure and custom endpoints, to the address saved with the key). No provider other than OpenAI offers an account sign-in that Fidelis supports. The Fidelis project has no contract with any provider; the contract is between the provider and the account owner.

**Status of verification:** all providers are tested against simulated answers built from their documentation. None has yet been verified with a successful live review (see the product audit). *Sign in with ChatGPT* has not yet been confirmed with a real account.

## 3. Content transmitted

**AI review (during a QA run).** For each segment in a batch (25 by default):

- a sequence number, the **source text** and the **translation**, with inline tags written as text (for example `<p1>` or `{0}`);
- if *Include neighbouring segments as context* is on (the default), the **previous and next translation**;
- once per request: the source and target language codes and the names and descriptions of the enabled AI checks.

By default only segments that already have a rule-based finding are sent (*Segments to review: flagged only*). The user can change this to all segments in the QA scope.

**Fix with AI.** For the selected segment: the source text, the translation with its tags (as their own markup, such as `<b>` or `{0}`, or as numbered markers where that would be ambiguous), a legend of those markers (which can include formatting markup and placeholder text), and the text of the segment's findings, including any suggested correction.

**Not sent:** file names and paths, project names, customer names, translation-memory or termbase content, user names, reviewer notes, the diagnostic log. The provider does receive the credential used, the computer's public IP address and request metadata, as for any web request.

## 4. Authorization and confidentiality

1. **Approval by the deploying organization.** A provider should be used for an organization's or a client's content only after the deploying organization has approved it for that purpose and has whatever agreement with it applicable data protection requirements and contracts call for (for example a data processing agreement). Each deploying organization keeps its own list of approved providers.
2. **Client authorization.** Users must check that the client allows its content to be processed by AI services, and by that provider in particular. If the client contract is silent or unclear, the content must not be sent until the person responsible in the deploying organization confirms.
3. **Per-provider approval in Fidelis.** Before the first request to a provider, Fidelis asks the user to confirm that segment text may be sent to it under the deploying organization's and the content owner's policies. The answer is stored per provider and per Windows user and can be withdrawn (*Withdraw text sharing*). This prompt records the user's confirmation; it does not replace the organization's approval or the content owner's authorization.
4. **Restricted content.** Content that is marked confidential beyond normal client confidentiality, or that contains sensitive personal information (for example health, financial account or government identification data), must not be sent to AI services unless the deploying organization has explicitly approved it.
5. **Minimization.** Keep *Segments to review* on *flagged only* unless a wider review is needed.

## 5. Accuracy limits and human verification

AI output can be wrong, incomplete or invented. Fidelis treats it accordingly:

- AI findings are labelled *AI*, carry the provider and model that produced them and a confidence score, and are suggestions only.
- An AI correction is written to a file only when the user clicks *Fix with AI*, and only if every tag is unchanged; *Undo* restores the previous text and status.
- If the provider fails or refuses a request, the AI checks are reported as *not run*, never as passed.

Every AI finding and correction must be verified by a qualified linguist before delivery. AI review does not replace the rule-based checks or human review.

## 6. Provider data handling, retention and training

The table summarizes each provider's official documentation **as checked on 2026-10-19**. It is not legal advice; the provider's current terms and the account owner's contract prevail.

| Provider | Use for training | Retention | Location and other notes | Source |
|---|---|---|---|---|
| OpenAI API (API key) | Not used to train or improve models unless the customer opts in | Abuse-monitoring logs up to 30 days; zero data retention only for approved customers | Data residency by arrangement with OpenAI. Fidelis's requests are not stored as application state | developers.openai.com/api/docs/guides/your-data |
| OpenAI, Sign in with ChatGPT | Not documented for plan usage | Not documented | OpenAI's page says the permission does not give the app access to the user's ChatGPT conversations. Which ChatGPT data controls or plan terms apply is **not stated and must be verified** before use with client content | developers.openai.com/siwc/token-sharing-open-source |
| Anthropic API | The commercial terms state that Anthropic may not train models on customer content | Deleted within 30 days; longer for usage-policy flags (up to 2 years), feedback (5 years) or by agreement (zero data retention) | Commercial Terms effective 2025-06-17 | anthropic.com/legal/commercial-terms; privacy.claude.com |
| Google Gemini API, **paid** (billing-enabled) | Not used to improve Google's products | Logged for a limited period to detect policy violations | May be stored or cached in any country where Google has facilities | ai.google.dev/gemini-api/terms (updated 2026-04-28) |
| Google Gemini API, **unpaid** | Used to improve Google's products; human reviewers may read content | Not specified | Google instructs users not to submit sensitive, confidential or personal information. **Not suitable for confidential or personal content** | same |
| Azure OpenAI | Not used to train models; not available to OpenAI | Abuse-monitoring data store with possible human review, unless the customer is approved for modified abuse monitoring | Processed in the resource's geography unless a Global or Data Zone deployment is used | learn.microsoft.com (Azure AI Foundry data privacy, 2026-05-18) |
| xAI API | Not used for training without explicit permission | Requests and responses stored for 30 days for abuse audits, then deleted; zero data retention for enterprise customers | | docs.x.ai (API security FAQ) |
| Alibaba Qwen (Model Studio) | Alibaba Cloud states it does not use customer data for model training | Retention period not found in the official documentation | Region depends on the endpoint chosen; Beijing is in mainland China | alibabacloud.com/help/en/model-studio (FAQ) |
| DeepSeek | The privacy policy states that user input is used to train models, with an opt-out by e-mail; whether this applies to API input is unclear | Kept while the account exists | Data stored in the People's Republic of China; API terms governed by PRC law. **Use with confidential content only after a documented assessment by the deploying organization** | DeepSeek Open Platform Terms (effective 2026-04-29); DeepSeek Privacy Policy (2026-02-10) |
| Moonshot Kimi | The platform privacy policy states that user content may be used to improve services, including training; no opt-out described | Kept as long as needed for the services | Operated by Moonshot AI Pte. Ltd. (Singapore); stored in Singapore with possible transfers abroad. **Use with confidential content only after a documented assessment by the deploying organization** | platform.kimi.ai/docs/agreement/userprivacy (2025-04-30) |
| Custom endpoint | Depends on the operator | Depends on the operator | Use only endpoints operated or approved by the deploying organization | — |

Providers may process and store content in countries other than the user's. Whether this is permitted is for the deploying organization to assess under applicable data protection requirements and its contracts (see the *Privacy Policy*, section 11).

## 7. API usage, billing and quotas

- Every AI request is billed by the provider to the account that owns the key, or counts against the ChatGPT plan of the signed-in account. Fidelis does not pay for, resell or mark up AI usage.
- Fidelis shows tokens and requests used this month (counted on the user's computer only, not a billing record) and applies the limits set in *AI Settings*: time limit per request (300 s), segments per run (2,000), requests per minute (60) and monthly token budget (2,000,000) by default.
- The account owner is responsible for the provider's charges, quotas, rate limits and terms, including restrictions on the type of application (for example OpenAI's *Sign in with ChatGPT* is documented for open-source and locally hosted apps).
- Rate limits and temporary failures are retried twice; a rejected key or an exhausted balance is not retried.

## 8. Logging of AI activity

The diagnostic log records that an AI request failed, was rate limited or timed out, with the provider, host, HTTP status and timing. It never records the content sent or received, keys or tokens.

## 9. Responsibilities

| Role | Responsibility |
|---|---|
| Deploying organization | Approve providers and agreements; decide which clients and content may use AI; manage its keys and accounts; monitor costs |
| Person responsible for the project | Confirm the content owner's authorization for AI use on each project |
| User | Use only approved providers and accounts; answer the content-approval prompt truthfully; verify every AI output; report incidents |
