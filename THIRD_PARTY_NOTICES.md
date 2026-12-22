# Third-Party Notices / 第三方开源声明

This repository contains original code by RHinvacation as well as modified portions of open-source projects and dependency declarations. The MIT + NO CLAUDE License (MITNC-1.0, SPDX: `LicenseRef-MITNC-1.0`) in [LICENSE](LICENSE) applies to the original code by RHinvacation in this repository. It is source-available, not an OSI-approved open-source license, and excludes Anthropic, PBC and its Affiliates as defined therein. Third-party components, upstream code and modified copies identified below remain under their respective licenses; MITNC-1.0 does not alter those licenses.

本仓库包含 RHinvacation 的自研代码，以及对部分开源项目的修改副本与依赖。根目录 [LICENSE](LICENSE) 的 MIT + NO CLAUDE License (MITNC-1.0，SPDX：`LicenseRef-MITNC-1.0`) 适用于本仓库中 RHinvacation 的自研代码。该许可为 source-available，并非 OSI 认可的开源许可，并按其中定义排除 Anthropic, PBC 及其关联方。第三方组件、上游代码及下文列出的修改副本仍适用各自原有许可，MITNC-1.0 不改变这些许可。

## 1. DeepSeek Harness and DeepSeek packages

- **deepseek-ai/deepseek-harness** — MIT License, Copyright (c) DeepSeek. Upstream: https://github.com/deepseek-ai/deepseek-harness
- Official npm packages used or adapted by this project have per-package licenses. At the time of this archive the following packages declared:
  - `@deepseek-ai/dsh-cua-windows` — MIT
  - `@deepseek-ai/dsh-plugin-manager` — MIT
  - `@deepseek-ai/dsh-client-ui-connectors` — MIT
  - `@deepseek-ai/dsh-schedule` — BSD-3-Clause
  - `@deepseek-ai/dsh-base` — BSD-3-Clause
  - `@deepseek-ai/dsh-web-app` — BSD-3-Clause

Package versions installed in a particular deployment can differ; review the `license` field and `LICENSE` file shipped with the exact upstream version you use.

### Adapted / patched upstream files in this repository

The following files are modified copies or adaptations of the corresponding DeepSeek packages and are distributed under the upstream license (MIT or BSD-3-Clause as applicable):

- `dsh-governance/plugin-manager.index.js` — based on `@deepseek-ai/dsh-plugin-manager`
- `dsh-governance/schedule.index.js` — based on `@deepseek-ai/dsh-schedule`
- `dsh-governance/connectors.index.js` — based on `@deepseek-ai/dsh-client-ui-connectors`
- `remote-cua/provider/dsh-cua-remote/` — based on `@deepseek-ai/dsh-cua-windows` provider
- `remote-cua/provider/dsh-cua-linux/` — provider adaptation using DeepSeek CUA runtime interfaces
- `server/dsh-overrides/rc3-account-client.patched.js` — modified upstream DSH Web client bundle used for deployment (if included)
- `server/extras/dsh-extras.js` / `dsh-extras.css` — integration layer for DSH Web; may contain references to DSH client interfaces

These files retain the upstream licensing terms; copyrights in the upstream portions belong to DeepSeek and its contributors.

## 2. JavaScript / TypeScript dependencies

Declared in each package's `package.json` / `package-lock.json`:

- React — MIT
- React DOM — MIT
- React Router DOM — MIT
- Vite and plugins (including `@vitejs/plugin-react`, esbuild, Rollup, etc.) — MIT / Apache-2.0 / BSD as declared by each package
- Transitive dependencies — see `package-lock.json` and the `LICENSE` files in each installed package

## 3. Runtime and build toolchain

- Node.js runtime — MIT
- Go standard library — BSD-3-Clause
- Official `dsh-cua-windows` helper binaries — **not included in this public source repository**. They are distributed by the official DeepSeek Harness distribution under their own terms and may embed additional .NET components with separate licenses. If you build or redistribute a Windows Bridge/installer with an embedded helper, collect and include the license notices from the exact official helper distribution you use.

## 4. Brand names and icons

- "DeepSeek" and the DeepSeek whale logo are trademarks/brand assets of their owner. The public portal keeps a DeepSeek icon/favicons only to identify DeepSeek and its official open-source repositories. This usage does not imply endorsement and trademark rights are not granted by the MIT license.
- The public portal intentionally excludes third-party company/product icons that are unrelated to DeepSeek; all other third-party names or marks remain the property of their respective owners.

## 5. License texts

### MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### BSD 3-Clause License

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

