# 为 Paseo 安装 bili 兼容版

[English](install-bili.md)

[kogekiplay/billion-context](https://github.com/kogekiplay/billion-context/tree/paseo-0.1.219-1) 是基于上游 v0.1.219 的可选社区版。它引入了[上游 PR #7915](https://github.com/ranxianglei/billion-context/pull/7915) 的 Gemini 回合完整性修复。对于历史中已被拆分的 Gemini 并行工具调用批次，仅在能核验原始批次时尝试恢复。它还处理 Codex WebSocket 的 `response.interrupt` 竞态，无法消除所有签名或中断错误。

在 **Paseo daemon 主机**上使用 Node.js 22.18+ 和 npm。以下命令使用 [GitHub Release](https://github.com/kogekiplay/billion-context/releases/tag/paseo-0.1.219-1) 中的预构建包。无需安装 Git 源码或更改全局命令。

请安装 Release 中的预构建包，避免直接安装 fork 默认分支的源码。安装包的 SHA-256 为

```text
2abb3c5b26c79edc6b6bcda24b1dc09608d37afb5264edf1637cae5b069fbe35
```

## macOS / Linux

```sh
node --version
prefix="$HOME/.local/share/paseo-bili/0.1.219-1"
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund https://github.com/kogekiplay/billion-context/releases/download/paseo-0.1.219-1/billion-context-0.1.219-paseo.1.tgz
bin="$prefix/node_modules/.bin/bili"
"$bin" --version
printf '%s\n' "$bin"
```

## Windows PowerShell

```powershell
node --version
$prefix = Join-Path $env:LOCALAPPDATA 'PaseoBili\0.1.219-1'
npm.cmd install --prefix "$prefix" --ignore-scripts --no-audit --no-fund https://github.com/kogekiplay/billion-context/releases/download/paseo-0.1.219-1/billion-context-0.1.219-paseo.1.tgz
$bin = Join-Path $prefix 'node_modules\billion-context\dist\index.js'
node "$bin" --version
Write-Output $bin
```

上例使用 Node.js 22.18+ 运行 JS 入口。

**Windows 需插件 0.2.8 或更高版本。** 在 Windows 11、Paseo 0.21.5 和 Node.js 26.13 上已实测托管代理启动、插件重载后旧进程退出且仅保留一个实例、Codex `app-server` 握手和 Claude Code 参数透传。另用真实 `codex.exe` 连接本地模拟上游，验证了工具注入和回复流程。未在 Windows 上验证真实模型回答或 `agy`。Windows 不保证通过 POSIX 信号优雅退出。Claude Code 的 `--settings` 参数过长时可能超出 Windows 命令行长度限制。

Codex 和 Claude Code 默认关闭，请在插件设置中按需开启。首次启用 Codex 时，若使用自定义中转，上游请选择「跟随配置」。保留现有登录凭据和 API 密钥，无需改写。

插件可直接启动原生 `.exe`，也可解析标准 npm 启动脚本对应的入口。自定义脚本可能启动失败，不保证自动回退。自动代理检测在各平台读取环境变量，仅在 macOS 额外读取系统代理设置。

## 核验、启用与切回

1. 核对 `--version` 首行。兼容版应显示 `0.1.219 (12804e50)`，原版为 `0.1.219 (9c4e7d4b)`。若兼容版指纹不符，请勿切换。
2. 记下原「bili 程序」值和端口。等所有使用共享代理的会话结束当前轮，在 `/bili` 停止托管代理并确认退出。在 **设置 → 插件 → Billion Context → bili 程序** 填入最后一行打印的绝对路径，不加引号、`node` 或参数。保存后按需启动，确认端口和健康状态，再重开受影响的会话。
3. 插件以 `--no-auto-update` 启动托管代理。升级时将新版装到另一目录，再按上述步骤切换。切回原版时恢复原路径或 `bili`，保留会话数据。不要让两个代理同时写入同一会话。
