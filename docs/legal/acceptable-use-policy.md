---
id: acceptable-use
order: 7
title: Acceptable Use Policy
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Acceptable Use Policy

## 1. Purpose

This policy sets out how Fidelis should and should not be used, with particular attention to confidential translations and external AI services. It applies to everyone who installs or uses Fidelis QA. Deploying organizations can adopt it as part of their own policies; where their rules are stricter, they prevail.

## 2. Authorized use

Fidelis is intended for:

- quality assurance of translation projects the user is assigned to in Trados Studio;
- reviewing findings, correcting translations and segment statuses, and running the *Update Main Translation Memories* and *Generate Target Translations* tasks on those projects;
- producing QA reports for the project team and, where the content owner's contract allows, for the content owner;
- optional AI review and Fix with AI, under the conditions in section 4.

Within an organization, install it only on computers the organization approves for the content concerned.

## 3. Handling of confidential translations

Treat all source texts, translations, translation memories, termbases, comments, reports and backups handled with Fidelis as **confidential information of their owners**. Users must:

- keep project files, Fidelis backups, QA reports and exports only in locations approved for that content;
- share QA reports only with people who are authorized to see the project;
- choose report contents deliberately: the default report includes source and translation text; leave it out when the recipient does not need it;
- delete Fidelis's local data for a project when the applicable retention rules require it (see the *Data Retention & Deletion Policy*);
- not take screenshots of the content for purposes other than the project.

## 4. Use of AI and external services

AI features may be used only when **all** of the following are true:

1. the provider is approved by the deploying organization for the client and content type;
2. the content owner allows its content to be processed by that AI service;
3. the API key or account is owned or approved by the deploying organization;
4. the content contains no information classed as restricted by the organization or the content owner, such as sensitive personal information, unless explicitly approved.

When Fidelis asks whether segment text may be sent to a provider, the user must answer according to these conditions, not for convenience. If in doubt, answer *no* and ask the person responsible for the project.

## 5. Prohibited activities

Users must not:

- send content to unapproved AI providers, personal accounts, free or trial tiers whose terms allow the provider to use the content (for example the unpaid Gemini API), or to providers the deploying organization has excluded;
- use AI output without human verification, or present AI output as reviewed when it was not;
- use Fidelis or AI services to process content for purposes unrelated to the project, to build datasets, or to train other models;
- share API keys, sign-in tokens or exported credentials, or use another person's;
- disable or work around Fidelis's safeguards (content approval, tag protection, edit verification, read-only QA);
- run Fidelis on live projects to test new versions or settings; use copies;
- use builds of unknown origin; within an organization, use only the builds it approves;
- use Fidelis in violation of the Trados Studio licence, the content owners' contracts, AI provider terms or applicable laws.

## 6. Relationship with organization policies

Use of Fidelis within an organization is subject to its IT, information security, data protection and acceptable use policies. Where those policies are stricter than this document, they prevail.

## 7. User responsibilities

Each user is responsible for:

- the correctness of the translations they deliver, whatever Fidelis or an AI service suggested;
- keeping their Windows account and computer secure;
- removing keys, disconnecting sign-ins and deleting local data when they leave a project or an organization;
- reporting incidents and suspected misuse promptly to the deploying organization, and suspected vulnerabilities in the software privately to the maintainers (see the *Security Policy*).

## 8. Consequences of misuse

Consequences of misuse, such as withdrawal of access to Fidelis or AI services, are determined by the deploying organization's policies, contracts and applicable laws. The Fidelis project does not set or enforce any sanction.
