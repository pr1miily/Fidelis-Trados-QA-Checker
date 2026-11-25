---
id: control
order: 0
title: Document control
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Document control

This folder is the single source of Fidelis's legal, privacy and compliance documents. The *About* section of the plug-in shows these files, and `npm run docs:pdf` builds *Fidelis — Legal, Privacy & Compliance Documentation.pdf* from them. Edit only these files; the plug-in and the PDF follow at the next build.

## Nature of these documents

Fidelis is open-source software. These documents describe **how the software handles data, credentials, AI services and files**, and set out the project's expectations for responsible use. They:

- are written from the audited behaviour of the software;
- are **not legal advice**;
- do **not** state or imply that Fidelis, its maintainers or any organization using it complies with any particular law, regulation, standard or certification, in any country;
- do not create a contract. The rights to use, copy, modify and distribute the software are set out only in the licence of the source repository (the `LICENSE` file).

## Two kinds of obligations

| | Covered here | Who is responsible |
|---|---|---|
| **The software** | What Fidelis reads, stores, sends and deletes; its security controls; its third-party components; its limits | The Fidelis project, through these documents and the source code |
| **A deployment** | Whether and how Fidelis may be used on given content: legal basis for processing personal information, client contracts and confidentiality, approval of AI providers, retention periods, incident response and notification, records and assessments required by applicable laws | **The organization that deploys Fidelis** (a company, a team or an individual using it for their work) |

The Fidelis project has no access to any installation: it receives no data, operates no service and does not act on behalf of the people or organizations that use the software. **Each organization that deploys Fidelis is responsible for assessing its own legal, contractual, privacy and compliance obligations under applicable laws and regulations**, and for adopting its own policies where needed. These documents can serve as a starting point; an organization's own approved policies take precedence for its users.

## Documents

| No. | Document | Version | Revised |
|---|---|---|---|
| 1 | Privacy Policy | 0.6 | 2026-10-24 |
| 2 | Terms of Use | 0.6 | 2026-10-24 |
| 3 | AI Usage & Data Processing Policy | 0.6 | 2026-10-24 |
| 4 | Data Retention & Deletion Policy | 0.6 | 2026-10-24 |
| 5 | Security Policy | 0.6 | 2026-10-24 |
| 6 | Third-Party Licenses & Notices | 0.6 | 2026-10-24 |
| 7 | Acceptable Use Policy | 0.6 | 2026-10-24 |
| 8 | Disclaimer & Limitations | 0.6 | 2026-10-24 |

## Matters each deploying organization decides

| No. | Matter | Documents |
|---|---|---|
| 1 | Who is responsible for its use of Fidelis, and the contacts for privacy requests, security incidents and users' questions | 1, 4, 5 |
| 2 | The legal basis and transparency obligations for processing personal information in translation content and about its own users, under applicable privacy laws | 1 |
| 3 | Which AI providers, accounts and agreements (for example data processing agreements) are approved, for which clients and content types, and whether content may be processed by providers in other countries | 1, 3, 7 |
| 4 | Client authorization and confidentiality requirements for each project | 2, 3, 7 |
| 5 | Retention periods for edit backups, QA run history, logs and reports, and the deletion procedure when a project closes or a user leaves | 4 |
| 6 | Incident response, including whether clients, affected individuals or authorities must be notified under applicable laws or contracts | 1, 5 |
| 7 | Whether any assessment, record or registration is required by applicable data protection requirements for this use | 1 |
| 8 | Internal rules for users and the consequences of misuse | 2, 7 |
| 9 | Review of the licences and terms that apply to its use and any redistribution: the Fidelis licence, the Trados Studio licence and RWS developer terms, the AI providers' terms | 2, 6 |

## How the documents were prepared

1. The application's behaviour was audited first: every place where Fidelis reads, stores, sends or deletes data, from the source code and the product audits (`docs/audit/`, `docs/security/security-and-privacy.md`).
2. Statements about AI providers were checked against each provider's official documentation on 2026-10-19. Provider terms change; the provider's current terms always prevail over the summaries here.
3. Implemented features are described as such. Features that do not exist are stated as not provided.
4. No organization, contact, certification or compliance status is claimed.

## Revision history

| Version | Date | Author | Change |
|---|---|---|---|
| 0.1 | 2026-10-19 | Fidelis development, from the 0.18.0 audit | First drafts of the eight documents |
| 0.2 | 2026-10-21 | Fidelis development | The optional desktop app was removed from the product (0.19.6): its storage, security and licence notes deleted from documents 1, 2, 4, 5, 6 and 8 |
| 0.3 | 2026-10-22 | Fidelis development, from the 0.19.9 audit | Scope brought to 0.19.9 in documents 1, 5, 6 and 8; the opt-in DevTools port for testing (0.19.7) described in document 5; build-tool versions updated in document 6 |
| 0.4 | 2026-10-23 | Fidelis development, from the 0.20.0 audit | Scope brought to 0.20.0 in documents 1, 5, 6 and 8; translation memory matches (user names and dates of translation units, matches quoted in findings) in document 1; AI requests do not follow redirects (document 5) |
| 0.5 | 2026-10-23 | Fidelis development, from the 0.20.1 audit | Scope brought to 0.20.1 in documents 1, 5, 6 and 8; no change of data handling (a re-check after an edit searches the edited segments in the same TMs and termbases as a QA run) |
| 0.6 | 2026-10-24 | Fidelis development, for open-source release | All documents rewritten to be jurisdiction-neutral: country-specific legal references removed; no compliance with any law, regulation or certification claimed; the software's behaviour separated from the obligations of organizations that deploy it (references to a single employer replaced by *the deploying organization*); terms written for one employer's staff generalized; the status *Draft — Pending Legal/Compliance Approval* replaced by *Project document — not legal advice* |
