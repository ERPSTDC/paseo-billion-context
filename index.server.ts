import type { PluginServerContext } from "@getpaseo/plugin/server";
import { controlRpc, sessionRpc, statusRpc, type Status } from "./shared/contracts.ts";
import { DEFAULT_SETTINGS, settingsDefinition } from "./shared/settings.ts";
import { ProxyManager } from "./server/proxy.ts";
import { enabledFor, inject, overrideField, providers, sessionOverride } from "./server/providers.ts";
import { cliLaunch, directCodex } from "./server/launch.ts";
import { readMetrics } from "./server/metrics.ts";

const HOOK_TIMEOUT_MS = 8000;

export default function contribute(server: PluginServerContext) {
  const registration = server.registerSettings(settingsDefinition);
  const manager = new ProxyManager();
  const routes = new Map<string, Status["route"]>();
  let settings = DEFAULT_SETTINGS;
  let settingsError: string | null = null;
  let closed = false;
  let updated = false;

  // A host RPC may still resolve after a settings change or shutdown. Invalidate
  // both the proxy rewrite and the explicit Codex fallback for those opens.
  const pending = new Set<{ agentId: string; cancel: () => void }>();
  const cancelOpens = (agentId?: string) => {
    for (const open of pending) {
      if (agentId === undefined || agentId === open.agentId) {
        pending.delete(open);
        open.cancel();
      }
    }
  };

  const apply = async (state?: Awaited<ReturnType<typeof registration.read>>) => {
    if (closed) return;
    settings = state?.status === "ready" ? state.values : { ...DEFAULT_SETTINGS, enabled: false };
    settingsError = state?.status === "ready" ? null : "Check the Billion Context settings";
    await manager.configure(settings);
  };
  const unsubscribe = registration.subscribe((state) => {
    updated = true;
    cancelOpens();
    return apply(state);
  });
  const ready = registration.read().catch(() => undefined).then((state) => {
    if (!updated) return apply(state);
  });

  const removeHook = server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    const adapter = providers.get(request.provider);
    if (closed || !adapter || request.purpose !== "interactive") return;

    // Keep all work below Paseo's hook timeout, including slow host RPCs.
    // Late results cannot change the request or its routing record.
    const expires = performance.now() + HOOK_TIMEOUT_MS;
    const { promise: deadline, reject } = Promise.withResolvers<never>();
    const timer = setTimeout(() => reject(new Error("Proxy check timed out")), HOOK_TIMEOUT_MS);
    const open = { agentId: request.agentId, cancel: () => reject(new Error("Open cancelled")) };
    pending.add(open);
    const checkCurrent = () => {
      if (!pending.has(open) || performance.now() >= expires) throw new Error("Proxy check expired");
    };
    try {
      await Promise.race([ready, deadline]);
      checkCurrent();
      const selected = settings;
      if (!enabledFor(request, selected)) {
        routes.set(request.agentId, "skipped");
        return;
      }
      // The ACP launcher merges the provider env below the hook's env.
      // Never forward the full provider environment.
      const [baseUrl, providerEnv] = await Promise.race([Promise.all([
        manager.ensure(),
        paseo.config.get().then(({ config }) => config.providers[request.provider]?.env),
      ]), deadline]);
      checkCurrent();
      const result = inject(request, adapter, baseUrl, selected, providerEnv);
      if (adapter.cli) {
        if (request.wrap) throw new Error("Another plugin already wraps this launcher");
        const env = { ...process.env, ...(providerEnv as NodeJS.ProcessEnv), ...request.env };
        result.wrap = await Promise.race([cliLaunch(request.provider, baseUrl, env, selected.codexUpstream), deadline]);
        checkCurrent();
      }
      const proxy = manager.snapshot();
      if (!proxy.running || proxy.baseUrl !== baseUrl) {
        throw new Error("Proxy configuration changed");
      }
      routes.set(request.agentId, "injected");
      return result;
    } catch {
      if (closed || !enabledFor(request, settings)) return;
      if (pending.has(open)) routes.set(request.agentId, "failed");
      if (!settings.failOpen) throw new Error("Billion Context is unavailable. Check the proxy settings.");
      if (!pending.has(open)) return;
      if (request.provider === "codex" && settings.codexUpstream !== "configured" && !request.wrap) {
        // Explicit native routing must not silently fall back to a configured
        // gateway when the local proxy is stopped.
        try {
          const wrap = directCodex(settings.codexUpstream);
          console.warn("Billion Context unavailable. Opening Codex directly on the selected upstream.");
          return { ...request, wrap };
        } catch {
          console.warn("Billion Context cannot select the Codex upstream without Node. Using the original configuration.");
          return;
        }
      }
      console.warn("Billion Context unavailable. Opening the session with its original configuration.");
    } finally {
      pending.delete(open);
      clearTimeout(timer);
    }
  });
  const removeClose = server.addHook("agent.close.after", async ({ agent }) => {
    cancelOpens(agent.id);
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
    if (closed || !settings.enabled || settings.mode !== "managed") return { ok: false };
    try {
      if (action !== "start") cancelOpens();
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
      ...metrics,
      ...after,
      enabled: settings.enabled,
      mode: settings.mode,
      error: settingsError ?? after.error ?? metrics.error,
      sessionEnabled: sessionOverride(agent?.metadata),
      providerEnabled: agent ? providers.get(agent.provider)?.enabled(settings) ?? false : undefined,
      route: (agentId && routes.get(agentId)) || "unknown",
      failOpen: settings.failOpen,
    };
  });

  return async () => {
    closed = true;
    cancelOpens();
    removeHook();
    removeClose();
    await Promise.all([unsubscribe(), manager.dispose()]);
  };
}
