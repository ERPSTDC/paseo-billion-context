# 为 Paseo 安装 bili 兼容版

[English](install-bili.md)

[kogekiplay/billion-context](https://github.com/kogekiplay/billion-context) 是基于上游 v0.1.219 的可选社区版。它引入了[上游 PR #7915](https://github.com/ranxianglei/billion-context/pull/7915) 的 Gemini 回合完整性修复。对于历史中已被拆分的 Gemini 并行工具调用批次，仅在能核验原始批次时尝试恢复。它还处理 Codex WebSocket 的 `response.interrupt` 竞态，无法消除所有签名或中断错误。

在 **Paseo daemon 主机**上使用 Node.js 22.18+ 和 npm。先确认 [GitHub Release](https://github.com/kogekiplay/billion-context/releases/tag/paseo-0.1.219-1) 已提供下方预构建包。若附件尚未发布，请继续使用原版。无需安装 Git 源码或更改全局命令。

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

上例使用 Node.js 22.18+ 运行 JS 入口。Windows 实机验收尚未完成。插件可直接启动原生 `.exe`，也可解析标准 npm 启动脚本对应的入口。自定义脚本可能启动失败，不保证自动回退。自动代理检测在各平台读取环境变量，仅在 macOS 额外读取系统代理设置。

## 核验、启用与切回

1. 安装成功后，核对 `--version` 输出。版本号仍为 `0.1.219`，请比对提交短哈希与 Release 标签指向的提交。上游原版为 `9c4e7d4b`。若不匹配，先不要切换。
2. 记下原「bili 程序」值和端口。等所有使用共享代理的会话结束当前轮，在 `/bili` 停止托管代理并确认退出。在 **设置 → 插件 → Billion Context → bili 程序** 填入最后一行打印的绝对路径，不加引号、`node` 或参数。保存后按需启动，确认端口和健康状态，再重开受影响的会话。
3. 插件以 `--no-auto-update` 启动托管代理。升级时将新版装到另一目录，再按上述步骤切换。切回原版时恢复原路径或 `bili`，保留会话数据。不要让两个代理同时写入同一会话。
