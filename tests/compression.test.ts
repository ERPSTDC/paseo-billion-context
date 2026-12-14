import assert from "node:assert/strict";
import test from "node:test";
import { compressionSchema, parseCompression, type CompressionNotice } from "../client/compression.ts";

const time = "2000-02-29 01:02:03";
const stamp = `] folded at ${time}`;
const success = "📦 [ACP] Compressed m00001–m00009 → 1 block(s), ~250 tokens saved.";
const media = (count: number | string) =>
  `Excluded ${count} message(s) carrying unrecoverable media (no stored bytes and no re-access handle in the message) `
  + "from compression range — folding would destroy them permanently (billion-context#1188/#2609). "
  + "Ref-based media (remote URL / file id) folds normally since #5620 with its handle recorded in the summary; "
  + "inline images fold normally too and stay restorable via decompress({ imageRef }).";

test("parses a complete bili receipt and preserves repeated media counts in report order", () => {
  const ranges = ["m00001–m00009", "m00010–m00019", "m00020–m00029", "m00030–m00039"];
  const warnings = [13, 13, 12, 6].map(media).join("; ");
  const raw = `\n---\n\n📦 [ACP] Compressed ${ranges.join(", ")} → 4 block(s), ~123456 tokens saved. ${warnings}${stamp}\n`;
  const expected: CompressionNotice = {
    raw, ranges, blocks: 4, tokens: 123456, foldedAt: time, mediaCounts: [13, 13, 12, 6], hasOtherWarnings: false,
  };
  assert.deepEqual(parseCompression(raw), expected);
  assert.deepEqual(compressionSchema.parse(expected), expected);
});

test("accepts standalone receipts with or without folded time and a separate Markdown rule", () => {
  for (const prefix of ["", "\n  ", " \r\n---  \r\n\r\n ", "---\n"]) {
    for (const suffix of [stamp, ""]) {
      const raw = prefix + success + suffix + " \t\r\n";
      assert.deepEqual(parseCompression(raw), {
        raw, ranges: ["m00001–m00009"], blocks: 1, tokens: 250, foldedAt: suffix ? time : "",
        mediaCounts: [], hasOtherWarnings: false,
      });
    }
  }
  assert.deepEqual(parseCompression(`${success} ${media(3)}`)?.mediaCounts, [3]);
  const refold = "📦 [ACP] Compressed b2–b5 → 4 block(s), ~0 tokens saved.";
  assert.deepEqual(parseCompression(refold)?.ranges, ["b2–b5"]);
});

test("keeps the original text for unknown warnings, including mixed media reports", () => {
  const raw = `${success} ${media(7)}; Skipped range (m00003..m00004) — overlaps an earlier range; kept visible.`
    + `; ${media(2)}; Excluded 5 message(s) carrying unrecoverable media (different reason).${stamp}`;
  const notice = parseCompression(raw);
  assert.equal(notice?.raw, raw);
  assert.equal(notice?.hasOtherWarnings, true);
  assert.deepEqual(notice?.mediaCounts, [7, 2]);
  assert.equal(parseCompression(`${success} New warning.${stamp}`)?.hasOtherWarnings, true);
});

test("leaves failures, errors and other tools to the native renderer", () => {
  for (const raw of [
    "❌ [ACP] compress FAILED", "📦 [ACP] Compression no-op: nothing was folded.",
    "📤 [ACP] Decompressed b2", "📊 [ACP] acp_status result:", success.slice(3),
    `${success} Errors: invalid range${stamp}`, `${success} ${media(1)} Errors: partial${stamp}`,
    `${success} compress FAILED${stamp}`, `${success} ❌ error${stamp}`, `${success} 压缩失败${stamp}`,
    `${success} Failed to fold.`, `${success} Errors: partial`,
  ]) assert.equal(parseCompression(raw), undefined, raw);
});

test("rejects code, mixed messages, incomplete receipts and forged trailing content", () => {
  for (const raw of [
    "", "---", `Example: ${success}`, `> ${success}`, "```\n" + success + "\n```",
    `--- ${success}`, `----\n${success}`, `---\n---\n${success}`, `${success}\n${success}`,
    success.slice(0, -1), `${success}]`, `${success} Excluded 1 message(s)`, `${success} ordinary text.`,
    `${success} ${media(1).slice(0, -1)}`, `${success} ${media(1)}; ${stamp}`,
    `${success} \nMore text${stamp}`, `${success} More text\r\n${stamp}`, `${success} ${success}${stamp}`,
    `${success}${stamp} trailing`, `${success}${stamp}\ntrailing`, `${success}${stamp} fake${stamp}`,
    `${success}] forged${stamp}`, success + stamp.slice(0, -1), success + stamp.replace("2000", "2001"),
    success + stamp.replace("01:", "24:"), success + stamp + "Z",
  ]) assert.equal(parseCompression(raw), undefined, raw);
});

test("rejects malformed ranges and counts outside safe integer bounds", () => {
  for (const ref of ["", "m00001", "m00001–", "m00001-m00009", "bad–m00009", "m00001–m00009, "]) {
    assert.equal(parseCompression(success.replace("m00001–m00009", ref)), undefined);
  }
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(parseCompression(success.replace("250", String(max)))?.tokens, max);
  for (const count of ["-1", "1.5", "1e2", String(max + 1), "9".repeat(10000)]) {
    assert.equal(parseCompression(success.replace("1 block", count + " block")), undefined);
    assert.equal(parseCompression(success.replace("250", count)), undefined);
    assert.equal(parseCompression(`${success} ${media(count)}${stamp}`), undefined);
  }
  assert.equal(parseCompression(success.replace("1 block", "0 block")), undefined);
  assert.equal(parseCompression(`${success} ${media(0)}${stamp}`), undefined);
  assert.equal(parseCompression("📦 [ACP] Compressed " + "m00001–m00009, ".repeat(10000)), undefined);
});
