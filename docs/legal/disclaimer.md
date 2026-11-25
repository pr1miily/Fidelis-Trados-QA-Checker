---
id: disclaimer
order: 8
title: Disclaimer & Limitations
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Disclaimer & Limitations

## 1. Automated quality assurance has limits

Fidelis's rule-based checks are heuristics. They find many technical and formal problems (numbers, tags, placeholders, punctuation, spacing, terminology, consistency and others), but:

- they do not understand meaning, style, register or client preferences;
- they can report problems that are not errors (false positives) and miss errors (false negatives); accuracy was measured on test samples during the 0.18 audit, not on every language or content type;
- language rules cover the target markets listed in the documentation; other languages use general rules;
- the termbase check needs Trados Studio and uses its own matching to decide whether a term is used;
- checks that could not run (for example a termbase that could not be opened or an AI step that failed) are reported as *not run*; the absence of findings for such a check does not mean the check passed.

## 2. AI-assisted checks have additional limits

AI review and Fix with AI use third-party language models. Their output:

- can be wrong, incomplete or invented, even when stated with high confidence;
- can differ between runs and between models;
- depends on the provider's availability, quotas and current models, which can change without notice;
- has not yet been verified with a successful live AI review as of version 0.20.1 (the review is tested against simulated answers; in Trados, a live request to Google Gemini was answered through Fidelis on 2026-10-23, and an OpenAI request was answered that the account had no credit).

## 3. No guarantee of accuracy

Fidelis does not guarantee that a translation is accurate, complete, fit for purpose or free of errors, whether or not it reports findings. A run without findings means only that the enabled checks found nothing.

## 4. Human review is required

Every translation must be reviewed by a qualified linguist according to the quality requirements of the deploying organization and the content owner. Findings, suggested corrections and AI corrections are aids to that review. Corrections are written only when the user chooses to apply them, and the user is responsible for them.

## 5. Third-party services

AI providers, Trados Studio, GroupShare and Windows components are provided by third parties. Their availability, behaviour, pricing and terms are outside Fidelis's control. Interruptions or changes in those services can make some Fidelis features unavailable.

## 6. Supported software and compatibility

| Component | Supported |
|---|---|
| Trados Studio | 2024 (Studio18); the package accepts 18.0 to 18.9. Tested with 18.1.4.6694 only |
| Windows | 10 and 11; tested on Windows 11 |
| Projects | File-based Trados projects; Trados Live (cloud) projects are not supported |
| WebView2 | The runtime provided with Trados Studio 2024 / Windows |

Other versions and configurations may work but are not supported. Not yet verified in a real Trados session as of version 0.20.1: edits into documents open in the Trados Editor, the Trados batch tasks and *Sign in with ChatGPT*.

## 7. Responsibility for deliverables

The user and the project team remain responsible for validating translations, target files and translation memories before delivery, including after running the Trados batch tasks from Fidelis. Fidelis's reports describe the state of the files at the time of the QA run; later changes are not reflected until QA runs again.

## 8. Nature of these documents

This document and the other legal, privacy and compliance documents describe the software. They are not legal advice and do not state or imply compliance with any law, regulation, standard or certification. The warranty and liability terms of Fidelis are those of its licence. Organizations that deploy Fidelis are responsible for assessing their own legal and compliance obligations, and may replace these documents with their own approved policies for their users.
