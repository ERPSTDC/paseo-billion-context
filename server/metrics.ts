import { get } from "node:http";
import { z } from "zod";
import type { Session } from "../shared/contracts.ts";

const count = z.number().nonnegative().catch(0);
const rawSession = z.object({
  id: z.string().min(1).max(256),
  lastModel: z.string().max(256).catch(""),
  requests: count,
  contextTokens: count,
  contextWindow: count,
  blocks: count,
  cacheHitPct: z.number().min(0).max(100).nullable().catch(null),
  cachedTokens: count,
  lastSeen: z.string().max(64).catch(""),
}).transform(({ lastModel, ...row }): Session => ({ ...row, model: lastModel }));

const statsSchema = z.object({
  sessions: z.array(z.unknown()),
  blindTunnels: z.object({ total: count }).optional(),
  unrecognizedPaths: z.object({ total: count }).optional(),
  conflicts: z.object({ events: count }).optional(),
});

const reportsSchema = z.object({ reports: z.array(z.unknown()) });
const statusSchema = z.object({ inFlight: z.number().int().nonnegative() });
const RPC_TIMEOUT_MS = 1600;
const invalid = new Error("Invalid bili response");
const starting = new Error("bili starting");

// A bili session can have a long report. Limit bytes, never follow a redirect,
// and keep reports, prompts, proxy addresses and session titles off the RPC wire.
function read(baseUrl: string, endpoint: string, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = get(baseUrl + "/__bili/" + endpoint, {
      signal: signal ?? AbortSignal.timeout(RPC_TIMEOUT_MS),
      agent: false,
    }, async (res) => {
      try {
        if (endpoint === "health" && res.statusCode === 503) throw starting;
        if (res.statusCode !== 200) throw invalid;
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size > (endpoint === "health" ? 64 * 1024 : 4 * 1024 * 1024)) throw invalid;
          chunks.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        res.destroy();
        reject(error instanceof SyntaxError ? invalid : error);
      }
    });
    req.on("error", reject);
  });
}

const healthSchema = z.object({
  ok: z.literal(true),
  version: z.string().min(1).max(64),
  pid: z.number().int().positive(),
  instanceId: z.string().min(1).max(256),
});

type HealthResult = z.infer<typeof healthSchema> | {
  ok: false;
  kind: "timeout" | "refused" | "aborted" | "starting" | "invalid" | "network";
};

async function readHealth(baseUrl: string, signal?: AbortSignal) {
  const data = await read(baseUrl, "health", signal);
  if (data && typeof data === "object" && "starting" in data && data.starting === true) throw starting;
  const parsed = healthSchema.safeParse(data);
  if (!parsed.success) throw invalid;
  return parsed.data;
}

function withTimeout(timeoutMs: number, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

export async function probeHealth(baseUrl: string, timeoutMs: number, signal?: AbortSignal): Promise<HealthResult> {
  if (signal?.aborted) return { ok: false, kind: "aborted" };
  if (timeoutMs <= 0) return { ok: false, kind: "timeout" };
  try {
    return await readHealth(baseUrl, withTimeout(timeoutMs, signal));
  } catch (error) {
    if (signal?.aborted) return { ok: false, kind: "aborted" };
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ABORT_ERR" || code === "ETIMEDOUT") return { ok: false, kind: "timeout" };
    if (code === "ECONNREFUSED") return { ok: false, kind: "refused" };
    if (error === starting) return { ok: false, kind: "starting" };
    if (error === invalid) return { ok: false, kind: "invalid" };
    return { ok: false, kind: "network" };
  }
}

export async function readInFlight(baseUrl: string, timeoutMs: number, signal?: AbortSignal): Promise<number | null> {
  if (signal?.aborted || timeoutMs <= 0) return null;
  try {
    const data = await read(baseUrl, "status", withTimeout(timeoutMs, signal));
    return statusSchema.parse(data).inFlight;
  } catch {
    // Unknown activity must never be interpreted as an idle proxy.
    return null;
  }
}

export async function health(baseUrl: string, signal?: AbortSignal) {
  // An explicit signal owns the deadline. Panel reads use the bounded RPC default.
  return readHealth(baseUrl, signal).catch(() => null);
}

// undefined requests the host overview. null means an agent has no persisted ID yet.
export async function readMetrics(baseUrl: string | null, conversationId?: string | null) {
  const empty = {
    version: null, sessions: [] as Session[], current: null, reportCount: null,
    blindTunnels: 0, unrecognizedPaths: 0, conflicts: 0, running: false,
    error: null as string | null,
  };
  if (!baseUrl) return empty;
  const query = conversationId ? "?session=" + encodeURIComponent(conversationId) : "";
  const [info, stats, reports] = await Promise.all([
    health(baseUrl),
    read(baseUrl, "stats").then((v) => statsSchema.parse(v)).catch(() => null),
    conversationId === null ? null
      : read(baseUrl, "cache-report" + query).then((v) => reportsSchema.parse(v)).catch(() => null),
  ]);
  if (!info) return { ...empty, error: "bili health check failed" };
  const sessions = (stats?.sessions ?? []).flatMap((item) => {
    const parsed = rawSession.safeParse(item);
    return parsed.success && (conversationId === undefined || parsed.data.id === conversationId)
      ? [parsed.data] : [];
  }).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));

  return {
    running: true,
    version: info.version,
    sessions: conversationId === undefined ? sessions.slice(0, 5) : [],
    current: conversationId ? sessions[0] ?? null : null,
    reportCount: reports?.reports.length ?? null,
    blindTunnels: stats?.blindTunnels?.total ?? 0,
    unrecognizedPaths: stats?.unrecognizedPaths?.total ?? 0,
    conflicts: stats?.conflicts?.events ?? 0,
    error: stats ? null : "bili statistics unavailable",
  };
}
