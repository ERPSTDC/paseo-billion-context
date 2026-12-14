import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Settings } from "../shared/settings.ts";
import { health } from "./metrics.ts";
import { resolveUpstream } from "./upstream.ts";

const HOST = "127.0.0.1";
const UNHEALTHY = "bili health check failed";

function externalOrigin(raw: string): string {
  const url = URL.parse(raw);
  if (!url || url.protocol !== "http:" || ![HOST, "localhost", "[::1]"].includes(url.hostname)
      || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port === "0") {
    throw new Error("Invalid external URL");
  }
  // Avoid a second DNS lookup by the provider when the user entered localhost.
  if (url.hostname === "localhost") url.hostname = HOST;
  return url.origin;
}

// Probe even an explicitly configured port. Never attach to a listener we didn't spawn.
function availablePort(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, HOST, () => {
      const address = probe.address();
      probe.close(() => {
        if (address && typeof address !== "string") resolve(address.port);
        else reject();
      });
    });
  });
}

function launchKey(s: Settings) {
  return JSON.stringify(s.mode === "external"
    ? [s.mode, s.externalUrl]
    : [s.mode, s.port, s.binary, s.upstreamMode, s.upstreamProxy, s.target, s.modelWindows, s.modelMaxOutputs]);
}

export class ProxyManager {
  private settings?: Settings;
  private child?: ChildProcess;
  private port = 0;
  private disposed = false;
  private timer?: NodeJS.Timeout;
  private queue = Promise.resolve();
  private checking?: Promise<string>;
  private failures = 0;
  private retryAt = 0;
  private state = {
    baseUrl: null as string | null,
    running: false,
    paused: false,
    upstreamSource: "direct",
    error: null as string | null,
  };

  snapshot() {
    return { ...this.state };
  }

  // Settings, RPC actions and hooks share a single owner. A failed operation
  // must release the queue so a later start/reconfiguration can recover.
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.then(() => {}, () => {});
    return result;
  }

  configure(settings: Settings): Promise<void> {
    this.checking = undefined;
    return this.serial(async () => {
      if (this.disposed) return;
      const previous = this.settings;
      this.settings = settings;
      if (!previous || previous.mode !== settings.mode || !previous.enabled) this.state.paused = false;
      if (!previous || previous.port !== settings.port) this.port = settings.port;
      if (!settings.enabled || !previous || launchKey(previous) !== launchKey(settings)) {
        await this.stop();
        this.state.upstreamSource = settings.mode === "external" ? "external" : "direct";
      }
      // A missing executable or offline external service must not prevent
      // registration. The hook chooses how to handle these errors in ensure().
      if (settings.enabled && !this.state.paused) await this.check().catch(() => {});
    });
  }

  ensure(): Promise<string> {
    if (!this.checking) {
      const check = this.serial(() => this.check()).finally(() => {
        if (this.checking === check) this.checking = undefined;
      });
      this.checking = check;
    }
    return this.checking;
  }

  control(action: "start" | "stop" | "restart"): Promise<void> {
    this.checking = undefined;
    return this.serial(async () => {
      if (this.disposed || !this.settings?.enabled) throw new Error("Proxy disabled");
      if (this.settings.mode === "external") throw new Error("External proxy is read-only");
      this.state.paused = action === "stop";
      if (action !== "start") await this.stop();
      this.retryAt = 0;
      if (action !== "stop") await this.check();
    });
  }

  async dispose() {
    // Interrupt startup immediately. Paseo allows 2 seconds for plugin cleanup.
    this.disposed = true;
    await Promise.all([this.stop(), this.queue]);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (this.disposed || this.state.paused || !this.settings?.enabled) return;
    this.timer = setTimeout(() => void this.ensure().catch(() => {}), ms);
    this.timer.unref();
  }

  private async check(): Promise<string> {
    const settings = this.settings;
    if (!settings?.enabled || this.disposed) throw new Error("Proxy disabled");
    if (this.state.paused) throw new Error("Proxy stopped");
    const remaining = this.retryAt - Date.now();
    if (remaining > 0) {
      this.schedule(remaining);
      throw new Error(this.state.error ?? UNHEALTHY);
    }
    try {
      if (settings.mode === "external") {
        this.state.baseUrl = externalOrigin(settings.externalUrl);
        if (!await health(this.state.baseUrl, AbortSignal.timeout(800))) throw new Error(UNHEALTHY);
      } else if (!this.child) {
        await this.launch(settings);
      } else {
        const child = this.child;
        const data = await health(this.state.baseUrl!, AbortSignal.timeout(800));
        if (!data || data.pid !== child.pid || this.child !== child) {
          // Avoid killing an active process over one missed heartbeat.
          if (this.failures >= 1) await this.terminate();
          throw new Error(UNHEALTHY);
        }
      }
      if (this.disposed || !this.state.baseUrl) throw new Error("Proxy disabled");
      this.state.running = true;
      this.state.error = null;
      this.failures = this.retryAt = 0;
      this.schedule(10_000);
      return this.state.baseUrl;
    } catch (error) {
      this.state.running = false;
      if (this.disposed) throw new Error("Proxy disabled");
      this.state.error = error instanceof Error ? error.message : UNHEALTHY;
      const ms = Math.min(30_000, 1000 * 2 ** this.failures++);
      this.retryAt = Date.now() + ms;
      this.schedule(ms);
      throw new Error(this.state.error);
    }
  }

  private async launch(settings: Settings) {
    const upstream = await resolveUpstream(settings);
    this.state.upstreamSource = upstream.source;
    const port = await availablePort(this.port).catch(() => { throw new Error("Port unavailable"); });
    if (this.disposed) throw new Error("Proxy disabled");
    const baseUrl = `http://${HOST}:${port}`;
    const env = {
      ...process.env,
      PATH: [process.env.PATH, join(homedir(), ".local", "bin")].filter(Boolean).join(delimiter),
      BILI_PARENT_PID: String(process.pid),
      BILI_STRICT_PORT: "1",
      BILI_LAUNCHER_LANE: "paseo",
      BILI_LAUNCH_TOKEN: "",
      BILI_LAUNCHER_MODEL_WINDOWS: settings.modelWindows,
      BILI_LAUNCHER_MODEL_MAX_OUTPUTS: settings.modelMaxOutputs,
      BILI_UPSTREAM_PROXY: upstream.url ?? "",
      BILI_UPSTREAM_PROXY_MODE: upstream.url ? "manual" : "direct",
    };
    const args = ["start", "--host", HOST, "--port", String(port), "--no-auto-update", "--no-passthrough"];
    let child: ChildProcess;
    try {
      child = spawn(settings.binary, args, { env, stdio: "ignore", windowsHide: true });
    } catch {
      throw new Error("Cannot launch bili");
    }
    child.on("error", () => {}); // spawn failures are also reported via close / absent PID
    if (!child.pid) throw new Error("Cannot launch bili");
    this.child = child;
    child.once("close", () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.state.baseUrl = null;
      this.state.running = false;
      this.state.error = "bili exited";
      this.schedule(1000);
    });
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (this.child !== child) throw new Error("bili exited");
      const data = await health(baseUrl, AbortSignal.timeout(450));
      if (data && this.child === child && data.pid === child.pid) {
        // Pin the first successful auto port: live ACP clients retain this URL.
        this.port = port;
        this.state.baseUrl = baseUrl;
        return;
      }
      await delay(80);
    }
    await this.terminate();
    throw new Error("bili startup timed out");
  }

  private async stop() {
    clearTimeout(this.timer);
    this.failures = this.retryAt = 0;
    this.state.error = null;
    await this.terminate();
  }

  private async terminate() {
    const child = this.child;
    this.child = undefined;
    this.state.baseUrl = null;
    this.state.running = false;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => child.kill("SIGKILL"), 1250);
      child.once("close", () => {
        clearTimeout(force);
        resolve();
      });
      child.kill("SIGTERM");
    });
  }
}
