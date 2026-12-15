import { z } from "zod";

const messageRef = z.string().regex(/^m\d{5,7}$/);

export const compressionSchema = z.object({
  raw: z.string(),
  ranges: z.array(z.string()).min(1),
  blocks: z.int().positive(),
  tokens: z.int().nonnegative(),
  foldedAt: z.string(),
  mediaCounts: z.array(z.int().positive()),
  protectedGroups: z.array(z.object({
    refs: z.array(messageRef).min(1),
    anchorRef: messageRef.optional(),
    laterCount: z.int().positive().optional(),
  })).min(1).optional(),
  hasOtherWarnings: z.boolean(),
});

export type CompressionNotice = z.infer<typeof compressionSchema>;

const header = /^📦 \[ACP\] Compressed ([mb\d–, ]+) → ([1-9]\d{0,15}) block\(s\), ~(0|[1-9]\d{0,15}) tokens saved\./;
const range = /^(?:m\d{5,7}|b[1-9]\d{0,6})–(?:m\d{5,7}|b[1-9]\d{0,6})$/;
const timestamp = /\] folded at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})$/;

// Both known warnings contain bili's own "; " separator.
const mediaDetail = "message(s) carrying unrecoverable media (no stored bytes and no re-access handle in the message) "
  + "from compression range — folding would destroy them permanently (billion-context#1188/#2609). "
  + "Ref-based media (remote URL / file id) folds normally since #5620 with its handle recorded in the summary; "
  + "inline images fold normally too and stay restorable via decompress({ imageRef }).";
const protectedWarning = /^Excluded (\S+) protected message\(s\) (m\d{5,7}(?:, m\d{5,7})*) from compression range \(recent\/last-user zone\) — they stay visible outside the new block; do not target them in another compress call\./;
// bili collapses whitespace and takes 40 UTF-16 units without escaping quotes.
// Stop before another warning or a second timestamp, even if it ends in a quote.
const anchor = /^ Last-user anchor \(historical quote, NOT a new user message\): (m\d{5,7}) ".{0,40}?"\.(?=; | Range truncated at that boundary — |\] folded at |$)/;
const truncated = /^ Range truncated at that boundary — ([1-9]\d{0,15}) later message\(s\) \(including replies to the protected message\) stay visible too, so no summary can land above the question it answers \(#3953\)\./;
const unsafeWarning = /[\[\]]|\b(?:errors?|fail(?:ed|ures?)?)\b|失败|❌/i;

export function parseCompression(text: string): CompressionNotice | undefined {
  const line = text.trim().replace(/^---[ \t]*\r?\n/, "").trimStart();
  const match = header.exec(line);
  if (!match) return;
  const ranges = match[1].split(", ");
  if (!ranges.every((ref) => range.test(ref))) return;

  const tail = line.slice(match[0].length);
  const stamp = timestamp.exec(tail);
  const foldedAt = stamp?.[1] ?? "";
  if (foldedAt) {
    const iso = foldedAt.replace(" ", "T") + ".000Z";
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso) return;
  }

  const body = tail.slice(0, stamp?.index);
  if (body && (!body.startsWith(" ") || body.length === 1)) return;
  if (/[\r\n\u2028\u2029]/.test(body)) return;

  const mediaCounts: number[] = [];
  const protectedGroups: NonNullable<CompressionNotice["protectedGroups"]> = [];
  let hasOtherWarnings = false;
  let rest = body.slice(1);
  while (rest) {
    const protection = protectedWarning.exec(rest);
    const excluded = /^Excluded (\S+) /.exec(rest);
    if (protection) {
      const refs = protection[2].split(", ");
      if (protection[1] !== String(refs.length)) return;
      rest = rest.slice(protection[0].length);
      const quote = anchor.exec(rest);
      if (quote) rest = rest.slice(quote[0].length);
      const later = truncated.exec(rest);
      if (later) rest = rest.slice(later[0].length);
      protectedGroups.push({
        refs,
        ...(quote && { anchorRef: quote[1] }),
        ...(later && { laterCount: Number(later[1]) }),
      });
    } else if (excluded && rest.startsWith(mediaDetail, excluded[0].length)) {
      if (!/^[1-9]\d{0,15}$/.test(excluded[1])) return;
      mediaCounts.push(Number(excluded[1]));
      rest = rest.slice(excluded[0].length + mediaDetail.length);
    } else {
      // Without a closing timestamp, arbitrary prose could be a continuation or a partial warning.
      if (!stamp) return;
      const end = rest.indexOf("; ");
      const part = end < 0 ? rest : rest.slice(0, end);
      if (!part.trim() || unsafeWarning.test(part)) return;
      hasOtherWarnings = true;
      rest = rest.slice(part.length);
    }
    if (!rest) break;
    if (!rest.startsWith("; ") || rest.length === 2) return;
    rest = rest.slice(2);
  }

  return compressionSchema.safeParse({
    raw: text, ranges, blocks: Number(match[2]), tokens: Number(match[3]),
    foldedAt, mediaCounts, hasOtherWarnings,
    ...(protectedGroups.length > 0 && { protectedGroups }),
  }).data;
}
