---
title: Optional AI review
summary: Add an AI layer that looks at meaning, explains findings and suggests corrections, only if your organization allows it.
related: explain-findings, choose-checks, run-qa, trouble-editing
keywords: AI, artificial intelligence, AI settings, provider, API key, OpenAI, ChatGPT, Anthropic, Claude, mistranslation, omissions, fix with AI, suggest corrections, test connection, data sharing, privacy
---

## What is this feature?

Fidelis' rule-based checks are precise and repeatable, but they cannot read meaning. The optional **AI review** adds a second layer that looks for problems such as mistranslations, omissions and additions, wrong terms in context, or a negation that flipped the meaning.

AI findings are labelled **AI**, with the model's name and a **confidence**, so a linguist can verify them. The AI never changes a translation unless you click **Fix with AI**.

> [!WARNING]
> The AI review sends segment text to an outside AI provider. Use it **only if your organization and the content owner (for example your client) allow it**. Fidelis asks you to confirm before the first request to each provider.

## When should I use it?

- On content where meaning errors are costly and sharing the text with an AI provider is allowed.
- To get a second opinion and correction ideas for difficult findings.

## Before you begin

- Fidelis runs inside Trados Studio (the browser preview cannot send AI requests).
- You have an API key from the AI provider, or, for OpenAI, a ChatGPT plan that allows it.
- You know your organization's policy on AI and client content.

## How to use it

1. Open **AI Settings** (<kbd>Ctrl</kbd>+<kbd>8</kbd>).
2. In **AI assistance**, choose the **Provider** (2).
3. Paste the **API key** (3) and save it. It is stored encrypted for your Windows account and is never shown again.
4. Click **Test connection** (4). Fidelis asks the provider which models you can use; no translation is sent.
5. Choose a **Model**.
6. Switch on **Enable AI assistance** (1).

![AI Settings: Enable AI assistance (1), Provider (2), API key (3) and Test connection (4).](media/ai-settings.png "AI Settings with AI switched off, as it is by default.")

7. In **Data sent to the provider**, choose **Segments to review**: *Only segments flagged by rules* (fewer texts sent) or *All segments in scope*.
8. In **QA Configuration → AI-assisted checks**, choose which AI checks run.
9. Run a check (<kbd>F5</kbd>). Before the first request, confirm that segment text may be sent to this provider.

## What should I expect?

- The check has an extra step, *Running AI-assisted checks*.
- AI findings carry an **AI** badge, an explanation and a confidence.
- **Fix with AI** in a finding's details writes a corrected translation (tags unchanged) and offers **Undo**.
- **Suggest corrections** (in *AI suggestions*) says whether the finding is likely a real error here, and offers up to three alternatives with a reason and a confidence. **Use in editor** puts one into **Edit translation**; nothing is saved until you save the edit.
- **Usage limits** (segments per check, monthly token budget, requests per minute, time limit) keep costs under control. When a limit is reached, the AI step can be skipped while the rule-based checks still complete.

## What should I do next?

Treat AI findings as suggestions to verify, not as errors. Review them like any other finding: see [Reviewing QA findings](review-findings).

## Turning it off

Switch off **Enable AI assistance** to stop all AI requests. **Remove key** deletes a stored key; for a ChatGPT sign-in, **Disconnect**.

## Common mistakes

| Message | Meaning and solution |
|---|---|
| *Key rejected* | Wrong key, or a key for another region. Paste it again and check the region. |
| *No credit or quota left* | Add credit in the provider's billing settings. |
| *Rate limited* | Lower *Max requests per minute* or *Segments per request*. |
| *The AI provider did not answer within N s* | Raise *Time limit per request*, or lower *Segments per request*. |
| AI-assisted checks are skipped | **Enable AI assistance** is off, or no AI check is on in the QA profile. |
