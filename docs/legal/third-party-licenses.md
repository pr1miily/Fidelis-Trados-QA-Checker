---
id: licenses
order: 6
title: Third-Party Licenses & Notices
version: 0.6
revised: 2026-10-24
status: Project document — not legal advice
---
# Third-Party Licenses & Notices

## 1. Purpose

This document lists the third-party software that Fidelis 0.20.1 includes or depends on, with licence names, versions and the notices those licences require. Versions are those recorded in the project's lock file for the 0.20.1 build. Fidelis's own licence is stated in the source repository (the `LICENSE` file).

## 2. Components included in the Fidelis user interface

These libraries are compiled into the interface file `ui/app.js`, which is part of the Trados plug-in package.

| Component | Version | Licence | Copyright notice |
|---|---|---|---|
| React | 19.3.0 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| React DOM | 19.3.0 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| Scheduler (React dependency) | 0.28.0 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| Zustand | 5.0.15 | MIT | Copyright (c) 2019 Paul Henschel |
| Lucide React (icons) | 1.51.0 | ISC | Copyright (c) 2026 Lucide Icons and Contributors |
| TanStack React Virtual | 3.14.13 | MIT | Copyright (c) 2021-present Tanner Linsley |
| TanStack Virtual Core | 3.17.11 | MIT | Copyright (c) 2021-present Tanner Linsley |
| Marked (shows these legal documents in the interface) | 18.1.1 | MIT | Copyright (c) 2018+, MarkedJS; Copyright (c) 2011-2018, Christopher Jeffrey |

The MIT and ISC licences require that the copyright notice and permission notice be included in all copies or substantial portions of the software. The full licence texts are in section 6.

## 3. Platform software used but not redistributed

| Component | Provider | How Fidelis uses it | Licence considerations |
|---|---|---|---|
| Trados Studio 2024 and its SDK assemblies (Studio18, for example `Sdl.Desktop.IntegrationApi`, `Sdl.ProjectAutomation.FileBased`, `Sdl.FileTypeSupport.Framework.Core`, `Sdl.Terminology.TerminologyProvider.Core`) | RWS | Referenced from the Trados installation at build and run time; not included in the Fidelis package | Use is governed by the user's Trados Studio licence and RWS's developer and plug-in terms. Organizations that build, distribute or use the plug-in should confirm that this complies with them. Fidelis is not an RWS product and is not distributed through the RWS AppStore. |
| Microsoft Edge WebView2 (runtime and the `Microsoft.Web.WebView2` assemblies) | Microsoft | The copy installed with Trados Studio / Windows | Governed by Microsoft's WebView2 Runtime and SDK licence terms. |
| .NET Framework 4.8 | Microsoft | Runtime of the plug-in | Part of Windows; Microsoft licence terms. |

## 4. Build-time tools (not distributed)

These tools are used to build, test or document Fidelis and are not part of the plug-in package.

| Tool | Version | Licence |
|---|---|---|
| Sdl.Core.PluginFramework.Build (NuGet, creates the `.sdlplugin` package) | 18.0.1 | No licence is stated in the package metadata (authors: SDL; "Copyright 2024"); covered by RWS's developer terms, which anyone who builds or distributes the package should review |
| Microsoft.NETFramework.ReferenceAssemblies (NuGet) | 1.0.3 | MIT (per the licence URL in the package metadata) |
| Vite | 8.3.5 | MIT |
| Rolldown | 1.2.15 | MIT |
| @vitejs/plugin-react | 6.1.1 | MIT |
| TypeScript | 7.0.2 | Apache-2.0 |
| Mermaid (documentation diagrams) | 12.2.0 | MIT |
| PDF.js `pdfjs-dist` (documentation page numbers) | 6.4.299 | Apache-2.0 |

## 5. AI provider services

AI providers are online services, not software components of Fidelis. Their use is governed by each provider's terms, which the account owner accepts:

| Provider | Terms |
|---|---|
| OpenAI | <https://openai.com/policies/> |
| Google Gemini API | <https://ai.google.dev/gemini-api/terms> |
| Anthropic | <https://www.anthropic.com/legal/commercial-terms> |
| xAI | <https://x.ai/legal> |
| Alibaba Cloud Model Studio | <https://www.alibabacloud.com/help/en/model-studio/> |
| DeepSeek | <https://platform.deepseek.com/> (Open Platform Terms of Service and Privacy Policy) |
| Moonshot Kimi | <https://platform.kimi.ai/docs/agreement/userprivacy> |
| Microsoft Azure OpenAI | <https://learn.microsoft.com/azure/ai-foundry/responsible-ai/openai/data-privacy> |

## 6. Licence texts

### MIT License

Copyright (c) as listed for each component above.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

### Other licences

Official texts: MIT <https://opensource.org/license/mit>, ISC <https://opensource.org/license/isc-license-txt>, Apache-2.0 <https://www.apache.org/licenses/LICENSE-2.0>, BSD-2-Clause <https://opensource.org/license/bsd-2-clause>. Each component's own licence file is in its package in the source repository's `node_modules` folder after `npm install`.

## 7. Trademarks

Trados, Trados Studio, GroupShare and RWS are trademarks of RWS. OpenAI and ChatGPT are trademarks of OpenAI. Gemini and Google are trademarks of Google LLC. Claude and Anthropic are trademarks of Anthropic. Grok and xAI, Qwen and Alibaba Cloud, DeepSeek, Kimi and Moonshot AI, Microsoft, Azure, Windows, WebView2 and Edge are trademarks of their respective owners. Their use in Fidelis identifies compatibility only and does not imply affiliation or endorsement.
