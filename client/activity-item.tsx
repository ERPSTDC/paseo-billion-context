import { StyleSheet, Text, View } from "react-native";
import { useTranslation, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import type { ActivityNotice } from "./activity-notice.ts";
import { messages } from "./messages.ts";
import { NoticeShell, noticeStyles, resolveMonoFont } from "./notice.tsx";

const generationKeys = {
  young: "activityGenYoung",
  old: "activityGenOld",
} as const;

const WIDE_CHAR = /[\u1100-\u115F\u2E80-\u303E\u3040-\u33FF\u3400-\u4DBF\u4E00-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/u;
const TIER_PART = /^(T[123]): (\S+) \(([1-9]\d{0,15}) blocks\)$/;

function charWidth(ch: string): number {
  return (ch.codePointAt(0) ?? 0) > 0xffff || WIDE_CHAR.test(ch) ? 2 : 1;
}

function clipByWidth(value: string, maxWidth: number): string {
  const normalized = value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim()
    || value.replace(/[\r\n]+/g, " ");
  const chars = Array.from(normalized);
  let total = 0;
  for (const ch of chars) total += charWidth(ch);
  if (total <= maxWidth) return normalized;

  const limit = Math.max(1, maxWidth - 1);
  let used = 0;
  let out = "";
  for (const ch of chars) {
    const width = charWidth(ch);
    if (used + width > limit) break;
    out += ch;
    used += width;
  }
  return `${out}…`;
}

function resolveSearchQueryBudget(compact: boolean, isZh: boolean, originals: boolean): number {
  if (!compact) return originals ? 36 : 42;
  if (originals) return isZh ? 14 : 10;
  return isZh ? 18 : 16;
}

export function ActivityNoticeItem({ item, theme, layout }: PluginTimelineItemProps<ActivityNotice>) {
  const { data } = item;
  const { t, locale } = useTranslation(messages);
  const { colors } = theme;
  const smallSize = theme.fontSize?.sm ?? 12;
  const detailLineHeight = Math.round(smallSize * 1.45);
  const monoFont = resolveMonoFont(layout?.platform);
  const formatNumber = (n: number) => n.toLocaleString(locale);
  const isZh = locale.startsWith("zh");
  const listSeparator = isZh ? "、" : ", ";

  if (data.kind === "blocks") {
    const summary = t("activityBlocksSummary", {
      count: data.total,
      total: formatNumber(data.total),
      original: data.original,
      summary: data.summary,
    });
    const showCountMeta = data.rows.length > 0 && data.rows.length < data.total;
    const formattedTiers = (() => {
      if (!data.tiers) return "";
      const parts = data.tiers.split(" | ");
      const formatted: string[] = [];
      for (const part of parts) {
        const match = TIER_PART.exec(part);
        if (!match) return data.tiers;
        const count = Number(match[3]);
        formatted.push(t("activityTierPart", {
          count,
          tier: match[1],
          tokens: match[2],
          countLabel: formatNumber(count),
        }));
      }
      return formatted.join(" · ");
    })();

    return (
      <NoticeShell
        theme={theme}
        layout={layout}
        icon="Layers"
        summary={summary}
        headerLabel={summary}
        raw={data.raw}
        renderDetails={() => (
          <>
            {showCountMeta && (
              <Text
                style={[
                  noticeStyles.note,
                  noticeStyles.tabular,
                  { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted },
                ]}
              >
                {t("activityBlocksShown", {
                  shown: formatNumber(data.rows.length),
                  total: formatNumber(data.total),
                })}
              </Text>
            )}

            {!!formattedTiers && (
              <View style={noticeStyles.metaRow}>
                <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
                  {t("activityBlocksTiers")}
                </Text>
                <Text
                  selectable
                  style={[noticeStyles.metaValue, noticeStyles.tabular, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground }]}
                >
                  {formattedTiers}
                </Text>
              </View>
            )}

            {!!data.surface && (
              <View style={noticeStyles.metaRow}>
                <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
                  {t("activityBlocksSurface")}
                </Text>
                <Text
                  selectable
                  style={[
                    noticeStyles.metaValue,
                    { fontFamily: monoFont, fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                  ]}
                >
                  {data.surface}
                </Text>
              </View>
            )}

            {data.rows.length > 0 && (
              <View style={styles.blockList}>
                {data.rows.map((row, index) => {
                  const genKey = generationKeys[row.generation.toLowerCase() as keyof typeof generationKeys];
                  const genLabel = row.generation ? (genKey ? t(genKey) : row.generation) : "";
                  const hasAge = Boolean(row.generation);
                  const metaParts = [
                    t("activityBlockMsgs", { count: row.count, countLabel: formatNumber(row.count) }),
                    hasAge ? t("activityBlockAge", { age: formatNumber(row.age) }) : "",
                    hasAge && genLabel ? genLabel : "",
                    row.nested.length > 0
                      ? t("activityBlockNested", { nested: row.nested.join(listSeparator) })
                      : "",
                  ].filter(Boolean);

                  return (
                    <View
                      key={`${row.id}-${index}`}
                      style={[
                        styles.blockItem,
                        index > 0 && [styles.blockDivider, { borderTopColor: colors.border }],
                      ]}
                    >
                      <View style={styles.blockHeader}>
                        <Text
                          selectable
                          style={[
                            noticeStyles.emphasis,
                            noticeStyles.tabular,
                            { fontFamily: monoFont, fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                          ]}
                        >
                          {row.id}
                        </Text>
                        <View
                          style={[
                            styles.tierBadge,
                            { borderColor: colors.border, backgroundColor: colors.surface1 },
                          ]}
                        >
                          <Text
                            style={[
                              noticeStyles.tabular,
                              {
                                fontFamily: monoFont,
                                fontSize: Math.max(10, smallSize - 1),
                                lineHeight: Math.round(Math.max(10, smallSize - 1) * 1.3),
                                color: colors.foregroundMuted,
                              },
                            ]}
                          >
                            {row.tier}
                          </Text>
                        </View>
                        <Text
                          style={[
                            noticeStyles.tabular,
                            { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                          ]}
                        >
                          {`${row.original} → ${row.summary}`}
                        </Text>
                      </View>

                      {!!row.topic && (
                        <Text
                          selectable
                          style={[
                            noticeStyles.note,
                            { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                          ]}
                        >
                          <Text style={{ color: colors.foregroundMuted }}>{`${t("activityBlockTopic")} `}</Text>
                          {row.topic}
                        </Text>
                      )}

                      <Text
                        selectable={row.nested.length > 0}
                        style={[
                          noticeStyles.note,
                          noticeStyles.tabular,
                          { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted },
                        ]}
                      >
                        {metaParts.join(" · ")}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      />
    );
  }

  if (data.kind === "search") {
    const countLabel = formatNumber(data.count);
    const formatSummary = (query: string) =>
      data.originals
        ? t("activitySearchOriginals", { count: data.count, query, countLabel })
        : t("activitySearchBlocks", { count: data.count, query, countLabel });
    const queryBudget = resolveSearchQueryBudget(Boolean(layout?.compact), isZh, data.originals);
    const compactQuery = clipByWidth(data.query, queryBudget);
    const summary = formatSummary(compactQuery);
    const headerLabel = formatSummary(data.query);
    const detailResult = data.originals
      ? t("activitySearchDetailOriginals", { count: data.count, countLabel })
      : t("activitySearchDetailBlocks", { count: data.count, countLabel });

    return (
      <NoticeShell
        theme={theme}
        layout={layout}
        icon="Search"
        summary={summary}
        headerLabel={headerLabel}
        raw={data.raw}
        renderDetails={() => (
          <>
            <View style={noticeStyles.metaRow}>
              <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
                {t("activitySearchQueryLabel")}
              </Text>
              <Text
                selectable
                style={[
                  noticeStyles.metaValue,
                  { fontFamily: monoFont, fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                ]}
              >
                {data.query}
              </Text>
            </View>

            <View style={noticeStyles.metaRow}>
              <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
                {t("activitySearchResultLabel")}
              </Text>
              <Text
                style={[
                  noticeStyles.metaValue,
                  { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                ]}
              >
                {detailResult}
              </Text>
            </View>
          </>
        )}
      />
    );
  }

  const countLabel = formatNumber(data.count);
  const summary = t("activityExpandSummary", {
    count: data.count,
    id: data.id,
    countLabel,
  });
  const fullHint = data.range || (data.full ? t("activityExpandFullHint") : "");
  const compactHint = data.range ? clipByWidth(data.range, layout?.compact ? 18 : 36) : (data.full ? t("activityExpandFullHint") : "");
  const headerLabel = [summary, fullHint].filter(Boolean).join(" · ");

  return (
    <NoticeShell
      theme={theme}
      layout={layout}
      icon="FileText"
      summary={summary}
      hint={layout?.compact ? "" : compactHint}
      headerLabel={headerLabel}
      raw={data.raw}
      renderDetails={() => (
        <>
          <View style={noticeStyles.metaRow}>
            <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
              {t("activityExpandBlockLabel")}
            </Text>
            <Text
              selectable
              style={[
                noticeStyles.metaValue,
                noticeStyles.emphasis,
                { fontFamily: monoFont, fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
              ]}
            >
              {data.id}
            </Text>
          </View>

          <View style={noticeStyles.metaRow}>
            <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
              {t("activityExpandCountLabel")}
            </Text>
            <Text
              style={[
                noticeStyles.metaValue,
                { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
              ]}
            >
              {t("activityExpandCountValue", { count: data.count, countLabel })}
              {data.full && (
                <Text style={{ color: colors.foregroundMuted }}>{` · ${t("activityExpandFullDetail")}`}</Text>
              )}
            </Text>
          </View>

          {!!data.range && (
            <View style={noticeStyles.metaRow}>
              <Text style={[noticeStyles.metaLabel, { fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foregroundMuted }]}>
                {t("activityExpandRangeLabel")}
              </Text>
              <Text
                selectable
                style={[
                  noticeStyles.metaValue,
                  { fontFamily: monoFont, fontSize: smallSize, lineHeight: detailLineHeight, color: colors.foreground },
                ]}
              >
                {data.range}
              </Text>
            </View>
          )}
        </>
      )}
    />
  );
}

const styles = StyleSheet.create({
  blockList: {
    gap: 6,
  },
  blockItem: {
    gap: 2,
  },
  blockDivider: {
    borderTopWidth: 1,
    paddingTop: 6,
  },
  blockHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 2,
  },
  tierBadge: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
});
