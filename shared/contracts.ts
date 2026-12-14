import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const agentId = z.string().min(1).max(256);
const result = z.object({ ok: z.boolean() });
const session = z.object({
  id: z.string(),
  model: z.string(),
  requests: z.number(),
  contextTokens: z.number(),
  contextWindow: z.number(),
  blocks: z.number(),
  cacheHitPct: z.number().nullable(),
  cachedTokens: z.number(),
  lastSeen: z.string(),
});
export type Session = z.infer<typeof session>;

const status = z.object({
  enabled: z.boolean(),
  mode: z.enum(["managed", "external"]),
  baseUrl: z.string().nullable(),
  running: z.boolean(),
  paused: z.boolean(),
  upstreamSource: z.string(),
  error: z.string().nullable(),
  version: z.string().nullable(),
  sessionEnabled: z.boolean().nullable(),
  providerEnabled: z.boolean().optional(),
  route: z.enum(["injected", "skipped", "failed", "unknown"]),
  current: session.nullable(),
  sessions: z.array(session),
  blindTunnels: z.number(),
  unrecognizedPaths: z.number(),
  conflicts: z.number(),
  reportCount: z.number().nullable(),
  failOpen: z.boolean(),
});
export type Status = z.infer<typeof status>;

export const statusRpc = defineRpc({
  name: "proxy.status",
  input: z.object({ agentId: agentId.optional() }),
  output: status,
});
export const controlRpc = defineRpc({
  name: "proxy.control",
  input: z.object({ action: z.enum(["start", "stop", "restart"]) }),
  output: result,
});
export const sessionRpc = defineRpc({
  name: "proxy.session",
  input: z.object({ agentId, enabled: z.boolean().nullable() }),
  output: result,
});
