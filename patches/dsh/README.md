# DSH 平台定制补丁（按官方版本固定）

本目录保存**必须修改官方 DSH 内部文件**才能实现的平台治理/加固补丁。其他 UI 与账号菜单定制（隐藏 DeepSeek 官方「登录」项、账号信息行、导航/控制台入口等）统一由 `dsh-extras.js` 注入完成，**不再改官方前端 bundle**。

## 机制

- 每个官方版本一个目录：`patches/dsh/<官方版本>/`，例如 `0.3.0-rc.3/`；
- `manifest.json` 固定记录每个目标文件的：
  - 官方 pristine 文件的 SHA-256（`officialSha256`）；
  - 平台补丁后文件的 SHA-256（`patchedSha256`）；
  - 对应 payload 文件路径（`files/...`）；
- `scripts/dsh-patches.mjs` 只接受清单内官方版本的宿主，**严格比对原始文件哈希**；官方文件有任何未预期变化都会拒绝应用，不会模糊匹配或带着半套补丁上线；
- 应用前备份官方原始文件到 `/root/backup-dsh-patches-<版本>/files/`，支持 `rollback`；
- `apply` 是幂等的：已打过补丁的目标跳过；其余目标必须全部对齐官方原始哈希后才逐个原子替换并复验。

## 用法（云端 root）

```bash
cd /path/to/repo
node scripts/dsh-patches.mjs verify  --version 0.3.0-rc.3
node scripts/dsh-patches.mjs apply   --version 0.3.0-rc.3
node scripts/dsh-patches.mjs rollback --version 0.3.0-rc.3
```

可选 `--dsh-root` 指定别的 DSH 安装目录，`--backup-dir` 指定备份目录。

## rc3 补丁清单

`0.3.0-rc.3` 包含六个平台定制模块：

| 目标（相对 DSH 根目录） | 用途 |
| --- | --- |
| `node_modules/@deepseek-ai/dsh-official-bundles/lib/index.js` | 官方 bundle 安装/启用加固 |
| `node_modules/@deepseek-ai/dsh-schedule/lib/index.js` | 管理员自动化档位治理（只读锁定档暂停调度） |
| `node_modules/@deepseek-ai/dsh-plugin-manager/lib/index.js` | 普通用户/管理员插件治理、多用户隔离加固 |
| `node_modules/@deepseek-ai/dsh-deepseek-chat-import/lib/client.js` | 平台自有账号体系下隐藏/禁用官方 DeepSeek 账号导入入口（客户端） |
| `node_modules/@deepseek-ai/dsh-deepseek-chat-import/lib/index.js` | 同上（服务端） |
| `node_modules/@deepseek-ai/dsh-client-ui-connectors/lib/index.js` | 连接器/自定义 MCP 只读锁定档治理 |

账号菜单的「登录」项隐藏不属于核心补丁，由 `dsh-extras.js` 的 `mountMenuEnhancements`/`handleMenuClick` 依据菜单文本隐藏；这样官方升级前端 bundle 时不会再出现残留。

## 官方升级流程（例如 rc3 → rc4）

1. 不同步覆盖线上，先在测试环境安装官方 rc4；
2. 从官方 npm 包 pristine 文件与测试环境已适配的补丁文件生成 `patches/dsh/0.3.0-rc.4/{manifest.json,files/...}`；
3. 先用 `verify`/`apply` 在测试环境验证，再执行冒烟测试：
   - `dsh-web` 与普通用户实例 active，启动日志无 `incompatible` / `skipping profile` / error；
   - `@dxw/dsh-cua-remote` 等自定义 bundle 正常加载；
   - 插件/连接器治理档位生效；账号菜单无「登录」项，导航/控制台/用量卡片正常；
   - 网关与远程 CUA 可用；
4. 测试通过后再升级线上官方包并执行 `apply --version <新版本>`；
5. 失败时执行 `rollback` 并恢复官方宿主备份；**不要跳过哈希校验**。

## 为什么这样能避免上次的问题

上次是直接对全局 node_modules 手工应用六个补丁再加临时改账号前端，官方升级后容易漏。改为：
- 补丁内容、目标哈希、官方版本全部版本化并进 Git；
- 升级必须经脚本校验，锚点不符会直接失败而不是静默丢失；
- UI 类改动集中到 `dsh-extras.js`，不随官方 JS 包替换而丢失。
