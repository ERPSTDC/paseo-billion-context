# Install the bili compatibility fork for Paseo

[简体中文](install-bili.zh-CN.md)

[kogekiplay/billion-context](https://github.com/kogekiplay/billion-context) is an optional community fork of upstream v0.1.219. It includes the Gemini turn integrity fix from [upstream PR #7915](https://github.com/ranxianglei/billion-context/pull/7915). For parallel Gemini tool calls already split in session history, it attempts recovery only when it can verify the original batch. It also addresses a Codex WebSocket `response.interrupt` race. Other signature and interruption errors can still occur.

Use Node.js 22.18+ and npm on the **Paseo daemon host**. First check that the [GitHub Release](https://github.com/kogekiplay/billion-context/releases/tag/paseo-0.1.219-1) includes the prebuilt archive below. If the asset is unavailable, keep using upstream bili. These commands leave your global CLI intact and require no Git checkout.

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

The example uses Node.js 22.18+ to run the JS entry point. Windows validation is pending. The plugin launches native `.exe` files directly and resolves standard npm shims to their entry points. Custom scripts may fail to launch without a fallback. Automatic proxy detection reads environment variables on all platforms and checks system proxy settings only on macOS.

## Verify, switch and roll back

1. After installation, check the `--version` output. Both builds report `0.1.219`. Match the short commit hash to the commit tagged in the release. Upstream reports `9c4e7d4b`. If the hash does not match the release, hold off on switching.
2. Record the current **bili executable** and port. Wait for all sessions sharing the proxy to finish their turns. Stop the managed proxy in `/bili` and confirm it has exited. In **Settings → Plugins → Billion Context → bili executable**, paste the absolute path printed by the last command without quotes, `node` or arguments. Save, start if needed, check the port and health, then reopen affected sessions.
3. Paseo starts the managed proxy with `--no-auto-update`. To upgrade, install the next build in a separate directory and repeat the switch. To roll back, follow the same steps with the previous path or `bili`. Keep session data intact and avoid running two proxies against the same session.
