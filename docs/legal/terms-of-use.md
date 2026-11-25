---
id: terms
order: 2
title: Terms of Use
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Terms of Use

## 1. Scope

These terms describe the conditions for using Fidelis, the open-source plug-in for Trados Studio 2024. They apply to everyone who installs or uses it, individually or within an organization (the *deploying organization*).

The right to use, copy, modify and distribute Fidelis is granted only by the licence of the source repository (the `LICENSE` file). Where these terms and the licence differ, the licence prevails. A deploying organization may add its own terms and policies for its users.

## 2. Intended use

Fidelis is intended to:

- check the translations of Trados Studio projects the user is authorized to work on;
- review, filter and report the findings;
- correct translations and segment statuses in those projects;
- run the Trados batch tasks *Update Main Translation Memories* and *Generate Target Translations* on those projects;
- use the optional AI features only as described in the *AI Usage & Data Processing Policy* and the *Acceptable Use Policy*.

Use must respect the instructions and contracts of the owners of the content, for example clients.

## 3. User responsibilities

Users should:

- work only on projects and content they are authorized to access;
- review every finding and every suggested or AI-generated correction before relying on it; Fidelis supports, and does not replace, professional review;
- save their work in Trados before running QA, because QA checks the saved files;
- test new versions and workflows on copies of projects, not on live projects;
- keep their Windows account secure, because Fidelis's stored credentials and data are protected by that account;
- report suspected security problems, data leaks or misuse to the deploying organization, and suspected vulnerabilities in the software privately to the maintainers (see the *Security Policy*).

## 4. Restrictions

Users must not:

- send content to an AI provider that the content owner or the deploying organization has not authorized;
- use personal API keys or personal accounts for an organization's or a client's content unless the organization has approved it;
- share or expose API keys, sign-in tokens or exported diagnostic data to people who are not authorized to see them;
- bypass Fidelis's safeguards (for example the AI content-approval prompt, the tag protection in the segment editor or the verification of edited files) when processing content they are responsible for protecting;
- redistribute Fidelis except as permitted by its licence;
- use Fidelis in breach of the Trados Studio licence, the AI providers' terms, the content owners' contracts or applicable laws.

## 5. Accounts and credentials

Fidelis has no user accounts of its own. Access to AI services uses either an API key or, for OpenAI, a ChatGPT sign-in.

- The owner of an API key or account is responsible for the provider's charges and for complying with the provider's terms. Within an organization, keys and accounts used for its work should belong to it or be approved by it.
- Credentials are stored for the current Windows user only. They should not be stored on shared computers or on computers that are not approved for the content concerned.
- When a user leaves a project or an organization, keys should be removed (*Remove key*) and ChatGPT sign-ins disconnected (*Disconnect*), and shared keys revoked at the provider.

## 6. Intellectual property

- **Fidelis software**: copyright and licensing are as stated in the source repository (the `LICENSE` file). These documents grant no additional rights.
- **Content**: translations, source texts, translation memories, termbases and project files remain the property of their owners as set out in the applicable contracts. Fidelis acquires no rights in them.
- **QA results and reports** are derived from the content and should be handled with the same confidentiality.
- **AI output**: rights in AI-generated corrections are governed by the provider's terms and the content owner's contract; AI output should be treated like any other translation suggestion.
- **Third-party components** are used under their own licences (see *Third-Party Licenses & Notices*). Trados, RWS, OpenAI, ChatGPT and the other product names are trademarks of their owners; Fidelis is not affiliated with or endorsed by them.

## 7. No service commitment

Fidelis is software, not a service: no availability, support or service level is promised. It depends on Trados Studio 2024, Windows, WebView2 and, for AI features, on third-party providers whose availability, pricing, models and terms can change at any time. Features can change or be removed in new versions.

## 8. No warranty and limitation of liability

Fidelis is provided **as is**, without warranty of any kind, as stated in its licence. To the extent permitted by applicable law, its authors and maintainers are not liable for errors, data loss, the cost of AI services or any other damage arising from its use. Users remain responsible for the quality of their deliverables (see *Disclaimer & Limitations*).

## 9. Stopping use

When a user stops using Fidelis, or leaves a project or an organization, they should:

1. remove stored API keys and disconnect ChatGPT sign-ins;
2. delete Fidelis's local data (*Settings → Data source → Reset app data*, *Settings → Diagnostics & Logs → Clear logs*, and the folders listed in the *Data Retention & Deletion Policy*);
3. return or delete reports and exports that contain someone else's content, as the content owner or the deploying organization directs;
4. uninstall the plug-in.

## 10. Changes and applicable law

These terms may be updated with new versions; the version and revision date show which version applies. These terms do not choose a governing law or a jurisdiction. Rights in the software are governed by its licence and applicable law; a deploying organization may set the governing law of its own internal rules.
