import assert from "node:assert/strict";
import test from "node:test";
import { activityNoticeSchema, parseActivityNotice, type ActivityNotice } from "../client/activity-notice.ts";

const prefix = "\n\n---\n\n\n";
const title = "📊 [ACP] acp_status result:";
const surface = "pack=default | host=billion-context 0.1.219 (1234abcd)";
const tiers = "T1: 512 (1 blocks) | T2: 1.2K (2 blocks)";
const blocks = `[acp-status]
COMPRESSED — 1 blocks | 7.8K original → 512 summary

  b7 (T1)  7.8K→512  15 msgs  age=0 young nested=[b3,b5]
    "Garden notes"
[/acp-status]`;
const listing = `${title}
[acp-status]
ACTIVE SURFACE: ${surface}

COMPRESSED — 3 blocks | 20.4K original → 1.7K summary
Tier usage: ${tiers}

  b7 (T1)  7.8K→512  15 msgs  age=0 young nested=[b3,b5]
    "Garden notes"
  b9 (T2)  6.2K→604  12 msgs  age=11 old
    "花期记录"

2 of 3 shown.
[/acp-status]`;
const search = '🔍 [ACP] Found 3 block(s) for "garden/roses.txt":';
const originals = '🔍 [ACP] Found 0 summary block(s) for "白色 玫瑰" — but 4 folded original(s) match:';
const expand = "📤 [ACP] Block b17 content — 15 item(s)";
const range = "📤 [ACP] decompress b17 m00005–m00009: restored 3 item(s) — full content follows";

function check(expected: ActivityNotice) {
  assert.deepEqual(parseActivityNotice(expected.raw), expected);
  assert.deepEqual(activityNoticeSchema.parse(expected), expected);
}

function reject(...cases: string[]) {
  for (const raw of cases) assert.equal(parseActivityNotice(raw), undefined, raw.slice(0, 200));
}

test("parses block rows, keeps tier labels, nested ids, display totals and unmodified raw text", () => {
  for (const raw of [listing, prefix + listing + "\n", (prefix + listing + "\n").replaceAll("\n", "\r\n")]) {
    check({
      kind: "blocks", raw, total: 3, original: "20.4K", summary: "1.7K", surface, tiers,
      rows: [
        {
          id: "b7", tier: "T1", original: "7.8K", summary: "512", count: 15, age: 0, generation: "young",
          nested: ["b3", "b5"], topic: "Garden notes",
        },
        {
          id: "b9", tier: "T2", original: "6.2K", summary: "604", count: 12, age: 11, generation: "old",
          nested: [], topic: "花期记录",
        },
      ],
    });
  }
});

test("supports a full listing without a surface, title, tier breakdown or age", () => {
  const raw = blocks.replace("  age=0 young", "");
  check({
    kind: "blocks", raw, total: 1, original: "7.8K", summary: "512",
    rows: [{
      id: "b7", tier: "T1", original: "7.8K", summary: "512", count: 15, age: 0, generation: "",
      nested: ["b3", "b5"], topic: "Garden notes",
    }],
  });
  for (const value of ["pack=sample v1.2.3", "host=billion-context 0.1.219 (1234abcd)", surface]) {
    const raw = blocks.replace("COMPRESSED", `ACTIVE SURFACE: ${value}\n\nCOMPRESSED`);
    const result = parseActivityNotice(raw);
    assert.ok(result?.kind === "blocks");
    assert.equal(result.surface, value);
  }
});

test("a complete multi-block listing needs no footer and keeps the same visible rows", () => {
  const complete = listing.replace("3 blocks | 20.4K original → 1.7K", "2 blocks | 14.0K original → 1.1K")
    .replace("1.2K (2 blocks)", "604 (1 blocks)").replace("\n2 of 3 shown.\n", "");
  const partial = parseActivityNotice(listing);
  const result = parseActivityNotice(complete);
  assert.ok(partial?.kind === "blocks" && result?.kind === "blocks");
  assert.equal(result.total, 2);
  assert.deepEqual(result.rows, partial.rows);
  reject(complete.replace("2 blocks |", "1 blocks |"), complete.replace("[/acp-status]", "\n2 of 2 shown.\n[/acp-status]"));
});

test("distinguishes summary hits from original-only hits and reads the matching count", () => {
  for (const raw of [search, prefix + search + "\n"]) {
    check({ kind: "search", raw, query: "garden/roses.txt", count: 3, originals: false });
  }
  for (const raw of [originals, prefix + originals + "\n"]) {
    check({ kind: "search", raw, query: "白色 玫瑰", count: 4, originals: true });
  }
});

test("distinguishes one-tier, full and message-range restores", () => {
  for (const raw of [expand, prefix + expand + "\n"]) {
    check({ kind: "expand", raw, id: "b17", count: 15, full: false });
  }
  check({ kind: "expand", raw: expand + ", full", id: "b17", count: 15, full: true });
  check({ kind: "expand", raw: prefix + range + "\n", id: "b17", count: 3, full: true, range: "m00005–m00009" });
});

test("leaves examples, mixed content, other notices and partial markers untouched", () => {
  reject("", "[acp-status]\n[/acp-status]", blocks.replace("COMPRESSED", "UNCOMPRESSED"),
    blocks.replace("[acp-status]", title), listing.replace(title, "❌ [ACP] acp_status result:"),
    search.replace("🔍 ", ""), expand.replace("📤", "❌"), originals.replace("0 summary", "1 summary"),
    search.replace("garden/roses.txt", " "), search.replace("garden/roses.txt", "a\nb"),
    search.replace("garden/roses.txt", "a\u2028b"), search + " " + search,
    expand + ", partial", range.replace("–", "-"), range.replace("m00005", "m00010"),
    range.replace("m00005", "m00000"), range.replace("3 item", "6 item"));
  for (const body of [blocks, listing, search, originals, expand, range]) {
    reject(body.slice(0, -1), "Example\n" + body, "> " + body, "    " + body, "```\n" + body + "\n```",
      body + "\nmore", body + prefix + search, "---\n---\n" + body, "--- " + body);
  }
});

test("rejects unknown block metadata, malformed tokens and missing or malformed titles", () => {
  reject(listing.replace(surface, "unknown=value"), listing.replace(surface, "pack=default | "),
    listing.replace(surface, "pack=demohost=test"), listing.replace(surface, "host=test | pack=default"),
    listing.replace("T1:", "T4:"), listing.replace("512 (1", "NaN (1"),
    blocks.replace("7.8K", "7K"), blocks.replace("→512", "→1234"),
    blocks.replace("b7", "b0"), blocks.replace("(T1)", "(T9)"), blocks.replace("(T1)", "(T1, retired)"),
    blocks.replace("young", "unknown"), blocks.replace(" young", ""), blocks.replace("age=0", "age=-1"),
    blocks.replace("b3,b5", "b7"), blocks.replace("b3,b5", "b3,b3"), blocks.replace("b3,b5", "b3,"),
    blocks.replace("b3,b5", "m00003"), blocks.replace("b3,b5", ""), blocks.replace('    "Garden notes"\n', ""),
    blocks.replace('"Garden notes"', '""'), blocks.replace('notes"', "notes"), blocks.replace("15 msgs", "15 msgs ?"));
});

test("requires exact display and tier counts, with a footer only when truncated", () => {
  reject(listing.replace("2 of", "1 of"), listing.replace("of 3", "of 4"), listing.replace("\n2 of 3 shown.\n", ""),
    listing.replaceAll("3 blocks", "2 blocks").replace("of 3", "of 2"), listing.replace("b9", "b7"),
    listing.replace("(1 blocks)", "(2 blocks)"), listing.replace("(T2)", "(T1)"), listing.replace("(T2)", "(T3)"),
    blocks.replace("1 blocks", "2 blocks"), blocks.replace("[/acp-status]", "\n1 of 1 shown.\n[/acp-status]"));
});

test("falls back on unsafe numbers and long malformed lines", () => {
  for (const n of ["0", "01", "+2", "2.0", "9007199254740992", "9".repeat(100_000)]) {
    reject(search.replace("3 block", n + " block"), originals.replace("4 folded", n + " folded"),
      expand.replace("15 item", n + " item"), blocks.replace("15 msgs", n + " msgs"));
  }
  reject(blocks.replace("age=0", "age=9007199254740992"), blocks.replace("7.8K→512", "7→".repeat(100_000)),
    blocks.replace("b3,b5", "b1,".repeat(100_000)), search.replace('txt":', "x".repeat(100_000)),
    listing.replace(surface, "host=billion-context 1.0." + "9".repeat(100_000) + "!"));
});
