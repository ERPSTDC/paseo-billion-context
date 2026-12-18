import assert from "node:assert/strict";
import test from "node:test";
import { overviewNoticeSchema, parseOverviewNotice, type OverviewNotice } from "../client/overview-notice.ts";
import { sampleOverview } from "./fixtures/overview.ts";

const title = "📊 [ACP] acp_status result:";
const sample = sampleOverview;

test("parses the 0.1.219 overview and preserves the entire input including Markdown and CRLF", () => {
  for (const raw of [sample, `\n---  \n \n${title}\n${sample}\n`.replaceAll("\n", "\r\n"), "---\n" + sample]) {
    const expected: OverviewNotice = {
      raw, surface: "pack=example | host=billion-context 0.1.219 (a1b2c3d4)",
      tool: { tokens: "1303.8K", percent: 100 },
      text: { tokens: "7", percent: 0 },
      summaries: { tokens: "386", percent: 0 },
      top: [{ name: "exec", percent: 100 }, { name: "text", percent: 0 }],
      blocks: {
        total: 1, original: "1.2K", summary: "386",
        rows: [{ id: "b7", tier: "T2", original: "1.2K", summary: "386", count: 16, topic: "demo planetarium catalog (#8046)" }],
      },
      billed: { input: 21457, estimated: 1325700, ratio: "0.0×", bounded: false },
      analysis: { commits: 5, tokens: "263K", injects: 0, duration: "3m" },
      nudge: "idle",
      ranges: {
        total: 1, rows: [{ range: "m00027–m00028", count: 2, tokens: "728.4K", toolPercent: 100, textPercent: 0 }],
      },
      storage: "sqlite", pckOff: true,
    };
    assert.deepEqual(parseOverviewNotice(raw), expected);
    assert.deepEqual(overviewNoticeSchema.parse(expected), expected);
  }
});

const empty = `[acp-status]
CONTEXT BREAKDOWN
  0 tool (0%) | 0 text (0%) | 0 summaries (0%)

COMPRESSED BLOCKS
  No compressed blocks.
[/acp-status]`;

test("accepts zero blocks without inventing billing, analysis, ranges or other absent fields", () => {
  assert.deepEqual(parseOverviewNotice(empty), {
    raw: empty,
    tool: { tokens: "0", percent: 0 }, text: { tokens: "0", percent: 0 }, summaries: { tokens: "0", percent: 0 },
    top: [], blocks: { total: 0, summary: "0", original: "0", rows: [] }, pckOff: false,
  });
  const raw = empty.replace("[/acp-status]", `
Compressible ranges: none offered right now — context growth has not reached the compression-nudge threshold, so nothing is worth folding yet. Continue the task; the live table appears once growth arms the nudge.

STORAGE — storage: full (unified-first reads, dual-write)
[/acp-status]`);
  const result = parseOverviewNotice(raw);
  assert.deepEqual(result?.ranges, { total: 0, rows: [] });
  assert.equal(result?.storage, "full");
  assert.equal(result?.billed, undefined);
});

const multiple = `[acp-status]
ACTIVE SURFACE: pack=example v3

CONTEXT BREAKDOWN
  1.0K tool (33%) | 1.0K text (33%) | 1.0K summaries (33%)
  Top tools: text (33%), mcp__test__list-items (17%), files.read (17%)

COMPRESSED BLOCKS — 3 active (1.0K summary, 9.0K original)
  Tier usage: T1: 600 (2 blocks) | T2: 400 (1 blocks)

  b3 (T2)  4.0K→400  9 msgs  "first "topic""
  b1 (T1)  3.0K→300  5 msgs  "(no topic)"
  ... and 1 more blocks not shown (scope:"compressed", limit:3 for full list)

BILLED INPUT (overflow arm (bounded)): 3500 tok, measured 12m ago

CONTEXT ANALYSIS (this process's lifetime):
injects: 2 in 1.2h
harvest: 1/2 nudges ≥50% of offered (range 25%–100%), 1 under-harvested

Nudge: ACTIVE — T1 effective 2000 >= 1000, growth 1800, usage 65% [first-sight mass]

Compressible ranges (2, oldest first):
  m00010–m00011  2 msgs  999 [tool 50% | text 50%] · 1 user msg
  m100000–m100002  3 msgs  1.0K [tool 33% | text 67%] · 2 user msgs
[/acp-status]`;

test("keeps totals for limited multi-tier lists, handles bounded billing and counts ordinary ranges", () => {
  const result = parseOverviewNotice(multiple);
  assert.ok(result);
  assert.deepEqual(result.blocks, {
    total: 3, original: "9.0K", summary: "1.0K",
    rows: [
      { id: "b3", tier: "T2", original: "4.0K", summary: "400", count: 9, topic: 'first "topic"' },
      { id: "b1", tier: "T1", original: "3.0K", summary: "300", count: 5, topic: "(no topic)" },
    ],
  });
  assert.equal(result.top.length, 3);
  assert.deepEqual(result.billed, { input: 3500, bounded: true, ageMinutes: 12 });
  assert.deepEqual(result.analysis, { injects: 2, duration: "1.2h" });
  assert.equal(result.nudge, "active");
  assert.deepEqual(result.ranges, {
    total: 2,
    rows: [
      { range: "m00010–m00011", count: 2, tokens: "999", toolPercent: 50, textPercent: 50, users: 1 },
      { range: "m100000–m100002", count: 3, tokens: "1.0K", toolPercent: 33, textPercent: 67, users: 2 },
    ],
  });
});

test("requires one complete standalone overview and the original line layout", () => {
  for (const raw of [
    "", "comment\n" + sample, sample + "\nreply", sample + "\n" + sample, "> " + sample,
    "\x60\x60\x60\n" + sample + "\n\x60\x60\x60", sample.replace(/^/gm, "    "), "---\n---\n" + sample,
    title + "\nextra\n" + sample, sample.slice(1), sample.slice(0, -1),
    sample.replace("  1303.8K", "1303.8K"), sample.replace("\n\n  b7", "\n  b7"),
    sample.replace("  16 msgs", " 16 msgs"), sample.replace("COMPRESSED BLOCKS", "RETIRED BLOCKS"),
    sample.replace(/  b7 .+\n/, ""), empty.replace("  No compressed blocks.\n", ""),
    "[acp-status]\nUNCOMPRESSED — 20 | 1 msgs\nSorted by time\n\n  m00001 (20) text\n[/acp-status]",
    "[acp-status]\nCOMPRESSED — 1 blocks | 1.2K original → 386 summary\n[/acp-status]",
  ]) assert.equal(parseOverviewNotice(raw), undefined, raw);
});

test("passes through warnings, protected ranges, unknown advice and extra sections", () => {
  for (const raw of [
    sample.replace("Tip: call again", "Tip: urgent"), sample.replace("prompt_cache_key", "other_key"),
    sample.replace("prefix cache.", "prefix cache. Urgent!"),
    sample.replace("BILLED INPUT", "DEAD REFS — missing refs\n\nBILLED INPUT"),
    sample.replace("compression:", "verdict: investigate this\ncompression:"),
    sample.replace("injects: 0", "injects: 0 WARNING"),
    sample.replace("ready: T1 728416", "ready: T1 728416 WARNING"),
    sample.replace("growth 19624", "EMERGENCY: growth 19624"),
    sample.replace("[tool 100% | text 0%]", "[PROTECTED: exec — not compressible]"),
    sample.replace("[tool 100% | text 0%]", "[1.0K compressible | 1.0K protected: exec]"),
    sample.replace("text 0%]", "text 0%]  ⚠️ NOT recommended unless you are certain."),
    sample.replace("envelope off)", "envelope off)\n  ⚠ degraded — example"),
    sample.replace("[/acp-status]", "\nCRITICAL UPDATE READY\n[/acp-status]"),
  ]) assert.equal(parseOverviewNotice(raw), undefined, raw);
});

test("rejects malformed counts, percentages, numbers and incomplete display limits", () => {
  for (const raw of [
    sample.replace("100%", "101%"), sample.replace("exec (100%", "exec (105%"),
    sample.replace("1303.8K", "~1K"), sample.replace("1.2K→", "NaN→"),
    sample.replace("21457", "9007199254740992"), sample.replace("0.0×", "0.0x"),
    sample.replace("16 msgs", "0 msgs"), sample.replace("T2", "T9"), sample.replace("1 active", "2 active"),
    sample.replace("728.4K", "9".repeat(100_000)), sample.replace("m00027", "m00029"),
    multiple.replace("b3", "b1"), multiple.replace("2 blocks", "3 blocks"), multiple.replace("1 more", "2 more"),
    multiple.replace("limit:3", "limit:2"), multiple.replace(/  \.\.\. and .+\n/, ""),
    multiple.replace("ranges (2", "ranges (1"), multiple.replace("tool 50%", "tool 40%"),
    multiple.replace("2 user msgs", "4 user msgs"), multiple.replace("1 user msg", "1 user msgs"),
  ]) assert.equal(parseOverviewNotice(raw), undefined, raw.slice(0, 120));
});

test("accepts ordinary idle and distillation nudges with no range table, with or without billing", () => {
  for (const [line, nudge] of [
    ["idle — max compressible 0 < threshold 45000; growth 20 < floor 22500", "idle"],
    ["idle — growth 15 < floor 350, ready: T1 500, T2 2 blocks (count), blocked: T1 (cadence)", "idle"],
    ["ACTIVE — T2 distill ready: 5 tier-1 blocks >= tier2Trigger 5 (789 tokens), usage 60%", "active"],
    ["ACTIVE — T3 condense ready: 3 tier-2 blocks (1500 tokens) >= 750 (1.5x) and > T2 30 and > T1 effective 20, usage 60%", "active"],
  ]) {
    const raw = sample.replace(/Nudge: [\s\S]+?\n\nSTORAGE/, `Nudge: ${line}\n\nSTORAGE`);
    assert.equal(parseOverviewNotice(raw)?.nudge, nudge);
    const unbilled = parseOverviewNotice(raw.replace(/BILLED INPUT .+\n\n/, ""));
    assert.ok(unbilled);
    assert.equal(unbilled.billed, undefined);
    assert.equal(unbilled.ranges, undefined);
    assert.equal(unbilled.nudge, nudge);
  }
});

test("rejects broken surface metadata, partial sections and long malformed block rows", () => {
  for (const raw of [
    multiple.replace("pack=example v3", "pack=example | "),
    multiple.replace("pack=example v3", "pack=example | host=test | warning"),
    multiple.replace(/  Tier usage:.+\n/, ""), multiple.replace("m00010–m00011", "m00010–m00010"),
    sample.replace("1.2K→386", "7→".repeat(100_000)),
    sample.replace("text (0%)", "text (00%)"),
    sample.replace(/injects:.+\n/, ""), sample.replace("0.0×", ""),
    sample.replace(/PCK SELF-STAMPING.+\n/, "PCK SELF-STAMPING OFF BY DEFAULT\n"),
  ]) assert.equal(parseOverviewNotice(raw), undefined, raw.slice(0, 120));
});
