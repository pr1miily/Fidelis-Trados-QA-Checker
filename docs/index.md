# Fidelis documentation

Fidelis is a quality-assurance plug-in for **Trados Studio 2024** (Studio18). It checks every bilingual file of a Trados project in one run, shows the findings segment by segment, lets the user correct translations with the tags protected, and optionally adds an AI review with the user's own provider credentials. The same user interface also runs as a browser preview on local test data, for development.

This folder is the authoritative reference for the product as implemented in version **0.20.2**. Every statement describes code that exists in this repository; anything not implemented is labelled as such.

## Who should read what

| You are… | Start with |
|---|---|
| An employee using Fidelis in Trados | [User manual](guides/user-manual.md), then [Troubleshooting](guides/troubleshooting.md) |
| IT installing or supporting it | [Installation](guides/installation.md), [Security and privacy](security/security-and-privacy.md), [Troubleshooting](guides/troubleshooting.md) |
| A developer or AI coding assistant taking over the code | [Architecture overview](architecture/overview.md), [Modules](architecture/modules.md), [Development setup](development/setup.md), [Extending the plug-in](development/extending-the-plugin.md) |
| Reviewing release readiness | [Product audit](audit/product-audit.md), [Release readiness](audit/release-readiness.md), [Defect register](audit/defect-register.md) |

A consolidated, navigable overview of the audit is in [`report.html`](report.html).

**PDF editions** (built by `npm run docs:pdf` into `docs/pdf/`): *Fidelis — Complete Application Documentation*, *Fidelis — User Manual*, *Fidelis — Technical & Developer Guide*, *Fidelis — Product Audit Report*, and *Fidelis — Complete Documentation Package.zip* with all four; *Fidelis — Legal, Privacy & Compliance Documentation*, built from [`legal/`](legal/README.md), the same source as the *About* section.

## Contents

**Architecture**
- [Overview](architecture/overview.md): purpose, technology stack, hosts, layers, lifecycle
- [System diagrams](architecture/system-diagrams.md): eight Mermaid diagrams of the real code paths (system, modules, startup, project sync, QA run, AI request, logging, edit and save)
- [Modules](architecture/modules.md): every folder and its responsibilities

**Features**
- [Feature inventory](features/feature-inventory.md): every feature with its status and how it was verified
- [Projects and files](features/projects.md)
- [Translation editor](features/translation-editor.md)
- [QA engine and rules](features/qa-engine.md): every rule, its logic, options, languages and tests
- [QA configuration](features/qa-configuration.md): profiles, scope, custom rules, ignore rules, project languages
- [QA results and review](features/qa-results.md)
- [Project resources](features/project-resources.md): translation memories, termbases, Trados batch tasks
- [Predictive QA and risk detection](features/predictive-qa.md): where problems are likely next (files, language pairs, categories, the latest delivery), by explained rules, with evidence, preventive actions, and predictions measured against the QA runs that followed
- [Delivery readiness and quality gates](features/delivery-readiness.md): whether a delivery and each file can go, against configurable, versioned quality gates, with recorded approvals, exceptions with reasons, revalidation when the evidence changes, and the Delivery Readiness Report
- [Translation quality analytics](features/quality-analytics.md): quality over the QA runs of a project (findings per 1,000 segments, trends between comparable periods, breakdowns, resolution time and rate, recurrence, hotspots), each figure with its findings, export
- [QA History and change detection](features/qa-history.md): runs compared finding by finding (new, recurring, changed, persisting, resolved), file changes, re-QA of the files that need it, retention
- [File selection and external files](features/external-files.md): what changed since a scan, and QA of files outside the project with its configuration
- [Termbase management](features/termbases.md): search and view termbases, edit and delete entries of local termbases, what is left to MultiTerm and why
- [AI integration](features/ai-integration.md): AI review and Fix with AI
- [Authentication](features/authentication.md): API keys and Sign in with ChatGPT
- [Reports](features/reports.md)
- [Diagnostics and logging](features/diagnostics.md)
- [UI reference](features/ui-reference.md): every screen, control and the design system

**Integrations**
- [Trados Studio SDK](integrations/trados-sdk.md)
- [AI providers](integrations/ai-providers.md)
- [GroupShare](integrations/groupshare.md)
- [MCP](integrations/mcp.md) (not implemented; evaluation only)

**Development**
- [Setup](development/setup.md)
- [Codebase reference](development/codebase-reference.md)
- [Data models](development/data-models.md)
- [Configuration reference](development/configuration.md)
- [Extending the plug-in](development/extending-the-plugin.md)
- [Build and packaging](development/build-and-packaging.md)
- [Live testing in Trados (MCP)](development/live-testing.md)
- [Performance](development/performance.md)

**Guides**
- [User manual](guides/user-manual.md)
- [Installation](guides/installation.md)
- [AI setup](guides/ai-setup.md)
- [Troubleshooting](guides/troubleshooting.md)

**Security, testing, audit**
- [Security and privacy](security/security-and-privacy.md)
- [Test strategy](testing/test-strategy.md), [Test results](testing/test-results.md), [Compatibility matrix](testing/compatibility-matrix.md), [Language compatibility](testing/language-compatibility.md)
- [Product audit](audit/product-audit.md), [Defect register](audit/defect-register.md), [Feature verification and traceability](audit/feature-verification.md), [Release readiness](audit/release-readiness.md)
- [Release notes](release-notes.md)

## Conventions used in these documents

- Paths are relative to the repository root unless stated otherwise.
- **Verified in Trados** means observed in a real Trados Studio 2024 (18.1.4.6694) session, with evidence from the plug-in's own diagnostic log. **Automated** means covered by a test in this repository. **Harness** means verified with the simulated Trados host (see [Test strategy](testing/test-strategy.md)). **Mocked** means tested against fake provider answers. **Unverified** means not observed working.
- Screenshots in [`images/`](images/) were captured from the real application in **demo mode**, which shows fictional data. They never show client content.
