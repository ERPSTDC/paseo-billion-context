Billion Context 通过本地 `bili` 代理压缩 Paseo 交互式会话的上下文。输入 `/bili` 可查看上下文用量、压缩块和缓存命中率。历史回放会跳过代理接入。

**[安装 kogekiplay/billion-context 兼容版](https://github.com/kogekiplay/paseo-billion-context/blob/main/docs/install-bili.zh-CN.md)** · 可选社区版，可与原版共存。

`acp_status` 的独立上下文概览支持折叠，分列显示输入用量和本地估算，展开后可查看上下文构成、压缩块、可压缩范围及原文。

聊天中的已压缩块列表、摘要和原文搜索结果、块展开记录各自显示为可折叠的通知。压缩通知会说明保留了哪些消息。通知还会按原因列出跳过的范围，区分引用失效、范围重叠和内容已压缩三种情况。如果消息编号失效导致压缩失败，聊天界面只会折叠能识别为独立通知的报错。展开后可查看失效的编号、失败原因，以及使用 `acp_status` 查询最新可压缩范围的建议。若 Gemini 报错提示缺少 `thought_signature`，通知会给出恢复建议。通知支持简体中文和英文，可查看原文。

插件默认在 daemon 主机上启动一个共享进程，也可连接该主机回环地址上已有的可信 `bili` HTTP 代理。

需要 Paseo 0.21.2 或更高版本，daemon 主机上需另备 [billion-context](https://github.com/ranxianglei/billion-context)，并登录所用 CLI。macOS 验证环境使用 `bili` 0.1.219 和 `agy` 1.5.30。Codex 和 Claude Code 接入要求 macOS 或 Linux，且 Node.js 版本至少为 22.18。

- **Antigravity** 默认开启，上游默认为 Google Cloud Code，可更改源站。
- **Codex** 默认关闭。仅支持内置 OpenAI provider，默认从 `config.toml` 和环境变量读取路由配置，也可指定 ChatGPT 或 OpenAI API。
- **Claude Code** 默认关闭。从 `settings.json` 和环境变量读取 Anthropic Messages 地址，不支持 Bedrock、Vertex 或 Foundry。

压缩总开关默认开启，范围涵盖全部工作区。单会话策略可覆盖工作区筛选，下次打开会话时生效，仍受总开关和对应类型开关限制。代理接入失败时，默认允许会话跳过压缩继续启动。停止或重启共享进程可能中断所有经过该代理的请求。

本地 `bili` 在 daemon 主机上存储会话，并将包含提示词、工具结果和认证信息的模型请求转发给所选上游。请只选择可信地址。自动检测网络代理时，插件会读取主机环境变量，在 macOS 上还会读取系统代理设置。统计面板接收会话标识和指标，不接收对话正文。
