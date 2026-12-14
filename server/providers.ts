import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import type { Settings } from "../shared/settings.ts";

export const overrideField = "paseo-billion-context.enabled";

export function sessionOverride(metadata?: Readonly<Record<string, unknown>>): boolean | null {
  const value = metadata?.[overrideField];
  return typeof value === "boolean" ? value : null;
}

export function enabledFor(request: PluginSessionOpenRequest, settings: Settings): boolean {
  if (!settings.enabled || request.purpose !== "interactive") return false;
  if (!providers.get(request.provider)?.enabled(settings)) return false;
  const override = sessionOverride(request.metadata);
  if (override !== null) return override;
  const list = settings.workspaces.split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
  return list.length === 0 || list.some((v) => v === request.workspaceId || v === request.cwd);
}

export function mergeNoProxy(...sources: unknown[]): string {
  const values = new Set<string>();
  for (const source of sources) {
    if (typeof source !== "string") continue;
    for (const entry of source.split(",")) {
      if (entry.trim()) values.add(entry.trim());
    }
  }
  for (const local of ["127.0.0.1", "localhost", "::1"]) values.add(local);
  return [...values].join(",");
}

interface Adapter {
  enabled(settings: Settings): boolean;
  cli?: boolean;
  environment(baseUrl: string, settings: Settings): Record<string, string>;
  conversationId(persistence: unknown): string | undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function fromProviderData(value: unknown) {
  const data = record(record(value)?.data);
  const id = data?.sessionId ?? data?.conversationId;
  return typeof id === "string" && id ? id : undefined;
}

const antigravity: Adapter = {
  enabled: (settings) => settings.antigravity,
  environment: (baseUrl, settings) => ({
    CLOUD_CODE_URL: baseUrl + "/bili/" + new URL(settings.target).origin,
  }),
  conversationId(persistence) {
    const saved = record(persistence);
    const id = fromProviderData(record(saved?.metadata)?.pluginProviderPersistence);
    if (id) return id;
    const handle = saved?.sessionId;
    if (typeof handle !== "string" || !handle.startsWith("plugin:")) return;
    try {
      return fromProviderData(JSON.parse(handle.slice("plugin:".length)));
    } catch {
      return;
    }
  },
};

// Only register providers with a verified launch protocol and session identity.
function cli(provider: "codex" | "claude"): Adapter {
  return {
    cli: true,
    enabled: (settings) => settings[provider],
    environment: () => ({}),
    conversationId(persistence) {
      const id = record(persistence)?.sessionId;
      return typeof id === "string" && id ? id : undefined;
    },
  };
}

export const providers = new Map<string, Adapter>([
  ["antigravity", antigravity],
  ["codex", cli("codex")],
  ["claude", cli("claude")],
]);

export function inject(
  request: PluginSessionOpenRequest,
  adapter: Adapter,
  baseUrl: string,
  settings: Settings,
  providerEnv: unknown,
  inherited: NodeJS.ProcessEnv = process.env,
): PluginSessionOpenRequest {
  const configured = record(providerEnv);
  const bypass = mergeNoProxy(
    inherited.NO_PROXY, inherited.no_proxy,
    configured?.NO_PROXY, configured?.no_proxy,
    request.env.NO_PROXY, request.env.no_proxy,
  );
  return {
    ...request,
    env: {
      ...request.env,
      ...adapter.environment(baseUrl, settings),
      NO_PROXY: bypass,
      no_proxy: bypass,
    },
  };
}
