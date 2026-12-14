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

// A bili session can have a long report. Limit bytes, never follow a redirect,
// and keep reports, prompts, proxy addresses and session titles off the RPC wire.
function read(baseUrl: string, endpoint: string, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = get(baseUrl + "/__bili/" + endpoint, {
      signal: signal ?? AbortSignal.timeout(1600),
      agent: false,
    }, async (res) => {
      try {
        if (res.statusCode !== 200) throw new Error("Unexpected bili response");
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size > (endpoint === "health" ? 64 * 1024 : 4 * 1024 * 1024)) throw new Error("Response too large");
          chunks.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        res.destroy();
        reject(error);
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

export async function health(baseUrl: string, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(900);
  return read(baseUrl, "health", signal ? AbortSignal.any([signal, deadline]) : deadline)
    .then((v) => healthSchema.parse(v))
    .catch(() => null);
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
