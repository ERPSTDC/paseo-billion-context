import { z } from "zod";

const tokenValue = z.string().regex(/^(?:[1-9]\d{0,2}|[1-9]\d*\.\dK)$/);

export const statusNoticeSchema = z.object({
  raw: z.string(),
  tokens: tokenValue,
  total: z.int().positive(),
  sort: z.enum(["time", "size", "tool", "age"]),
  rows: z.array(z.object({
    ref: z.string(),
    tokens: tokenValue,
    tool: z.string(),
    note: z.enum(["", "aged", "newest", "protected"]),
  })).min(1),
  toolFilter: z.string(),
  percent: z.string(),
});

export type StatusNotice = z.infer<typeof statusNoticeSchema>;

const header = /^UNCOMPRESSED — (?:([\w.-]+): )?(\S+) \| ([1-9]\d{0,15}) msgs(?: \| ((?:100|[1-9]?\d)%) of visible)?$/;
const row = /^  (m\d{5,7}|\(unrefed\)) \(([^) ]+)\) ([\w.-]+)( .*)?$/;
const blank = /^[ \t]*$/;
const notes = new Map<string, StatusNotice["rows"][number]["note"]>([
  ["", ""],
  [" · aged — folds when a range spans it", "aged"],
  [" · newest — working memory", "newest"],
  [" · protected", "protected"],
]);

export function parseStatusNotice(text: string): StatusNotice | undefined {
  if (!text.includes("[acp-status]")) return;
  const lines = text.trim().replace(/^---[ \t]*\r?\n/, "").trimStart().split(/\r?\n/);
  let i = lines[0] === "📊 [ACP] acp_status result:" ? 1 : 0;
  if (lines[i++] !== "[acp-status]" || lines.pop() !== "[/acp-status]") return;

  const match = header.exec(lines[i++]);
  const sort = /^Sorted by (\w+)$/.exec(lines[i++]);
  if (!match || !sort || !blank.test(lines[i++])) return;
  const [, toolFilter = "", tokens, count, percent = ""] = match;
  if (Boolean(toolFilter) !== Boolean(percent)) return;

  const total = Number(count);
  const rows: StatusNotice["rows"] = [];
  while (i < lines.length && !blank.test(lines[i])) {
    const entry = row.exec(lines[i++]);
    if (!entry) return;
    const [, ref, tokens, tool, suffix = ""] = entry;
    const note = notes.get(suffix);
    if (note === undefined || (note && (ref !== "(unrefed)" || tool === "text"))) return;
    if (toolFilter && tool !== toolFilter) return;
    rows.push({ ref, tokens, tool, note });
  }

  // bili only prints a footer when the display limit omits rows.
  if (rows.length < total) {
    if (!blank.test(lines[i++]) || lines[i++] !== `${rows.length} of ${total} shown.`) return;
  }
  if (rows.length > total || i !== lines.length) return;
  return statusNoticeSchema.safeParse({
    raw: text, tokens, total, sort: sort[1], rows, toolFilter, percent,
  }).data;
}
