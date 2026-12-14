Use `/bili` in an Antigravity, Codex or Claude Code session to inspect context usage, compressed blocks and cache hits. Choose whether this session inherits the workspace policy or explicitly enables or disables compression the next time it opens.

## Getting started

1. Install [billion-context](https://github.com/ranxianglei/billion-context) on the Paseo host, verify `bili --version` and sign in to your CLI.
2. Check **Overview**. The plugin manages a shared local process and detects upstream proxy settings by default. You can select an existing loopback proxy in **Settings**.
3. Enable the provider in Settings and open a new session and ask the model to call `acp_status` to check effective budgets.

Stopping or restarting the proxy may interrupt requests for every connected session. If you previously set `CLOUD_CODE_URL`, see the [migration guide](https://github.com/kogekiplay/paseo-billion-context/blob/main/README.en.md#migration).
