import assert from "node:assert/strict";
import test from "node:test";
import { parseStatusNotice, statusNoticeSchema, type StatusNotice } from "../client/status-notice.ts";

const title = "📊 [ACP] acp_status result:";
const list = `[acp-status]
UNCOMPRESSED — 39.3K | 62 msgs
Sorted by time

  m00001 (972) text
  (unrefed) (25) text
  m00003 (1.4K) exec

3 of 62 shown.
[/acp-status]`;

test("parses standalone message lists and keeps the exact original text", () => {
  for (const raw of [list, `\n---\n \n${title}\n${list}\n`, `---  \n${list}\n`.replaceAll("\n", "\r\n")]) {
    const expected: StatusNotice = {
      raw, tokens: "39.3K", total: 62, sort: "time", toolFilter: "", percent: "",
      rows: [
        { ref: "m00001", tokens: "972", tool: "text", note: "" },
        { ref: "(unrefed)", tokens: "25", tool: "text", note: "" },
        { ref: "m00003", tokens: "1.4K", tool: "exec", note: "" },
      ],
    };
    assert.deepEqual(parseStatusNotice(raw), expected);
    assert.deepEqual(statusNoticeSchema.parse(expected), expected);
  }
});

const filtered = `[acp-status]
UNCOMPRESSED — exec: 975 | 1 msgs | 42% of visible
Sorted by size

  m123456 (975) exec
[/acp-status]`;

test("accepts a matching tool filter and a full list without a footer", () => {
  assert.deepEqual(parseStatusNotice(filtered), {
    raw: filtered, tokens: "975", total: 1, sort: "size", toolFilter: "exec", percent: "42%",
    rows: [{ ref: "m123456", tokens: "975", tool: "exec", note: "" }],
  });
});

test("recognizes only bili's exact unrefed row notes", () => {
  for (const sort of ["tool", "age"]) {
    const raw = `[acp-status]
UNCOMPRESSED — 2.0K | 3 msgs
Sorted by ${sort}

  (unrefed) (975) compress · aged — folds when a range spans it
  (unrefed) (512) compress · newest — working memory
  (unrefed) (512) mcp__example__read-file · protected
[/acp-status]`;
    assert.deepEqual(parseStatusNotice(raw)?.rows, [
      { ref: "(unrefed)", tokens: "975", tool: "compress", note: "aged" },
      { ref: "(unrefed)", tokens: "512", tool: "compress", note: "newest" },
      { ref: "(unrefed)", tokens: "512", tool: "mcp__example__read-file", note: "protected" },
    ]);
    assert.equal(parseStatusNotice(raw.replace(" — working memory", "")), undefined);
    assert.equal(parseStatusNotice(raw.replace("protected", "protected!")), undefined);
  }
});

test("leaves mixed, quoted, truncated and other status formats untouched", () => {
  for (const raw of [
    "", "Here is an example\n" + list, list + "\nreply", list + "\n" + filtered,
    "--- " + list, "---\n---\n" + list, "```text\n" + list + "\n```", "> " + list,
    list.replace(/^/gm, "    "), title + "\nWarning!\n" + list,
    list.slice(1), list.slice(0, -1), list.replace("UNCOMPRESSED", "COMPRESSED"),
    list.replace("time", "recent"), list.replace("m00001", "m00001–m00002"),
    list.replace("m00001", "b12"), list.replace("1.4K", "~1K"), list.replace("39.3K", "NaN"),
    list.replace("exec", "exec · protected"), list.replace("(25) text", "(25) text · unknown"),
    list.replace("3 of", "Warning!\n3 of"), list.replace("text\n", "text prose\n"),
  ]) assert.equal(parseStatusNotice(raw), undefined, raw);
});

test("rejects inconsistent counts, missing or extra footers and partial filters", () => {
  for (const raw of [
    list.replace("3 of", "2 of"), list.replace("of 62", "of 61"),
    list.replace("\n3 of 62 shown.\n", ""), list.replaceAll("62", "2"), list.replaceAll("62", "3"),
    list.replaceAll("62", "9007199254740992"), filtered.replace("1 msgs", "2 msgs"),
    filtered.replace("exec: ", ""), filtered.replace(" | 42% of visible", ""),
    filtered.replace("42%", "101%"), filtered.replace("exec:", "other:"),
    filtered.replace("  m123456 (975) exec\n", ""),
    "[acp-status]\nUNCOMPRESSED — 0 | 0 msgs\nSorted by time\n\n[/acp-status]",
  ]) assert.equal(parseStatusNotice(raw), undefined, raw);
});

test("falls back on long malformed headers or rows", () => {
  const long = "9".repeat(100_000);
  assert.equal(parseStatusNotice(list.replace("39.3K", long)), undefined);
  assert.equal(parseStatusNotice(list.replace("972)", long)), undefined);
});
