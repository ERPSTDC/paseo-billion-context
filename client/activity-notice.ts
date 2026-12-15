import { z } from "zod";

const blockId = z.string().regex(/^b[1-9]\d{0,8}$/);
const tokens = z.string().regex(/^(?:0|[1-9]\d{0,2}|[1-9]\d{0,12}\.\dK)$/);
const count = z.int().positive();
const block = z.object({
  id: blockId,
  tier: z.string().regex(/^T[123]$/),
  original: tokens,
  summary: tokens,
  count,
  age: z.int().nonnegative(),
  generation: z.string().regex(/^(?:young|old)?$/),
  nested: z.array(blockId),
  topic: z.string().min(1),
});

export const activityNoticeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("blocks"),
    raw: z.string(),
    total: count,
    original: tokens,
    summary: tokens,
    rows: z.array(block).min(1),
    surface: z.string().optional(),
    tiers: z.string().optional(),
  }),
  z.object({
    kind: z.literal("search"),
    raw: z.string(),
    query: z.string().min(1),
    count,
    originals: z.boolean(),
  }),
  z.object({
    kind: z.literal("expand"),
    raw: z.string(),
    id: blockId,
    count,
    full: z.boolean(),
    range: z.string().regex(/^m\d{5,7}–m\d{5,7}$/).optional(),
  }),
]);

export type ActivityNotice = z.infer<typeof activityNoticeSchema>;

const title = "📊 [ACP] acp_status result:";
const surfaceLine = /^ACTIVE SURFACE: (.+)$/;
const pack = /^pack=[\w.-]+(?: v[\w.-]+)?$/;
const host = /^host=[\w.-]+(?: \d+\.\d+\.\d+(?:[-+][\w.-]+)?(?: \([\w.-]+\))?)?$/;
const header = /^COMPRESSED — ([1-9]\d{0,15}) blocks \| (\S+) original → (\S+) summary$/;
const tierUsage = /^Tier usage: (.+)$/;
const tierPart = /^(T[123]): (\S+) \(([1-9]\d{0,15}) blocks\)$/;
const row = /^  (\S+) \((\S+)\)  ([\d.K]+)→([\d.K]+)  ([1-9]\d{0,15}) msgs(?:  age=(0|[1-9]\d{0,15}) (young|old))?(?: nested=\[(b[1-9]\d{0,8}(?:,b[1-9]\d{0,8})*)\])?$/;
const topicLine = /^    "(.+)"$/;

// Tier counts describe all blocks, including any omitted by the display limit.
function validTiers(tiers: string, total: number, rows: z.infer<typeof block>[]): boolean {
  const parts = tiers.split(" | ", 4);
  if (parts.length < 2 || parts.length > 3) return false;
  let previous = "";
  let sum = 0;
  const remaining = new Map<string, number>();
  for (const part of parts) {
    const match = tierPart.exec(part);
    if (!match || match[1] <= previous || !tokens.safeParse(match[2]).success) return false;
    previous = match[1];
    remaining.set(match[1], Number(match[3]));
    sum += Number(match[3]);
  }
  if (sum !== total) return false;
  for (const { tier } of rows) {
    const left = remaining.get(tier);
    if (!left) return false;
    remaining.set(tier, left - 1);
  }
  return true;
}

function parseBlocks(raw: string, body: string): ActivityNotice | undefined {
  const lines = body.split(/\r?\n/);
  let i = lines[0] === title ? 1 : 0;
  if (lines[i++] !== "[acp-status]" || lines.pop() !== "[/acp-status]") return;

  const surface = surfaceLine.exec(lines[i])?.[1];
  if (surface) {
    const parts = surface.split(" | ", 3);
    if (pack.test(parts[0])) parts.shift();
    if (parts.length > 1 || (parts.length === 1 && !host.test(parts[0]))) return;
    i++;
    if (lines[i++] !== "") return;
  }
  const match = header.exec(lines[i++]);
  if (!match) return;
  const total = Number(match[1]);
  const tiers = tierUsage.exec(lines[i])?.[1];
  if (tiers) i++;
  if (lines[i++] !== "") return;

  const rows: z.infer<typeof block>[] = [];
  const ids = new Set<string>();
  while (i < lines.length && lines[i] !== "") {
    const entry = row.exec(lines[i++]);
    const topic = topicLine.exec(lines[i++])?.[1];
    if (!entry || !topic?.trim()) return;
    const [, id, tier, original, summary, size, age = "0", generation = "", children] = entry;
    const nested = children ? children.split(",") : [];
    if (ids.has(id) || nested.includes(id) || new Set(nested).size !== nested.length) return;
    ids.add(id);
    rows.push({ id, tier, original, summary, count: Number(size), age: Number(age), generation, nested, topic });
  }
  if (rows.length < total) {
    if (lines[i++] !== "" || lines[i++] !== `${rows.length} of ${total} shown.`) return;
  }
  if (rows.length > total || i !== lines.length || (tiers && !validTiers(tiers, total, rows))) return;
  return activityNoticeSchema.safeParse({
    kind: "blocks", raw, total, original: match[2], summary: match[3], rows,
    ...(surface && { surface }), ...(tiers && { tiers }),
  }).data;
}

const search = /^🔍 \[ACP\] Found ([1-9]\d{0,15}) block\(s\) for "([^"\r\n\u2028\u2029]+)":$/;
const originals = /^🔍 \[ACP\] Found 0 summary block\(s\) for "([^"\r\n\u2028\u2029]+)" — but ([1-9]\d{0,15}) folded original\(s\) match:$/;
const expand = /^📤 \[ACP\] Block (\S+) content — ([1-9]\d{0,15}) item\(s\)(, full)?$/;
const restore = /^📤 \[ACP\] decompress (\S+) (m\d{5,7})–(m\d{5,7}): restored ([1-9]\d{0,15}) item\(s\) — full content follows$/;

export function parseActivityNotice(text: string): ActivityNotice | undefined {
  if (!text.includes("[ACP]") && !text.includes("[acp-status]")) return;
  // Only strip blank lines and one separator. Keep indented code examples intact.
  const body = text.replace(/^(?:[ \t]*\r?\n)*(?:---(?:[ \t]*\r?\n)+)?/, "").trimEnd();
  if (body.startsWith(title) || body.startsWith("[acp-status]")) return parseBlocks(text, body);

  const hit = search.exec(body);
  const folded = originals.exec(body);
  const query = hit?.[2] ?? folded?.[1];
  if (query?.trim()) {
    return activityNoticeSchema.safeParse({
      kind: "search", raw: text, query, count: Number(hit?.[1] ?? folded?.[2]), originals: !!folded,
    }).data;
  }
  const whole = expand.exec(body);
  if (whole) {
    return activityNoticeSchema.safeParse({
      kind: "expand", raw: text, id: whole[1], count: Number(whole[2]), full: !!whole[3],
    }).data;
  }
  const part = restore.exec(body);
  if (!part) return;
  const [, id, start, end, size] = part;
  const first = Number(start.slice(1));
  const last = Number(end.slice(1));
  if (!first || Number(size) > last - first + 1) return;
  return activityNoticeSchema.safeParse({
    kind: "expand", raw: text, id, count: Number(size), full: true, range: `${start}–${end}`,
  }).data;
}
