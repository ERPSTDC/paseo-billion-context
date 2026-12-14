import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginLaunchWrap } from "@getpaseo/plugin/server";
import type { Settings } from "../shared/settings.ts";

type Env = Readonly<Record<string, string | undefined>>;

async function readOptional(file: string) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

// Only the two top-level scalar keys used by the built-in Codex provider are
// supported. Never copy a config file, its auth data, or its other MCP entries.
function scalar(toml: string, key: string) {
  const line = toml.split(/\r?\n/).find((s) => s.trimStart().startsWith(key)
    && s.trimStart().slice(key.length).trimStart().startsWith("="));
  if (!line) return;
  const match = /^\s*(["'])([^"'\\]+)\1\s*(?:#.*)?$/.exec(line.slice(line.indexOf("=") + 1));
  if (!match) throw new Error("Unsupported Codex configuration");
  return match[2];
}

function rewrite(base: string, target: string) {
  const url = new URL(target);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:"))
      || url.port === "0" || url.username || url.password || /[?#\\\s]/.test(target)
      || url.pathname.includes("/bili/") || url.origin === base) {
    throw new Error("Unsupported or already proxied endpoint");
  }
  return base + "/bili/" + url.href.replace(/\/+$/, "");
}

const nativeOrigins = {
  chatgpt: "https://chatgpt.com/backend-api/codex",
  api: "https://api.openai.com/v1",
};

function codexArgs(target: string, disableMcp: boolean): PluginLaunchWrap {
  // Append options to the complete app-server invocation. Pass the URL as
  // positional data, never as shell source.
  const script = 'option=$1; shift; exec "$@" -c "$option"'
    + (disableMcp ? " -c mcp_servers.bili.enabled=false" : "");
  return ["/bin/sh", "-c", script, "paseo-bili", "openai_base_url=" + JSON.stringify(target)];
}

export function directCodex(upstream: keyof typeof nativeOrigins) {
  return codexArgs(nativeOrigins[upstream], false);
}

export function codexLaunch(
  base: string, env: Env, toml: string, upstream: Settings["codexUpstream"] = "configured",
): PluginLaunchWrap {
  const root = toml.split(/^\s*\[/m, 1)[0];
  if (/"""|'''/.test(root) || /^\s*["'](?:model_provider|openai_base_url)["']\s*=/m.test(root)) {
    throw new Error("Ambiguous Codex configuration");
  }
  const provider = scalar(root, "model_provider");
  if (provider && provider !== "openai") throw new Error("Custom Codex provider");
  const target = upstream === "configured"
    ? scalar(root, "openai_base_url") || env.OPENAI_BASE_URL
      || (env.OPENAI_API_KEY ? nativeOrigins.api : nativeOrigins.chatgpt)
    : nativeOrigins[upstream];
  const mcp = /^\s*\[mcp_servers\.bili\]\s*(?:#.*)?$/m.test(toml);
  return codexArgs(rewrite(base, target), mcp);
}

// The SDK can already supply --settings, for instance when it enables fast
// mode. Preserve that JSON, including any hook restrictions. execve keeps the
// original PID and stdio. No shell evaluates arguments or model endpoints.
const claudeExec = String.raw`
const [url, executable, ...args] = process.argv.slice(1);
const index = args.indexOf("--settings");
const original = () => process.execve(executable, [executable, ...args], process.env);
if (args.some(arg => arg.startsWith("--settings="))) original();
let settings = {};
if (index !== -1) {
  const value = args[index + 1];
  if (!value?.trim().startsWith("{")) {
    // Never move settings file contents (which may contain secrets) into argv.
    original();
  }
  settings = JSON.parse(value);
  if (settings.env?.ANTHROPIC_BASE_URL) original();
}
settings.env = { ...settings.env, ANTHROPIC_BASE_URL: url };
if (index === -1) args.push("--settings", JSON.stringify(settings));
else args[index + 1] = JSON.stringify(settings);
process.execve(executable, [executable, ...args], process.env);
`;

export function claudeLaunch(base: string, env: Env, settings: string): PluginLaunchWrap {
  const config = settings.trim() ? JSON.parse(settings) : {};
  const user = config.env ?? {};
  for (const key of ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"]) {
    if (["1", "true"].includes(user[key] ?? env[key])) throw new Error("Unsupported Claude transport");
  }
  const target = user.ANTHROPIC_BASE_URL || env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
  return ["/usr/bin/env", "node", "--input-type=commonjs", "-e", claudeExec, "--", rewrite(base, target)];
}

export async function cliLaunch(
  provider: string, base: string, env: Env, upstream: Settings["codexUpstream"] = "configured",
): Promise<PluginLaunchWrap> {
  if (process.platform === "win32") throw new Error("Unsupported CLI platform");
  const home = env.HOME || homedir();
  if (provider === "codex") {
    const config = await readOptional(join(env.CODEX_HOME || join(home, ".codex"), "config.toml"));
    return codexLaunch(base, env, config, upstream);
  }
  if (provider === "claude") {
    const config = await readOptional(join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "settings.json"));
    return claudeLaunch(base, env, config);
  }
  throw new Error("Unsupported provider");
}
