import { z } from "zod";

export const compressionSchema = z.object({
  raw: z.string(),
  ranges: z.array(z.string()).min(1),
  blocks: z.int().positive(),
  tokens: z.int().nonnegative(),
  foldedAt: z.string(),
  mediaCounts: z.array(z.int().positive()),
  hasOtherWarnings: z.boolean(),
});

export type CompressionNotice = z.infer<typeof compressionSchema>;

const header = /^📦 \[ACP\] Compressed ([mb\d–, ]+) → ([1-9]\d{0,15}) block\(s\), ~(0|[1-9]\d{0,15}) tokens saved\./;
const range = /^(?:m\d{5,7}|b[1-9]\d{0,6})–(?:m\d{5,7}|b[1-9]\d{0,6})$/;
const timestamp = /\] folded at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})$/;

// bili joins warnings with "; ". The media warning itself spans two such parts.
const mediaDetail = "message(s) carrying unrecoverable media (no stored bytes and no re-access handle in the message) "
  + "from compression range — folding would destroy them permanently (billion-context#1188/#2609). "
  + "Ref-based media (remote URL / file id) folds normally since #5620 with its handle recorded in the summary";
const mediaContinuation = "inline images fold normally too and stay restorable via decompress({ imageRef }).";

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
  if (body && !body.startsWith(" ")) return;
  if (/[\r\n\u2028\u2029\[\]]|\b(?:errors?|fail(?:ed|ures?)?)\b|失败|❌/i.test(body)) return;

  const mediaCounts: number[] = [];
  let hasOtherWarnings = false;
  const parts = body ? body.slice(1).split("; ") : [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.trim()) return;
    const excluded = /^Excluded (\S+) /.exec(part);
    if (excluded && part.slice(excluded[0].length) === mediaDetail && parts[i + 1] === mediaContinuation) {
      if (!/^[1-9]\d{0,15}$/.test(excluded[1])) return;
      mediaCounts.push(Number(excluded[1]));
      i++;
    } else {
      // Without a closing timestamp, arbitrary prose could be a continuation or a partial warning.
      if (!stamp) return;
      hasOtherWarnings = true;
    }
  }

  return compressionSchema.safeParse({
    raw: text, ranges, blocks: Number(match[2]), tokens: Number(match[3]),
    foldedAt, mediaCounts, hasOtherWarnings,
  }).data;
}
