# 架构

## 交付物

仓库生成三个协调发布的交付物：

```text
Codex 插件                          Claude Code 插件
  ├─ .codex-plugin/plugin.json        ├─ .claude-plugin/plugin.json
  ├─ skills/（共享）                  ├─ skills/（共享）
  └─ .mcp.json                        └─ claude.mcp.json
               \                         /
                └──npx/stdin/stdout──> 私有 MCP npm 包
                                             ├─ Spot 与 USD-M HTTP Client
                                             ├─ 可选 Ed25519 USER_DATA 读取 Client
                                             ├─ 内存 + SQLite 响应缓存
                                             └─ DuckDB/Parquet 历史仓库
```

正式发布时，根 workspace、MCP 包、两份精确 runtime pin、当前安装文档、Claude manifest 与最终 Git tag `vX.Y.Z` 共享一个产品版本 `X.Y.Z`。Codex manifest 使用相同 core，并追加 UTC 部署修订：`X.Y.Z+codex.YYYYMMDDHHmmss`。在 MCP 发布期间，源码可暂时领先两端已安装 pin，直到已发布包通过验证；该两阶段门由 `RELEASING.md` 定义。

## 运行流程

1. Codex 加载 `.codex-plugin/plugin.json`；Claude Code 加载 `.claude-plugin/plugin.json`；两者发现相同的六个共享 Skills。
2. 两个客户端分别通过自己的 MCP 配置，以 `npx` 启动同一个固定版本的私有包。
3. Codex 只转发 `env_vars` 中列出的可选变量；Claude Code 继承宿主机环境变量。
4. MCP Server 通过 stdio JSON-RPC 暴露公共市场、可选私有账户读取与本地仓库工具。
5. Skills 选择工具、解释结果，并执行研究与风险边界。

运行时不需要源码路径。npm/GitHub Packages 身份验证由宿主机管理，不写入插件。

## 数据层

- 实时市场层：Binance 公共 Spot 与 USD-M REST 端点。
- 账户读取层：按隔离 Profile ID 选择签名的 Spot 与 USD-M `USER_DATA` GET endpoint；响应不缓存、不持久化。
- 短期缓存：合并并发请求并应用短 TTL。
- 持久缓存：便携数据目录下的可选 SQLite 缓存。
- 历史仓库：SQLite 元数据与由 DuckDB 查询的分区 Parquet，支持 K 线、Binance 逐笔数据集（`trades`、`aggtrades`）及 USD-M 快照序列（`metrics`、`bookdepth`）；导入源必须位于允许的本地根目录或通过 HTTPS 校验。

## 信任边界

- Binance 响应属于不可信网络输入，必须经过 Schema 校验。
- 外部账户 Profile 文件和密钥材料属于本机敏感输入；解析器只接受 Ed25519、`USER_DATA` 与显式声明的只读市场，状态输出会隐藏 Key 和路径。
- Binance 端点覆盖值必须使用 HTTPS。
- 远程仓库下载拒绝 URL 凭据、非公网目标、指向非公网目标的重定向与超限响应；每个 HTTPS 连接均绑定到已校验的地址。
- 本地导入需在真实路径和文件系统链接解析后仍位于允许根目录。
- ZIP 解压将一个已校验的 CSV 条目流式写入临时文件，并在提交元数据前限制实际解压字节数。
