# Install the bili compatibility fork for Paseo

[简体中文](install-bili.zh-CN.md)

[kogekiplay/billion-context](https://github.com/kogekiplay/billion-context/tree/paseo-0.1.219-1) is an optional community fork of upstream v0.1.219. It includes the Gemini turn integrity fix from [upstream PR #7915](https://github.com/ranxianglei/billion-context/pull/7915). For parallel Gemini tool calls already split in session history, it attempts recovery only when it can verify the original batch. It also addresses a Codex WebSocket `response.interrupt` race. Other signature and interruption errors can still occur.

Use Node.js 22.18+ and npm on the **Paseo daemon host**. The commands install the prebuilt archive from the [GitHub Release](https://github.com/kogekiplay/billion-context/releases/tag/paseo-0.1.219-1). These commands leave your global CLI intact and require no Git checkout.

Install the prebuilt Release archive instead of the fork’s default branch. The archive’s SHA-256 is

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

The example uses Node.js 22.18+ to run the JS entry point.

**Windows requires plugin 0.2.8 or later.** Tests on Windows 11 with Paseo 0.21.5 and Node.js 26.13 confirmed managed proxy startup, a single running instance after plugin reload with the old process gone, the Codex `app-server` handshake and Claude Code argument forwarding. Tests with the actual `codex.exe` and a local mock upstream also verified tool injection and response handling. Windows testing did not cover live model replies or `agy`. Graceful shutdown via POSIX signals is not guaranteed on Windows. Very long Claude Code `--settings` arguments can exceed the Windows command-line length limit.

Codex and Claude Code are off by default. Enable each as needed in plugin settings. If you use a custom gateway, set Codex to follow its existing upstream configuration when first enabling it. Leave your login credentials and API keys unchanged.

The plugin launches native `.exe` files directly and resolves standard npm shims to their entry points. Custom scripts may fail to launch without a fallback. Automatic proxy detection reads environment variables on all platforms and checks system proxy settings only on macOS.

## Verify, switch and roll back

1. Check the first line of `--version`. This build reports `0.1.219 (12804e50)`. Upstream reports `0.1.219 (9c4e7d4b)`. Only switch if the fork’s fingerprint matches.
2. Record the current **bili executable** and port. Wait for all sessions sharing the proxy to finish their turns. Stop the managed proxy in `/bili` and confirm it has exited. In **Settings → Plugins → Billion Context → bili executable**, paste the absolute path printed by the last command without quotes, `node` or arguments. Save, start if needed, check the port and health, then reopen affected sessions.
3. Paseo starts the managed proxy with `--no-auto-update`. To upgrade, install the next build in a separate directory and repeat the switch. To roll back, follow the same steps with the previous path or `bili`. Keep session data intact and avoid running two proxies against the same session.
