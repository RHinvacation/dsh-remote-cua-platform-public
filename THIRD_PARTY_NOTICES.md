# Third-Party Notices / 第三方开源声明

This repository contains original code by RHinvacation as well as modified portions of open-source projects and dependency declarations. The MIT + NO CLAUDE License (MITNC-1.0, SPDX: `LicenseRef-MITNC-1.0`) in [LICENSE](LICENSE) applies to the original code by RHinvacation in this repository. It is source-available, not an OSI-approved open-source license, and excludes Anthropic, PBC and its Affiliates as defined therein. Third-party components, upstream code and modified copies identified below remain under their respective licenses; MITNC-1.0 does not alter those licenses.

本仓库包含 RHinvacation 的自研代码，以及对部分开源项目的修改副本与依赖。根目录 [LICENSE](LICENSE) 的 MIT + NO CLAUDE License (MITNC-1.0，SPDX：`LicenseRef-MITNC-1.0`) 适用于本仓库中 RHinvacation 的自研代码。该许可为 source-available，并非 OSI 认可的开源许可，并按其中定义排除 Anthropic, PBC 及其关联方。第三方组件、上游代码及下文列出的修改副本仍适用各自原有许可，MITNC-1.0 不改变这些许可。

## 1. DeepSeek Harness and DeepSeek packages

- **deepseek-ai/deepseek-harness** — MIT License, Copyright (c) DeepSeek. Upstream: https://github.com/deepseek-ai/deepseek-harness
- Official npm packages used or adapted by this project declare **MIT** in their `0.3.0-rc.3` package metadata (verified against the npm registry/package tarballs; Copyright (c) 2026 DeepSeek):
  - `@deepseek-ai/dsh-cua-windows` — MIT
  - `@deepseek-ai/dsh-cua` — MIT
  - `@deepseek-ai/dsh-plugin-manager` — MIT
  - `@deepseek-ai/dsh-client-ui-connectors` — MIT
  - `@deepseek-ai/dsh-schedule` — MIT
  - `@deepseek-ai/dsh-official-bundles` — MIT
  - `@deepseek-ai/dsh-deepseek-chat-import` — MIT
  - `@deepseek-ai/dsh-client-ui-settings-account` — MIT
  - `@deepseek-ai/dsh-base` — MIT
  - `@deepseek-ai/dsh-web-app` — MIT

Package versions installed in a particular deployment can differ; review the `license` field and `LICENSE` file shipped with the exact upstream version you use.

### Adapted / patched upstream files in this repository

Every upstream-derived or patched file below remains under its upstream **MIT** license (not MITNC-1.0). 下列逐文件列出的派生副本**仍属上游 MIT，不在 MITNC 覆盖范围**；上游版权归 DeepSeek 及其贡献者所有。上游文件头没有 SPDX 标识的，本项目只在文件最顶部补加 SPDX 注释，不改功能代码。

| File in this repository | Upstream source | Upstream license / SPDX header | Coverage |
| --- | --- | --- | --- |
| `dsh-governance/plugin-manager.index.js` | modified copy of `@deepseek-ai/dsh-plugin-manager@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `dsh-governance/schedule.index.js` | modified copy of `@deepseek-ai/dsh-schedule@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `dsh-governance/connectors.index.js` | modified copy of `@deepseek-ai/dsh-client-ui-connectors@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-official-bundles/lib/index.js` | modified copy of `@deepseek-ai/dsh-official-bundles@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-schedule/lib/index.js` | modified copy of `@deepseek-ai/dsh-schedule@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-plugin-manager/lib/index.js` | modified copy of `@deepseek-ai/dsh-plugin-manager@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-deepseek-chat-import/lib/client.js` | modified copy of `@deepseek-ai/dsh-deepseek-chat-import@0.3.0-rc.3/lib/client.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-deepseek-chat-import/lib/index.js` | modified copy of `@deepseek-ai/dsh-deepseek-chat-import@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `patches/dsh/0.3.0-rc.3/files/dsh-client-ui-connectors/lib/index.js` | modified copy of `@deepseek-ai/dsh-client-ui-connectors@0.3.0-rc.3/lib/index.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `remote-cua/provider/dsh-cua-remote/lib/index.js` | adapted from `@deepseek-ai/dsh-cua-windows@0.3.0-rc.3/lib/index.js`; remote transport modifications only | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `remote-cua/provider/dsh-cua-remote/cordis.patch.yml` | derived from upstream DSH bundle integration shape/config conventions | MIT — `# SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |
| `server/dsh-overrides/rc3-account-client.patched.js` | modified upstream DSH client bundle `@deepseek-ai/dsh-client-ui-settings-account@0.3.0-rc.3/lib/client.js` | MIT — `// SPDX-License-Identifier: MIT` | 上游 MIT，不在 MITNC 覆盖范围 |

The six payload files above are also mirrored byte-for-byte by the three `dsh-governance/*.index.js` files where applicable; adding the SPDX comment changed the payload hash only, and `patches/dsh/0.3.0-rc.3/manifest.json` was updated with the new `patchedSha256` and `patchedBytes` values. `officialSha256` and `originalBytes` values are unchanged.

### Original project code (covered by MITNC-1.0)

All other source files authored by RHinvacation are original project code covered by MITNC-1.0 and carry `SPDX-License-Identifier: LicenseRef-MITNC-1.0` (comment syntax follows the language). This includes, without limitation: `admin-ui/` and `console-ui/` React code, `dsh-models-plugin/` (client, host and patch config), `remote-cua/provider/dsh-cua-linux/` (an original remote X11 provider built against the official CUA runtime interfaces; it is not a copied upstream provider), `remote-cua/bridge/main.go`, `remote-cua/gateway/server.cjs`, `remote-cua/linux/`, `scripts/dsh-patches.mjs`, `server/auth/server.js`, `server/extras/dsh-extras.js` and `dsh-extras.css` (original DSH Web integration layer), and the platform/deploy/service scripts. Using upstream runtime APIs, interfaces or dependency declarations does not make these original files derivative copies of upstream source code. Additional original modules added for the MITNC-1.0 technical guard: `remote-cua/provider/dsh-cua-remote/lib/claude-exclusion.js` (runtime Claude/Anthropic exclusion guard) and `scripts/check-license-guard.mjs` (CI/local dependency and SPDX gate). The upstream-derived `remote-cua/provider/dsh-cua-remote/lib/index.js` remains under upstream MIT and is not relicensed as MITNC even though it imports and invokes this original guard.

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

- "DeepSeek" and the DeepSeek whale logo are trademarks/brand assets of their owner. The public portal keeps a DeepSeek icon/favicons only to identify DeepSeek and its official open-source repositories. This usage does not imply endorsement or sponsorship, and no trademark rights are granted by the project license or upstream licenses.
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

