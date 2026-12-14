# Paseo Billion Context

[简体中文](README.md) · [Paseo](https://paseo.sh) · [billion-context](https://github.com/ranxianglei/billion-context)

Use `bili` context compression in Paseo's interactive Antigravity CLI sessions. Each host runs one managed proxy or connects to an existing local instance. Type `/bili` for the current conversation's context usage, compression blocks and cache hits. History playback, Codex and Claude Code keep their existing launch behavior.

## Install

Tested on macOS with Paseo 0.21.2, `agy` 1.5.30 and `bili` 0.1.219. Sign in to Antigravity CLI first and verify it works in Paseo. Run the following on the **daemon host**. Skip the first line if bili is already installed.

```sh
npm install -g billion-context@0.1.219
bili --version
agy --version
paseo plugin install git:kogekiplay/paseo-billion-context
```

Allow **Billion Context** in your Paseo client. Only install trusted plugins as their code runs on the host and client. In **Settings → Plugins → Billion Context → Overview**, verify that the proxy is online and check the upstream source. If the program cannot be found, set the executable to the absolute path printed by `command -v bili`.

Open a new Antigravity session. Ask the model to call `acp_status` and report the window and compressed block count. Type `/bili` or choose **Context compression** in the command center. Zero blocks are normal in a short conversation. A status query inspects the session. Compression follows bili's own policy. An empty cache sample displays as a dash.

### Migration

Back up Paseo's `config.json`. Start the managed proxy on a separate port and verify its health first. Remove only the old bili `CLOUD_CODE_URL` override from `agents.providers.antigravity.env` and restore the previous `NO_PROXY` and `no_proxy` values. Preserve other environment keys. Run `paseo reload`.

Static overrides still apply when the plugin is disabled or fails open. Leave the old proxy running until existing sessions have finished or reopened. Avoid routing the same conversation through two instances concurrently. Keep the provider command and launcher unchanged.

## Settings

Save changes in the plugin's **Settings** tab. For an existing session, wait until the turn ends and run `paseo agent reload <agent-id>` to apply new routing. Reloading a busy agent interrupts its turn.

| Setting | Behavior |
| --- | --- |
| Enable compression | On by default. Turning it off skips injection and stops the managed process. |
| Workspaces | Blank includes all. Otherwise match exact workspace IDs or absolute working directories separated by commas or newlines. |
| Session compression | The panel can inherit policy, enable or disable for the next open. This persists in Paseo agent metadata, overrides the workspace list and respects the global switch. |
| Continue if unavailable | On by default. Opens with the original environment and logs a warning if proxy checks fail. Turn off to reject affected opens on failure. |
| Managed proxy | Runs `bili start` on IPv4 loopback. Port 0 selects a free port. A fixed port from 1024 to 65535 keeps the address stable across plugin reloads. Restarts within one plugin lifetime reuse the selected port. |
| External proxy | Use a trusted loopback HTTP origin such as `http://127.0.0.1:8787`. The external service controls its own process, upstream and budgets. |
| Upstream proxy | Automatic, direct or a manual HTTP(S) origin without embedded credentials. |
| Cloud Code origin | Defaults to `https://daily-cloudcode-pa.googleapis.com`. Use only trusted HTTPS origins without a path, query or credentials. The destination receives Antigravity requests and authentication. |
| Model limits | In managed mode, each optional field accepts a JSON object mapping exact model IDs to positive integer token counts. Blank keeps bili defaults. |

Automatic mode prefers `BILI_UPSTREAM_PROXY`, then HTTP(S) proxy addresses in upper- or lowercase `HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY`, then macOS HTTPS or HTTP system settings. Normal discovery respects `NO_PROXY` and falls back to direct access. PAC scripts and SOCKS addresses are unsupported. Restart the managed proxy after system proxy changes.

For **Context windows**, an example is `{"gemini-4-neon-xhigh":1048576}`. For **Max output tokens**, an example is `{"gemini-4-neon-xhigh":65536}`. Use the actual model ID shown in the panel and confirm supported values with your upstream. With bili 0.1.219, some Gemini 4 models fell back to a 200,000-token window. Others reported a 1,048,576-token window while clamping a 262,144-token output request to 65,536. These limits are independent. The managed child receives `BILI_LAUNCHER_MODEL_WINDOWS` and `BILI_LAUNCHER_MODEL_MAX_OUTPUTS`. Runtime and upstream limits may still apply. Check `OUTPUT BUDGET CLAMP` in `acp_status`.

## Operation and privacy

- On interactive create, resume, import and refresh, `agent.open.before` injects `CLOUD_CODE_URL=http://127.0.0.1:<port>/bili/<HTTPS-origin>` once healthy. Both bypass variables merge process, provider and request lists with `127.0.0.1,localhost,::1`. The original version check and ACP arguments remain intact.
- The plugin checks process ownership, retries unexpected exits with backoff and enables bili's parent watchdog. Manual stop pauses recovery. Reload, disable and removal release the managed child. **Fail-open applies at session open only.** Wait for active turns to finish before changing or stopping the proxy.
- The panel polls `/__bili/health`, `/__bili/stats` and `/__bili/cache-report` every five seconds while mounted. It matches the exact persisted ACP conversation ID. Overview shows the five most recent sessions plus tunnel, unknown path and conflict counts. Statistics may reappear only after a new request following a restart.
- Local health cannot verify Google connectivity. Check upstream access, sign-in and `paseo plugin logs paseo-billion-context` for failures. The Web UI button opens `/__bili/` on loopback and assumes the client runs on the daemon host.
- bili processes full model traffic and manages its own configuration and conversation storage. The plugin leaves those files under bili's control. Panel RPCs return selected metrics and IDs, excluding prompts, titles, raw reports and proxy credentials. Protect the host and its local Web UI.

## Develop

Use Node.js 22.18 or later. Paseo loads the TypeScript entry points. The local build compiles both entries into an ignored `dist/` directory for validation.

```sh
npm ci
npm run check
# Optional real bili test against a local mock upstream
BILI_TEST_BINARY="$(command -v bili)" npm test
paseo plugin install "$PWD"
paseo plugin reload paseo-billion-context
```

Provider-specific environment patches and persisted conversation identity live in `server/providers.ts`. Verify launch, routing and resume semantics before registering another adapter. Process supervision lives in `server/proxy.ts`, bounded response parsing in `server/metrics.ts`, settings and RPCs in `shared/`, and bilingual components in `client/`.

Finish active turns before running `paseo plugin remove paseo-billion-context`. External processes and bili conversation storage remain intact.

[MIT](LICENSE)
