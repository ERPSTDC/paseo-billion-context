import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { buildSync } from "esbuild";
import { act, type ComponentType } from "react";
import { create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import * as client from "@getpaseo/plugin/client";
import type {
  PluginTimelineItemProps,
  PluginTimelineRendererContribution,
  PluginTimelineTransformerContribution,
} from "@getpaseo/plugin/client";
import { PluginTranslationProvider, PluginTranslationRuntime } from "@getpaseo/plugin/client/host";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const require = createRequire(import.meta.url);
const bundle = buildSync({
  entryPoints: ["index.client.tsx"], bundle: true, packages: "external",
  jsx: "automatic", format: "cjs", write: false,
}).outputFiles[0].text;

const MEDIA_WARNING = (count: number) =>
  `Excluded ${count} message(s) carrying unrecoverable media (no stored bytes and no re-access handle in the message) `
  + "from compression range — folding would destroy them permanently (billion-context#1188/#2609). "
  + "Ref-based media (remote URL / file id) folds normally since #5620 with its handle recorded in the summary; "
  + "inline images fold normally too and stay restorable via decompress({ imageRef }).";

const SAMPLE_WITH_MEDIA =
  "\n---\n\n📦 [ACP] Compressed m00003–m00140, m00141–m00251, m00252–m00343, m00344–m00427 → 4 block(s), ~160703 tokens saved. "
  + [13, 13, 12, 6].map(MEDIA_WARNING).join("; ")
  + "] folded at 2026-04-01 09:30:15\n";

const SAMPLE_PLAIN =
  "\n📦 [ACP] Compressed m00010–m00048 → 1 block(s), ~12500 tokens saved.] folded at 2026-04-01 10:05:00\n";

const SAMPLE_NO_TIMESTAMP =
  "\n📦 [ACP] Compressed m00001–m00025 → 1 block(s), ~4200 tokens saved.\n";

const SAMPLE_SINGLE_MEDIA =
  "\n📦 [ACP] Compressed m00001–m00090 → 2 block(s), ~38400 tokens saved. "
  + MEDIA_WARNING(1)
  + "] folded at 2026-04-01 11:20:00\n";

const SAMPLE_OTHER_WARNING =
  "\n---\n\n📦 [ACP] Compressed m00005–m00080 → 2 block(s), ~54200 tokens saved. "
  + MEDIA_WARNING(3)
  + "; Retained pinned range m00081–m00090 due to active summary budget.] folded at 2026-04-01 12:00:00\n";

const SAMPLE_STATUS_UNCOMPRESSED = [
  "",
  "---",
  "",
  "[acp-status]",
  "UNCOMPRESSED — 39.3K | 62 msgs",
  "Sorted by time",
  "",
  "  m00001 (972) text",
  "  (unrefed) (25) text",
  "  m00003 (1.4K) exec",
  "  m00004 (2.1K) read_file",
  "  (unrefed) (310) exec · protected",
  "  (unrefed) (640) exec · newest — working memory",
  "  (unrefed) (512) read_file · aged — folds when a range spans it",
  "",
  "7 of 62 shown.",
  "[/acp-status]",
  "",
].join("\n");

const SAMPLE_STATUS_FILTERED = [
  "",
  "[acp-status]",
  "UNCOMPRESSED — exec: 16.5K | 12 msgs | 42% of visible",
  "Sorted by size",
  "",
  "  m00010 (8.2K) exec",
  "  m00011 (4.1K) exec",
  "",
  "2 of 12 shown.",
  "[/acp-status]",
  "",
].join("\n");

const SAMPLE_STATUS_CUSTOM_FILTER = [
  "",
  "[acp-status]",
  "UNCOMPRESSED — read_file: 4.5K | 1 msgs | 15% of visible",
  "Sorted by age",
  "",
  "  m00020 (4.5K) read_file",
  "[/acp-status]",
  "",
].join("\n");

function mountClient(t: TestContext) {
  const ui = new Proxy({ useToast: () => ({ show() {}, error: assert.fail }) }, {
    get: (target, key) => Reflect.get(target, key) ?? key,
  });
  const load = (name: string) => {
    if (name === "@getpaseo/plugin/client") return client;
    if (name === "@getpaseo/plugin/client/ui") return ui;
    if (name === "react-native") return {
      StyleSheet: { create: (styles: unknown) => styles }, Text: "Text", View: "View", Pressable: "Pressable",
    };
    return require(name);
  };
  const contribute = new Function("require", "module", bundle + "\nreturn module.exports.default;")(load, {});
  const transformers: PluginTimelineTransformerContribution[] = [];
  const renderers: PluginTimelineRendererContribution[] = [];
  const dispose = contribute({
    addAgentPanel: () => () => {},
    addSettingsScreen: () => () => {},
    addCommandCenterItem: () => () => {},
    addSlashCommand: () => () => {},
    addTimelineTransformer: (entry: PluginTimelineTransformerContribution) => {
      transformers.push(entry);
      return () => {
        const index = transformers.indexOf(entry);
        if (index >= 0) transformers.splice(index, 1);
      };
    },
    addTimelineRenderer: (entry: PluginTimelineRendererContribution) => {
      renderers.push(entry);
      return () => {
        const index = renderers.indexOf(entry);
        if (index >= 0) renderers.splice(index, 1);
      };
    },
  });
  t.after(async () => {
    await dispose();
    assert.equal(transformers.length, 0);
    assert.equal(renderers.length, 0);
  });
  assert.equal(transformers.length, 1);
  assert.equal(renderers.length, 2);
  const findRenderer = (kind: string, version: number) => {
    const match = renderers.find((entry) => entry.kind === kind && entry.version === version);
    assert.ok(match, `missing renderer for ${kind}@${version}`);
    return match;
  };
  return { transformer: transformers[0], renderers, findRenderer, dispose };
}

function collectText(tree: ReactTestRenderer): string {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === "string" || typeof node === "number") {
      parts.push(String(node));
      return;
    }
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (node && typeof node === "object" && "children" in node) {
      walk((node as { children?: unknown }).children);
    }
  };
  walk(tree.toJSON());
  return parts.join("");
}

async function renderNotice(
  t: TestContext,
  text: string,
  locale: string,
  phase: "streaming" | "complete" = "complete",
  compact = false,
) {
  const { transformer, findRenderer } = mountClient(t);
  assert.equal(transformer.query.itemType, "assistant_message");
  const result = (transformer as PluginTimelineTransformerContribution<"assistant_message">).transform({
    item: { type: "assistant_message", text },
    phase,
  });
  assert.ok(result);
  assert.equal(result.items.length, 1);
  const transformed = result.items[0];
  assert.equal(transformed.type, "plugin");
  const renderer = findRenderer(transformed.kind, transformed.version);
  const parsed = renderer.schema.safeParse(transformed.data);
  assert.equal(parsed.success, true);

  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  const Component = renderer.Component as ComponentType<PluginTimelineItemProps>;
  const props: PluginTimelineItemProps = {
    agentId: "agent-sample",
    theme: {
      colors: {
        surface0: "#111", surface1: "#1a1a1a", surface2: "#222", border: "#333",
        foreground: "#eee", foregroundMuted: "#999", accent: "#4a9", accentForeground: "#fff",
        statusSuccess: "#4a9", statusWarning: "#d94", statusDanger: "#d44",
      },
      fontSize: { sm: 12, base: 13, lg: 15, xl: 17, "2xl": 20, "3xl": 24, "4xl": 28, content: 14, code: 12 },
    },
    host: { id: "host-sample", label: "Local" },
    layout: { compact, platform: "web" },
    timestamp: new Date("2026-04-01T09:30:15.000Z"),
    item: {
      type: "plugin",
      kind: transformed.kind,
      version: transformed.version,
      data: parsed.data,
    },
  };

  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <PluginTranslationProvider runtime={runtime}>
        <Component {...props} />
      </PluginTranslationProvider>,
    );
  });
  t.after(async () => {
    await act(() => tree.unmount());
    runtime.dispose();
  });

  const buttons = () => tree.root.findAll((node: ReactTestInstance) => node.props.accessibilityRole === "button");
  return {
    tree,
    buttons,
    text: () => collectText(tree),
    pressButton: async (index: number) => {
      await act(async () => {
        buttons()[index].props.onPress();
      });
    },
  };
}

test("transformer leaves ordinary assistant messages untouched and handles streaming & complete notices", (t) => {
  const { transformer, findRenderer } = mountClient(t);
  assert.equal(transformer.query.itemType, "assistant_message");
  const run = (transformer as PluginTimelineTransformerContribution<"assistant_message">).transform;

  for (const ordinary of [
    "Here is a normal assistant reply.",
    "---\n\nRegular markdown section",
    "📦 [ACP] Compressed m00001–m00020 →",
    "❌ [ACP] Compression FAILED: oversized summary",
    "[acp-status]\nCOMPRESSED — 12.0K | 3 blocks\n[/acp-status]",
    "[acp-status]\nUNCOMPRESSED — 39.3K | 62 msgs\nSorted by time\n\n  m00001 (972) text",
  ]) {
    assert.equal(run({ item: { type: "assistant_message", text: ordinary }, phase: "complete" }), undefined);
    assert.equal(run({ item: { type: "assistant_message", text: ordinary }, phase: "streaming" }), undefined);
  }

  for (const sample of [SAMPLE_WITH_MEDIA, SAMPLE_STATUS_UNCOMPRESSED]) {
    for (const phase of ["streaming", "complete"] as const) {
      const transformed = run({ item: { type: "assistant_message", text: sample }, phase });
      assert.ok(transformed);
      const item = transformed.items[0];
      const renderer = findRenderer(item.kind, item.version);
      assert.equal(renderer.schema.safeParse(item.data).success, true);
    }
  }
});

test("zh-CN notice starts collapsed, expands ranges/time/ordered media counts, and toggles plain raw text", async (t) => {
  const view = await renderNotice(t, SAMPLE_WITH_MEDIA, "zh-CN", "streaming");

  // Collapsed compact summary row
  assert.equal(view.buttons().length, 1);
  assert.equal(view.buttons()[0].props.accessibilityState.expanded, false);
  const collapsed = view.text();
  assert.match(collapsed, /已压缩 4 块 · 约省 160,703 个 token/);
  assert.match(collapsed, /已保留媒体消息/);
  assert.doesNotMatch(collapsed, /m00003–m00140/);
  assert.doesNotMatch(collapsed, /billion-context#1188/);

  // Expand to view ranges as separate selectable items, timestamp, and concise media note preserving duplicate order
  await view.pressButton(0);
  assert.equal(view.buttons()[0].props.accessibilityState.expanded, true);
  const expanded = view.text();
  const rangeNodes = view.tree.root.findAll(
    (node: ReactTestInstance) => String(node.type) === "Text" && node.props.selectable === true && /^m\d+–m\d+$/.test(String(node.props.children)),
  );
  assert.deepEqual(
    rangeNodes.map((node) => node.props.children),
    ["m00003–m00140", "m00141–m00251", "m00252–m00343", "m00344–m00427"],
  );
  assert.match(expanded, /2026-04-01 09:30:15/);
  assert.match(expanded, /部分媒体压缩后无法恢复，已保留相关消息。各次保留 13、13、12、6 条。/);
  assert.doesNotMatch(expanded, /\b44\b/);
  assert.doesNotMatch(expanded, /billion-context#1188/);

  // Secondary toggle reveals selectable plain-text original notice
  assert.equal(view.buttons().length, 2);
  assert.equal(view.buttons()[1].props.accessibilityLabel, "查看原始通知");
  await view.pressButton(1);
  assert.equal(view.buttons()[1].props.accessibilityLabel, "收起原始通知");
  assert.equal(view.buttons()[1].props.accessibilityState.expanded, true);
  const rawNodes = view.tree.root.findAll(
    (node: ReactTestInstance) => String(node.type) === "Text" && node.props.selectable === true && String(node.props.children).includes("billion-context#1188/#2609"),
  );
  assert.equal(rawNodes.length, 1);
  assert.match(String(rawNodes[0].props.children), /^---/);

  // Hide raw notice again
  await view.pressButton(1);
  assert.doesNotMatch(view.text(), /billion-context#1188/);
});

test("en notice formats singular/plural summaries, omits optional fields cleanly, and handles single media pass", async (t) => {
  const plain = await renderNotice(t, SAMPLE_PLAIN, "en");
  assert.match(plain.text(), /Compressed 1 block · ~12,500 tokens saved/);
  assert.doesNotMatch(plain.text(), /media kept|Extra warnings/);
  await plain.pressButton(0);
  assert.match(plain.text(), /m00010–m00048/);
  assert.match(plain.text(), /2026-04-01 10:05:00/);
  assert.doesNotMatch(plain.text(), /unrecoverable media/);

  const noStamp = await renderNotice(t, SAMPLE_NO_TIMESTAMP, "en");
  await noStamp.pressButton(0);
  assert.match(noStamp.text(), /m00001–m00025/);
  assert.doesNotMatch(noStamp.text(), /Folded at/);

  const singleMedia = await renderNotice(t, SAMPLE_SINGLE_MEDIA, "en");
  assert.match(singleMedia.text(), /Compressed 2 blocks · ~38,400 tokens saved/);
  assert.match(singleMedia.text(), /media kept/);
  await singleMedia.pressButton(0);
  assert.match(singleMedia.text(), /Some media cannot be restored after compression, so 1 message was kept\./);

  const zhSingleMedia = await renderNotice(t, SAMPLE_SINGLE_MEDIA, "zh-CN");
  await zhSingleMedia.pressButton(0);
  assert.match(zhSingleMedia.text(), /部分媒体压缩后无法恢复，已保留 1 条相关消息。/);
});

test("compact mobile hides optional mediaHint visually while keeping accessibilityLabel and extra warning cue", async (t) => {
  const mediaOnly = await renderNotice(t, SAMPLE_WITH_MEDIA, "zh-CN", "complete", true);
  assert.doesNotMatch(mediaOnly.text(), /已保留媒体消息/);
  assert.match(mediaOnly.buttons()[0].props.accessibilityLabel, /已保留媒体消息/);
  await mediaOnly.pressButton(0);
  assert.match(mediaOnly.text(), /部分媒体压缩后无法恢复，已保留相关消息。各次保留 13、13、12、6 条。/);

  const withWarning = await renderNotice(t, SAMPLE_OTHER_WARNING, "zh-CN", "complete", true);
  assert.doesNotMatch(withWarning.text(), /已保留媒体消息/);
  assert.match(withWarning.text(), /含额外警告/);
  assert.match(withWarning.buttons()[0].props.accessibilityLabel, /已保留媒体消息/);
  assert.match(withWarning.buttons()[0].props.accessibilityLabel, /含额外警告/);
});

test("unknown warnings highlight clearly in summary and auto-open the original notice by default", async (t) => {
  const zh = await renderNotice(t, SAMPLE_OTHER_WARNING, "zh-CN");
  assert.equal(zh.buttons()[0].props.accessibilityState.expanded, true);
  assert.equal(zh.buttons()[1].props.accessibilityState.expanded, true);
  const zhText = zh.text();
  assert.match(zhText, /含额外警告/);
  assert.match(zhText, /包含其他未识别的警告/);
  assert.match(zhText, /Retained pinned range m00081–m00090/);
  const alerts = zh.tree.root.findAll((node: ReactTestInstance) => node.props.accessibilityRole === "alert");
  assert.equal(alerts.length, 1);

  const en = await renderNotice(t, SAMPLE_OTHER_WARNING, "en");
  assert.equal(en.buttons()[0].props.accessibilityState.expanded, true);
  assert.equal(en.buttons()[1].props.accessibilityState.expanded, true);
  assert.match(en.text(), /Extra warnings/);
  assert.match(en.text(), /Includes additional unrecognized warnings/);
  assert.match(en.text(), /Retained pinned range m00081–m00090/);
});

test("notice resets disclosure state on item change and supports compact iOS layout without theme fontSize", async (t) => {
  const { transformer, findRenderer } = mountClient(t);
  const run = (transformer as PluginTimelineTransformerContribution<"assistant_message">).transform;
  const warningItem = run({ item: { type: "assistant_message", text: SAMPLE_OTHER_WARNING }, phase: "complete" })!.items[0];
  const plainItem = run({ item: { type: "assistant_message", text: SAMPLE_PLAIN }, phase: "complete" })!.items[0];
  const renderer = findRenderer(warningItem.kind, warningItem.version);

  const runtime = new PluginTranslationRuntime({ getLocale: () => "zh-CN", subscribe: () => () => {} });
  const Component = renderer.Component as ComponentType<PluginTimelineItemProps>;
  const baseProps = {
    agentId: "agent-mobile",
    theme: {
      colors: {
        surface0: "#fff", surface1: "#f5f5f5", surface2: "#eee", border: "#ddd",
        foreground: "#111", foregroundMuted: "#666", accent: "#096", accentForeground: "#fff",
        statusSuccess: "#096", statusWarning: "#b70", statusDanger: "#c22",
      },
    },
    host: { id: "host-mobile", label: "Mobile" },
    layout: { compact: true, platform: "ios" as const },
    timestamp: new Date("2026-04-01T12:00:00.000Z"),
  };

  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <PluginTranslationProvider runtime={runtime}>
        <Component {...baseProps} item={warningItem} />
      </PluginTranslationProvider>,
    );
  });
  t.after(async () => {
    await act(() => tree.unmount());
    runtime.dispose();
  });

  const buttons = () => tree.root.findAll((node: ReactTestInstance) => node.props.accessibilityRole === "button");
  assert.equal(buttons()[0].props.accessibilityState.expanded, true);
  assert.equal(buttons()[1].props.accessibilityState.expanded, true);

  await act(async () => {
    tree.update(
      <PluginTranslationProvider runtime={runtime}>
        <Component {...baseProps} item={plainItem} />
      </PluginTranslationProvider>,
    );
  });
  assert.equal(buttons().length, 1);
  assert.equal(buttons()[0].props.accessibilityState.expanded, false);
});

test("zh-CN acp_status starts collapsed without rendering rows, then expands translated table and raw toggle", async (t) => {
  const view = await renderNotice(t, SAMPLE_STATUS_UNCOMPRESSED, "zh-CN", "streaming");

  // Collapsed state shows only compact summary, never the row list
  assert.equal(view.buttons().length, 1);
  assert.equal(view.buttons()[0].props.accessibilityState.expanded, false);
  const collapsed = view.text();
  assert.match(collapsed, /未压缩 62 条消息 · 39\.3K token/);
  assert.doesNotMatch(collapsed, /m00001|无编号|受保护|\[acp-status\]/);

  // Expanded state shows sort order, shown/total, 3-column translated table and raw toggle
  await view.pressButton(0);
  assert.equal(view.buttons()[0].props.accessibilityState.expanded, true);
  const expanded = view.text();
  assert.match(expanded, /按时间排序 · 已显示 7 \/ 62/);
  assert.match(expanded, /编号.*类型.*token/);
  assert.match(expanded, /m00001.*文本.*972/);
  assert.match(expanded, /无编号.*文本.*25/);
  assert.match(expanded, /m00003.*执行.*1\.4K/);
  assert.match(expanded, /m00004.*read_file.*2\.1K/);
  assert.match(expanded, /执行 · 受保护.*310/);
  assert.match(expanded, /执行 · 工作记忆.*640/);
  assert.match(expanded, /read_file · 可随范围压缩.*512/);
  assert.doesNotMatch(expanded, /\[acp-status\]/);

  // Secondary toggle reveals selectable original notice
  assert.equal(view.buttons().length, 2);
  assert.equal(view.buttons()[1].props.accessibilityLabel, "查看原始通知");
  await view.pressButton(1);
  assert.equal(view.buttons()[1].props.accessibilityLabel, "收起原始通知");
  const rawNodes = view.tree.root.findAll(
    (node: ReactTestInstance) => String(node.type) === "Text" && node.props.selectable === true && String(node.props.children).includes("[acp-status]"),
  );
  assert.equal(rawNodes.length, 1);
  assert.match(String(rawNodes[0].props.children), /7 of 62 shown\./);

  await view.pressButton(1);
  assert.doesNotMatch(view.text(), /\[acp-status\]/);
});

test("acp_status renders filtered tool/percent and preserves custom tool names in zh-CN and en", async (t) => {
  const zhFiltered = await renderNotice(t, SAMPLE_STATUS_FILTERED, "zh-CN");
  assert.match(zhFiltered.text(), /未压缩 12 条消息 · 16\.5K token · 执行（42%）/);
  assert.doesNotMatch(zhFiltered.text(), /m00010/);
  await zhFiltered.pressButton(0);
  assert.match(zhFiltered.text(), /按大小排序 · 已显示 2 \/ 12 · 执行 占可见 token 的 42%/);
  assert.match(zhFiltered.text(), /m00010.*执行.*8\.2K/);

  const enFiltered = await renderNotice(t, SAMPLE_STATUS_FILTERED, "en");
  assert.match(enFiltered.text(), /12 uncompressed messages · 16\.5K tokens · exec \(42%\)/);
  await enFiltered.pressButton(0);
  assert.match(enFiltered.text(), /Sorted by size · Showing 2 \/ 12 · exec is 42% of visible tokens/);

  const enCustom = await renderNotice(t, SAMPLE_STATUS_CUSTOM_FILTER, "en");
  assert.match(enCustom.text(), /1 uncompressed message · 4\.5K tokens · read_file \(15%\)/);
  await enCustom.pressButton(0);
  assert.match(enCustom.text(), /Sorted by age · Showing 1 \/ 1 · read_file is 15% of visible tokens/);
  assert.match(enCustom.text(), /m00020.*read_file.*4\.5K/);
});
