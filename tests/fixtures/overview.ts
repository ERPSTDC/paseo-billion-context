// Synthetic standalone acp_status overview in bili 0.1.219's wire format.
export const sampleOverview: string = `[acp-status]
ACTIVE SURFACE: pack=example | host=billion-context 0.1.219 (a1b2c3d4)

CONTEXT BREAKDOWN
  1303.8K tool (100%) | 7 text (0%) | 386 summaries (0%)
  Top tools: exec (100%), text (0%)

COMPRESSED BLOCKS — 1 active (386 summary, 1.2K original)

  b7 (T2)  1.2K→386  16 msgs  "demo planetarium catalog (#8046)"

Tip: call again with scope:"uncompressed" for the compressible-ranges listing (view:"messages" drills into individual refs)

BILLED INPUT (upstream usage): 21457 tok · est-view total 1325700 tok · ratio 0.0×

CONTEXT ANALYSIS (this process's lifetime):
init: 09:37 — 5 msgs / 2.4KiB inbound ≈ 812 tok · largest: user/text ≈376 tok
injects: 0 in 3m · idle gates: mass 6× / growth 2× / cadence 1× / other 3×
compression: 5 commit(s), ~263K tok total

Nudge: idle — growth 19624 < floor 23000, ready: T1 728416

Compressible ranges (1, oldest first):
  m00027–m00028  2 msgs  728.4K [tool 100% | text 0%]

STORAGE — storage: sqlite (unified-only, json envelope off)

PCK SELF-STAMPING OFF BY DEFAULT (instance-level, #5079): bili no longer adds OpenAI's prompt_cache_key to requests on its own. If your upstream routes prefix cache by this key (relays such as workbuddy panel/hub, account pools), turn it back on: set "promptCache": {"routing": "auto"} in billion-context.json or use the web UI switch (or ACP_PROMPT_CACHE_ROUTING=auto) — otherwise traffic may route randomly and miss the prefix cache. Direct official-API users can ignore this.
[/acp-status]`;
