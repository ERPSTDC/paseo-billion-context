import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test, { type TestContext } from "node:test";
import type { PluginLaunchWrap } from "@getpaseo/plugin/server";
import { claudeLaunch, cliLaunch, codexLaunch } from "../server/launch.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";
import { providers } from "../server/providers.ts";

const base = "http://127.0.0.1:8787";

async function folder(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "pbc-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function launch([command, ...prefix]: PluginLaunchWrap, ...args: string[]): string[] {
  const output = execFileSync(command, [
    ...prefix, process.execPath, "-e", "console.log(JSON.stringify(process.argv.slice(1)))", "--", ...args,
  ], { encoding: "utf8" });
  return JSON.parse(output);
}

test("existing installations retain their provider selection until opted in", () => {
  assert.equal(providers.get("antigravity")!.enabled(DEFAULT_SETTINGS), true);
  for (const cli of ["claude", "codex"]) {
    const adapter = providers.get(cli)!;
    assert.equal(adapter.enabled(DEFAULT_SETTINGS), false);
    assert.equal(adapter.enabled({ ...DEFAULT_SETTINGS, [cli]: true }), true);
    assert.equal(adapter.conversationId({ sessionId: "exact", metadata: { id: "other" } }), "exact");
  }
});

test("Codex keeps the gateway path, process argument boundaries and global MCP config", async (t) => {
  const root = await folder(t);
  const file = join(root, "config.toml");
  const config = [
    'openai_base_url = "http://localhost:8901/backend-api/codex/"',
    "[model_providers.other]", 'base_url = "https://unused.example.org"',
    "[mcp_servers.bili]", 'command = "node"',
  ].join("\n");
  await writeFile(file, config);
  const wrap = await cliLaunch("codex", base, { CODEX_HOME: root, OPENAI_BASE_URL: "https://other.example.org" });
  const args = launch(wrap, "app-server", "--enable", "goals", "a $VAR with spaces");
  assert.deepEqual(args, [
    "app-server", "--enable", "goals", "a $VAR with spaces",
    "-c", 'openai_base_url="' + base + '/bili/http://localhost:8901/backend-api/codex"',
    "-c", "mcp_servers.bili.enabled=false",
  ]);
  assert.deepEqual(await cliLaunch("codex", base, { CODEX_HOME: root }), wrap);
  assert.equal(launch(codexLaunch(base, {}, ""), "app-server").length, 3);
});

test("Claude merges --settings without losing SDK flags or putting account settings in argv", async (t) => {
  const root = await folder(t);
  await writeFile(join(root, "settings.json"), JSON.stringify({ env: {
    ANTHROPIC_BASE_URL: "https://claude.example.org/api", PRIVATE: "do-not-forward",
  } }));
  const wrap = await cliLaunch("claude", base, { CLAUDE_CONFIG_DIR: root });
  assert.ok(!JSON.stringify(wrap).includes("do-not-forward"));
  const sdk = { fastMode: true, disableAllHooks: true, env: { VERBOSE: "yes" } };
  const args = launch(wrap, "-p", "--settings", JSON.stringify(sdk), "--resume", "example");
  assert.equal(args.filter((a) => a === "--settings").length, 1);
  assert.deepEqual(JSON.parse(args[2]), {
    ...sdk, env: { ...sdk.env, ANTHROPIC_BASE_URL: base + "/bili/https://claude.example.org/api" },
  });
  assert.deepEqual(args.slice(3), ["--resume", "example"]);
  assert.deepEqual(launch(wrap, "--settings", "file.json"), ["--settings", "file.json"]);
});

test("skip incompatible transports, nested forwarding and credential-bearing URLs", () => {
  for (const target of ["https://user@example.org", "http://example.org", base + "/bili/https://example.org",
    "https://example.org/?private=123", "https://example.org/#fragment"]) {
    assert.throws(() => codexLaunch(base, { OPENAI_BASE_URL: target }, ""));
    assert.throws(() => claudeLaunch(base, { ANTHROPIC_BASE_URL: target }, ""));
  }
  assert.throws(() => codexLaunch(base, {}, 'model_provider = "custom"'));
  assert.throws(() => claudeLaunch(base, { CLAUDE_CODE_USE_BEDROCK: "1" }, ""));
});

test("explicit ChatGPT and API routing bypass configured gateways, without changing login mode", () => {
  const config = 'openai_base_url = "http://localhost:8901/backend-api/codex"\n[mcp_servers.bili]\ncommand="node"';
  for (const [lane, origin] of [
    ["chatgpt", "https://chatgpt.com/backend-api/codex"],
    ["api", "https://api.openai.com/v1"],
  ] as const) {
    const launchArgs = launch(codexLaunch(base, {}, config, lane), "app-server");
    assert.deepEqual(launchArgs, ["app-server", "-c", 'openai_base_url="' + base + "/bili/" + origin + '"',
      "-c", "mcp_servers.bili.enabled=false"]);
  }
});
