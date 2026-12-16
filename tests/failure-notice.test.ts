import assert from "node:assert/strict";
import test from "node:test";
import { failureNoticeSchema, parseFailureNotice, type FailureNotice } from "../client/failure-notice.ts";
import { sampleFailure } from "./fixtures/failure.ts";

const expected: FailureNotice = {
  raw: sampleFailure, startRef: "m00018", endRef: "m00024", deadRefs: ["m00018"],
  cause: "content-changed", rangeCount: 2,
};
const [receipt, echo] = sampleFailure.split(" Errors: ");
const recovery = /Current compressible ranges .*?listed here\./;
const cause = /\[cause: [^\]]+\] /;

// Keep the official echo valid when testing a change to the first 200 characters.
function withEcho(body: string): string {
  return `${body} Errors: ${body.split("FAILED: ")[1].slice(0, 200)}…`;
}

test("accepts a complete standalone receipt, retaining the original separator and line breaks", () => {
  assert.equal(echo.length, 201);
  assert.equal(withEcho(receipt), sampleFailure);
  const wrapped = sampleFailure.replace("FAILED: ", "FAILED:\n").replace(" [Context", "\n[Context")
    .replace(" Current compressible", "\nCurrent compressible").replace(" m00027", "\n  m00027")
    .replace(" Errors: ", "\nErrors: ");
  for (const raw of [sampleFailure, `\n---\n\n${sampleFailure}\n`, `\r\n---  \r\n${wrapped.replaceAll("\n", "\r\n")}\r\n`]) {
    const parsed = parseFailureNotice(raw);
    assert.deepEqual(parsed, { ...expected, raw });
    assert.deepEqual(failureNoticeSchema.parse(parsed), parsed);
  }
});

test("keeps the example range separate from all dead refs in a batch and reports the cause code", () => {
  const raw = withEcho(receipt.replace("refs m00018 are", "refs m00018, m00024, m100000, m1234567 are")
    .replace("request=0/1", "request=0/3").replaceAll("m00060", "m1234568")
    .replace(cause, "[cause: substrate-destruction — host-native compaction or bulk client-side history rewrite landed outside bili's knowledge (#1729/#2193); structural, report it] "));
  assert.deepEqual(parseFailureNotice(raw), {
    ...expected, raw, deadRefs: ["m00018", "m00024", "m100000", "m1234567"], cause: "substrate-destruction",
  });
});

test("allows a missing cause, no active blocks and bili's optional candidate notes", () => {
  const raw = sampleFailure.replace(cause, "")
    .replace(" and 2 active block(s) (their folded refs sit inside the same range)", "")
    .replace("1 user msg", "2 user msgs  ⚠️ NOT recommended unless you are certain.");
  assert.deepEqual(parseFailureNotice(raw), { ...expected, raw, cause: "unknown" });
});

test("reads the candidate count independently of snapshot and request counts", () => {
  for (const rangeCount of [1, 37]) {
    const rows = Array.from({ length: rangeCount }, (_, i) => {
      const ref = `m${100000 + i * 3}`;
      return `${ref}–${ref}  1 msgs  2.8K [tool 100% | text 0%]`;
    });
    const raw = sampleFailure.replaceAll("m00060", "m100200").replace("42 message(s)", "91 message(s)")
      .replace(/\(2, oldest first\): .*? Do not repeat/, `(${rangeCount}, oldest first): ${rows.join(" ")} Do not repeat`);
    assert.deepEqual(parseFailureNotice(raw), { ...expected, raw, rangeCount });
    assert.equal(parseFailureNotice(raw.replace(rows[0], "")), undefined);
  }
});

test("uses zero only for explicit live no-range hints", () => {
  for (const hint of [
    "No eligible message ranges are available now; continue the task without compressing. Recheck acp_status after the context changes.",
    "No eligible raw-message ranges remain. A block-distillation nudge is active; call acp_status to inspect its target blocks before requesting a block merge. Do not repeat the rejected message range.",
  ]) {
    const raw = sampleFailure.replace(recovery, hint);
    assert.deepEqual(parseFailureNotice(raw), { ...expected, raw, rangeCount: 0 });
  }
  for (const hint of [
    "", "No eligible message ranges are available now;",
    "Current compression eligibility could not be determined. Call acp_status before retrying; do not repeat the rejected range blindly.",
    "Current compressible ranges from the last compression check (use these refs exactly as listed; recheck acp_status if one is rejected): Compressible ranges (1, oldest first): m00003–m00006  4 msgs  1.2K [tool 75% | text 25%] Do not repeat the rejected call unchanged.",
  ]) assert.equal(parseFailureNotice(sampleFailure.replace(recovery, hint)), undefined);
});

test("leaves ordinary messages, examples, mixed text and other failures untouched", () => {
  for (const raw of [
    "", "hello".repeat(20_000), "❌ [ACP] Compression FAILED: cancelled. Nothing compressed.",
    "Before\n" + sampleFailure, sampleFailure + "\nAfter", sampleFailure + "\n" + sampleFailure,
    "> " + sampleFailure, "    " + sampleFailure, "```\n" + sampleFailure + "\n```",
    "--- " + sampleFailure, "---\n---\n" + sampleFailure, sampleFailure.slice(1),
    withEcho(receipt.replace("cannot be anchored", "already compressed")),
    withEcho(receipt.replace("no longer back", "still back")),
    sampleFailure.replace("as DEAD", "as stale"), sampleFailure.replace("[diagnostics:", "comment [diagnostics:"),
    sampleFailure.replace(cause, "[cause: content-changed — unrelated prose] "),
    sampleFailure.replace(/ \[Context .*?\] /, " "), sampleFailure.replace("newest message is m00060", "newest message is m00001"),
  ]) assert.equal(parseFailureNotice(raw), undefined);
});

test("rejects malformed refs and lists, including with a correct echo", () => {
  for (const refs of ["", "b1", "m00000", "m0018", "m12345678", "m00018,", "m00018 and m00024", "m00018, extra"]) {
    assert.equal(parseFailureNotice(withEcho(receipt.replace("refs m00018 are", `refs ${refs} are`))), undefined);
  }
  for (const range of ["m00024..m00018", "m00000..m00018", "m00018–m00024", "m1..m00024", "m00018..b1"]) {
    assert.equal(parseFailureNotice(withEcho(receipt.replace("m00018..m00024", range))), undefined);
  }
});

test("counts whole candidate rows and rejects count mismatches, malformed rows and inserted prose", () => {
  for (const count of ["0", "1", "02", "3", "9".repeat(100_000)]) {
    assert.equal(parseFailureNotice(sampleFailure.replace("(2, oldest", `(${count}, oldest`)), undefined);
  }
  for (const raw of [
    sampleFailure.replace(/ m00027.*?%]/, ""), sampleFailure.replace("950", "NaN"),
    sampleFailure.replace("m00027–m00031", "m00031–m00027"), sampleFailure.replace("5 msgs", "0 msgs"),
    sampleFailure.replace("60%", "80%"), sampleFailure.replace("60%", "060%"),
    sampleFailure.replace("1 user msg", "8 user msgs"), sampleFailure.replace("1 user msg", "1 user msgs"),
    sampleFailure.replace("· 1 user msg", "· reply"), sampleFailure.replace("Do not repeat", "comment\nDo not repeat"),
    sampleFailure.replace("listed here.", "listed here. Extra text"), sampleFailure.replace("listed here.", "listed here"),
  ]) assert.equal(parseFailureNotice(raw), undefined);
});

test("requires the exact 200-character echo and one ellipsis, with no other trailer", () => {
  for (const suffix of [
    "", " Errors: ", " Errors: …", " Errors: " + echo.slice(0, -1), " Errors: " + echo.slice(1),
    " Errors: " + echo.replace("m00018", "m00019"), " Errors: " + echo.replace("…", "..."),
    " Errors: " + echo + "…", " Errors: " + echo + " | something else", " Errors: " + echo + "\n---",
  ]) assert.equal(parseFailureNotice(receipt + suffix), undefined);
});
