import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Settings } from "../shared/settings.ts";

type Upstream =
  | { source: "direct"; url?: undefined }
  | { source: "environment" | "system" | "manual"; url: string };

function httpProxy(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return;
  const url = URL.parse(raw.includes("://") ? raw : `http://${raw}`);
  if (url && ["http:", "https:"].includes(url.protocol) && url.pathname === "/"
      && !url.search && !url.hash && url.port !== "0") return url.href;
}

export function macProxy(output: string): string | undefined {
  const values = new Map(Array.from(output.matchAll(/^\s*(HTTPS?\w+)\s+:\s+(\S+)\s*$/gm),
    ([, key, value]) => [key, value]));
  for (const scheme of ["HTTPS", "HTTP"]) {
    const host = values.get(`${scheme}Proxy`);
    const port = values.get(`${scheme}Port`);
    if (values.get(`${scheme}Enable`) !== "1" || !host || !port || !/^\d+$/.test(port)) continue;
    const address = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    const proxy = httpProxy(`http://${address}:${port}`);
    if (proxy) return proxy;
  }
}

async function systemProxy(): Promise<string | undefined> {
  if (process.platform !== "darwin") return;
  try {
    const { stdout } = await promisify(execFile)("/usr/sbin/scutil", ["--proxy"], { timeout: 600 });
    return macProxy(stdout);
  } catch {
    return;
  }
}

function bypass(target: string, entries: string): boolean {
  const url = new URL(target);
  const host = url.hostname;
  return entries.toLowerCase().split(/[\s,]+/).some((entry) => {
    if (entry === "*") return true;
    const port = entry.match(/:(\d+)$/)?.[1];
    if (port && port !== (url.port || "443")) return false;
    const name = entry.replace(/:\d+$/, "").replace(/^\*?\./, "");
    return !!name && (host === name || host.endsWith(`.${name}`));
  });
}

export async function resolveUpstream(
  settings: Pick<Settings, "target" | "upstreamMode" | "upstreamProxy">,
  env = process.env,
  detect = systemProxy,
): Promise<Upstream> {
  if (settings.upstreamMode === "direct") return { source: "direct" };
  if (settings.upstreamMode === "manual") {
    const url = httpProxy(settings.upstreamProxy);
    if (!url) throw new Error("Invalid upstream proxy");
    return { source: "manual", url };
  }
  // Explicit bili settings take precedence. Preserve NO_PROXY for auto-discovery
  // even though the chosen proxy is passed to bili as a single explicit URL.
  const explicit = httpProxy(env.BILI_UPSTREAM_PROXY);
  if (explicit) return { source: "environment", url: explicit };
  if (bypass(settings.target, [env.NO_PROXY, env.no_proxy].join(","))) return { source: "direct" };
  for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) {
    const url = httpProxy(env[key]);
    if (url) return { source: "environment", url };
  }
  const url = await detect();
  return url ? { source: "system", url } : { source: "direct" };
}
