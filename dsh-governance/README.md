# DSH Plugin / Connector / Automation Governance

本目录保存对 DeepSeek Harness 上游模块的补丁副本，用于给多用户实例提供三档治理：

| 档位 | 行为 |
| --- | --- |
| `self` | 用户自主管理插件、连接器与自动化任务（仍受上游安全边界限制） |
| `whitelist` | 普通用户仅可安装/更新/启用管理员白名单内的包；名单外已有用户插件在启动或重启时被暂停 |
| `locked` | 拒绝一切插件/连接器/自动化状态变更 |

## 文件

- `plugin-manager.index.js`：基于 `@deepseek-ai/dsh-plugin-manager` 修改，安装/更新/启用/移除入口加入策略检查；
- `schedule.index.js`：基于 `@deepseek-ai/dsh-schedule` 修改，管理入口与到期调度加入只读冻结；
- `connectors.index.js`：基于 `@deepseek-ai/dsh-client-ui-connectors` 修改，MCP 服务器变更入口加入策略检查；
- 策略读取逻辑与 `server/scripts/dsh-ordinary-profile.js`、`server/auth/server.js` 中的策略同步接口配合。

将补丁应用到自己的 DSH 安装时，请先备份上游原文件，并保留上游版权头与许可证；上游模块版本升级后需要重新对比与适配。相关许可详见根目录 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
