import type { PluginServerContext } from "@getpaseo/plugin/server";
import { controlRpc, sessionRpc, statusRpc, type Status } from "./shared/contracts.ts";
import { DEFAULT_SETTINGS, settingsDefinition } from "./shared/settings.ts";
import { ProxyManager } from "./server/proxy.ts";
import { enabledFor, inject, overrideField, providers, sessionOverride } from "./server/providers.ts";
import { cliLaunch, directCodex } from "./server/launch.ts";
import { readMetrics } from "./server/metrics.ts";

export default function contribute(server: PluginServerContext) {
  const registration = server.registerSettings(settingsDefinition);
  const manager = new ProxyManager();
  const routes = new Map<string, Status["route"]>();
  let settings = DEFAULT_SETTINGS;
  let settingsError: string | null = null;
  let closed = false;
  let updated = false;

  const apply = async (state?: Awaited<ReturnType<typeof registration.read>>) => {
    if (closed) return;
    settings = state?.status === "ready" ? state.values : { ...DEFAULT_SETTINGS, enabled: false };
    settingsError = state?.status === "ready" ? null : "Check the Billion Context settings";
    await manager.configure(settings);
  };
  const unsubscribe = registration.subscribe((state) => {
    updated = true;
    return apply(state);
  });
  const ready = registration.read().catch(() => undefined).then((state) => {
    if (!updated) return apply(state);
  });

  const removeHook = server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    const adapter = providers.get(request.provider);
    if (!adapter || request.purpose !== "interactive") return;

    // Keep all work below Paseo's hook timeout, including slow host RPCs.
    // Late results cannot change the request or its routing record.
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Proxy check timed out")), 8000);
    });
    try {
      await Promise.race([ready, deadline]);
      const selected = settings;
      if (closed || !enabledFor(request, selected)) {
        routes.set(request.agentId, "skipped");
        return;
      }
      // The ACP launcher merges the provider env below the hook's env.
      // Never forward the full provider environment.
      const [baseUrl, providerEnv] = await Promise.race([Promise.all([
        manager.ensure(),
        paseo.config.get().then(({ config }) => config.providers[request.provider]?.env),
      ]), deadline]);
      const result = inject(request, adapter, baseUrl, selected, providerEnv);
      if (adapter.cli) {
        if (request.wrap) throw new Error("Another plugin already wraps this launcher");
        const env = { ...process.env, ...(providerEnv as NodeJS.ProcessEnv), ...request.env };
        result.wrap = await Promise.race([cliLaunch(request.provider, baseUrl, env, selected.codexUpstream), deadline]);
      }
      const proxy = manager.snapshot();
      if (closed || selected !== settings || !proxy.running || proxy.baseUrl !== baseUrl) {
        throw new Error("Proxy configuration changed");
      }
      routes.set(request.agentId, "injected");
      return result;
    } catch {
      routes.set(request.agentId, "failed");
      if (!settings.failOpen) throw new Error("Billion Context is unavailable. Check the proxy settings.");
      if (request.provider === "codex" && settings.codexUpstream !== "configured"
          && !request.wrap && enabledFor(request, settings) && process.platform !== "win32") {
        // Explicit native routing must not silently fall back to a configured
        // gateway when the local proxy is stopped.
        console.warn("Billion Context unavailable. Opening Codex directly on the selected upstream.");
        return { ...request, wrap: directCodex(settings.codexUpstream) };
      }
      console.warn("Billion Context unavailable. Opening the session with its original configuration.");
    } finally {
      clearTimeout(timer!);
    }
  });
  const removeClose = server.addHook("agent.close.after", async ({ agent }) => {
    routes.delete(agent.id);
  });

  server.handle(sessionRpc, async ({ agentId, enabled }, { paseo }) => {
    const handle = paseo.agents.ref(agentId);
    const snapshot = await handle.refresh();
    if (!snapshot || !providers.has(snapshot.agent.provider)) return { ok: false };
    await handle.setMetadata({ [overrideField]: enabled });
    return { ok: true };
  });
  server.handle(controlRpc, async ({ action }) => {
    await ready;
    if (!settings.enabled || settings.mode !== "managed") return { ok: false };
    try {
      await manager.control(action);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
  server.handle(statusRpc, async ({ agentId }, { paseo }): Promise<Status> => {
    await ready;
    const agent = agentId ? (await paseo.agents.ref(agentId).refresh().catch(() => null))?.agent : null;
    const conversationId = agent && providers.get(agent.provider)?.conversationId(agent.persistence);
    const selected = settings;
    const proxy = manager.snapshot();
    const metrics = await readMetrics(proxy.running ? proxy.baseUrl : null, agentId ? conversationId ?? null : undefined);
    const after = manager.snapshot();
    if (settings !== selected || proxy.running !== after.running || proxy.baseUrl !== after.baseUrl) {
      throw new Error("Proxy state changed. Refresh to retry.");
    }
    return {
      ...proxy,
      ...metrics,
      enabled: settings.enabled,
      mode: settings.mode,
      error: settingsError ?? proxy.error ?? metrics.error,
      sessionEnabled: sessionOverride(agent?.metadata),
      providerEnabled: agent ? providers.get(agent.provider)?.enabled(settings) ?? false : undefined,
      route: (agentId && routes.get(agentId)) || "unknown",
      failOpen: settings.failOpen,
    };
  });

  return async () => {
    closed = true;
    removeHook();
    removeClose();
    await Promise.all([unsubscribe(), manager.dispose()]);
  };
}
