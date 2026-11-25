---
title: Glossary
summary: The words used in Fidelis and in this guide, explained in plain language.
related: faq, welcome, main-sections
keywords: glossary, definitions, terms, meaning, what does it mean, vocabulary
---

## A–D

| Term | Meaning |
|---|---|
| **AI finding** | A possible problem found by the optional AI review. Marked **AI**, with a confidence. A suggestion to verify, not a certainty. |
| **Bilingual file (SDLXLIFF)** | The file Trados translates in. It holds the source text and its translation, segment by segment. Fidelis checks these files. |
| **Category** | A group of related checks, such as *Numbers*, *Spacing* or *Terminology*. |
| **Check** | One rule Fidelis applies, for example *Changed numbers* or *Double spaces*. |
| **Delivery** | One round of translated files sent or received. In Fidelis, each QA check of the project counts as a delivery for comparisons. |
| **Delivery readiness** | Whether a delivery can go to the client, decided from quality gates and a reviewer's approval. See [Delivery readiness](readiness). |

## E–P

| Term | Meaning |
|---|---|
| **Error / Warning / Info** | The three severities. *Error*: almost certainly wrong. *Warning*: probably wrong. *Info*: worth knowing. |
| **Exception** | A failed quality gate that a reviewer accepted, with a reason. It still counts as failed. |
| **False positive** | A finding that is not actually an error. Marking it so makes later checks ignore it while the segment stays the same. |
| **Finding (issue)** | One problem found by one check in one segment. |
| **Ignore rule** | A rule that hides a check's findings in future checks, for one segment, one text, one file or the whole project. |
| **Persisting / Recurring / Resolved** | In QA History: still there / back after being fixed / fixed. |
| **Profile (QA profile)** | A saved set of checks with their settings and severities. |

## Q–Z

| Term | Meaning |
|---|---|
| **QA (quality assurance)** | Checking translations for errors before they are delivered. |
| **QA check (QA run)** | One pass of Fidelis over the files of a project. Each check is kept in the history. |
| **QA indicator** | The share of segments without findings. A QA result, not a translation quality score. |
| **Quality gate** | A rule a delivery must meet, such as *no open errors*. Mandatory gates block the delivery; warning-only gates do not. |
| **Risk assessment** | Fidelis' prediction of where problems are likely next (*Critical*, *High*, *Moderate*, *Low*, *Insufficient data*), from the QA history. Not a finding. See [Predicting risks](risk). |
| **Scope** | Which segments a check looks at, for example only translated and approved segments. |
| **Segment** | One unit of translation, usually a sentence, as Trados splits the text. |
| **Segment status** | The Trados confirmation status of a segment: *Draft*, *Translated*, *Translation approved*, *Signed off*… |
| **Severity** | How serious a finding is: *Error*, *Warning* or *Info*. |
| **Source / Target (translation)** | The original text / the translated text. *en-US → fr-FR* means from American English to French. |
| **TB (termbase)** | A dictionary of approved and forbidden terms for a client or subject. See [Checking terminology](terminology). |
| **TM (translation memory)** | A database of previous translations, used to translate the same text the same way. See [Finding inconsistent translations](consistency). |
| **TM match** | A previous translation from the TM. *100%* (exact) means the same source text; lower percentages mean similar text. |
