在 Antigravity、Codex 或 Claude Code 会话中输入 `/bili`，查看上下文用量、压缩块和缓存命中率。通过「压缩策略」为单个会话选择开启、关闭或跟随工作区设置。更改在下次打开会话时生效。

## 开始使用

1. 在 Paseo 主机上安装 [billion-context](https://github.com/ranxianglei/billion-context)，确认 `bili --version` 可用，并登录使用的 CLI。
2. 在「概览」检查代理状态。默认托管一个本地进程并自动检测上游代理。也可以在「设置」中选择已有的外部代理。
3. 在「接入范围」中启用需要的类型并新建会话，让模型调用 `acp_status` 检查实际窗口和输出预算。

所有受管会话共享该进程。停止或重启可能中断请求。若曾手动配置 `CLOUD_CODE_URL`，请先阅读 [迁移说明](https://github.com/kogekiplay/paseo-billion-context#从静态环境变量迁移)。
