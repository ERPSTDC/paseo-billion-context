import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  useTranslation,
  type PluginTimelineItemProps,
  type PluginTimelineTransformerContribution,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { parseCompression, type CompressionNotice } from "./compression.ts";
import { messages } from "./messages.ts";
import { parseStatusNotice, type StatusNotice } from "./status-notice.ts";

export const ACP_NOTICE_TRANSFORMER_ID = "acp-notice";
export const COMPRESSION_NOTICE_KIND = "compression-notice";
export const COMPRESSION_NOTICE_VERSION = 1;
export const STATUS_NOTICE_KIND = "status-notice";
export const STATUS_NOTICE_VERSION = 1;

export const transformAcpNotice: PluginTimelineTransformerContribution<"assistant_message">["transform"] = ({
  item,
}) => {
  const compression = parseCompression(item.text);
  if (compression) {
    return {
      items: [{
        type: "plugin",
        kind: COMPRESSION_NOTICE_KIND,
        version: COMPRESSION_NOTICE_VERSION,
        data: compression,
      }],
    };
  }
  const status = parseStatusNotice(item.text);
  if (status) {
    return {
      items: [{
        type: "plugin",
        kind: STATUS_NOTICE_KIND,
        version: STATUS_NOTICE_VERSION,
        data: status,
      }],
    };
  }
  return undefined;
};

function resolveMonoFont(platform?: "ios" | "android" | "web") {
  if (platform === "ios") return "ui-monospace";
  if (platform === "web") {
    return "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
  }
  return "monospace";
}

function NoticeShell({
  theme,
  layout,
  icon,
  summary,
  hint = "",
  warningText = "",
  headerLabel,
  raw,
  defaultExpanded = false,
  warning = false,
  renderDetails,
}: {
  theme: PluginTimelineItemProps["theme"];
  layout: PluginTimelineItemProps["layout"];
  icon: string;
  summary: string;
  hint?: string;
  warningText?: string;
  headerLabel: string;
  raw: string;
  defaultExpanded?: boolean;
  warning?: boolean;
  renderDetails: () => ReactNode;
}) {
  const { t } = useTranslation(messages);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showRaw, setShowRaw] = useState(defaultExpanded);

  useEffect(() => {
    setExpanded(defaultExpanded);
    setShowRaw(defaultExpanded);
  }, [raw, defaultExpanded]);

  const { colors } = theme;
  const baseSize = theme.fontSize?.base ?? 13;
  const smallSize = theme.fontSize?.sm ?? 12;
  const codeSize = theme.fontSize?.code ?? 12;
  const monoFont = resolveMonoFont(layout?.platform);
  const rawToggleLabel = t(showRaw ? "noticeHideRaw" : "noticeShowRaw");
  const iconColor = warning ? colors.statusWarning : colors.foregroundMuted;

  return (
    <View style={[
      styles.container,
      expanded && {
        borderColor: warning ? colors.statusWarning : colors.border,
        backgroundColor: colors.surface1,
      },
    ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={headerLabel}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((open) => !open)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <View style={styles.iconSlot}>
          <Icon name={icon} size={14} color={iconColor} />
        </View>
        <Text
          style={[
            styles.summary,
            {
              fontSize: baseSize,
              lineHeight: Math.round(baseSize * 1.4),
              color: expanded ? colors.foreground : colors.foregroundMuted,
            },
          ]}
        >
          {summary}
          {!!hint && <Text style={{ color: colors.foregroundMuted }}>{" · "}{hint}</Text>}
          {!!warningText && (
            <Text style={[styles.warningText, { color: colors.statusWarning }]}>
              {" · "}{warningText}
            </Text>
          )}
        </Text>
        <View style={styles.chevronSlot}>
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
        </View>
      </Pressable>

      {expanded && (
        <View style={[styles.details, { borderTopColor: colors.border, backgroundColor: colors.surface0 }]}>
          {renderDetails()}

          <View style={styles.rawSection}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={rawToggleLabel}
              accessibilityState={{ expanded: showRaw }}
              onPress={() => setShowRaw((open) => !open)}
              style={({ pressed }) => [styles.rawToggle, pressed && styles.pressed]}
            >
              <Icon name={showRaw ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
              <Text style={[styles.rawToggleText, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                {rawToggleLabel}
              </Text>
            </Pressable>

            {showRaw && (
              <View style={[styles.rawBox, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
                <Text
                  selectable
                  style={{
                    fontFamily: monoFont,
                    fontSize: codeSize,
                    lineHeight: Math.round(codeSize * 1.45),
                    color: colors.foreground,
                  }}
                >
                  {raw.trim()}
                </Text>
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

export function CompressionNoticeItem({ item, theme, layout }: PluginTimelineItemProps<CompressionNotice>) {
  const { data } = item;
  const { t, locale } = useTranslation(messages);
  const { colors } = theme;
  const smallSize = theme.fontSize?.sm ?? 12;
  const monoFont = resolveMonoFont(layout?.platform);
  const formatNumber = (n: number) => n.toLocaleString(locale);
  const listSeparator = locale.startsWith("zh") ? "、" : ", ";

  const summary = t("noticeSummary", {
    count: data.blocks,
    blocks: formatNumber(data.blocks),
    tokens: formatNumber(data.tokens),
  });
  const mediaHint = data.mediaCounts.length > 0 ? t("noticeMediaShort") : "";
  const extraWarningHint = data.hasOtherWarnings ? t("noticeExtraWarnings") : "";
  const headerLabel = [summary, mediaHint, extraWarningHint].filter(Boolean).join(" · ");

  return (
    <NoticeShell
      theme={theme}
      layout={layout}
      icon={data.hasOtherWarnings ? "AlertTriangle" : "Layers"}
      summary={summary}
      hint={layout?.compact ? "" : mediaHint}
      warningText={extraWarningHint}
      headerLabel={headerLabel}
      raw={data.raw}
      defaultExpanded={data.hasOtherWarnings}
      warning={data.hasOtherWarnings}
      renderDetails={() => {
        const mediaNote = data.mediaCounts.length === 1
          ? t("noticeMediaSingle", {
            count: data.mediaCounts[0],
            countLabel: formatNumber(data.mediaCounts[0]),
          })
          : data.mediaCounts.length > 1
            ? t("noticeMediaMultiple", {
              counts: data.mediaCounts.map(formatNumber).join(listSeparator),
            })
            : "";

        return (
          <>
            <View style={styles.metaRow}>
              <Text style={[styles.metaLabel, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                {t("noticeRanges")}
              </Text>
              <View style={styles.rangeList}>
                {data.ranges.map((range, index) => (
                  <Text
                    key={`${range}-${index}`}
                    selectable
                    numberOfLines={1}
                    style={[
                      styles.rangeItem,
                      { fontFamily: monoFont, fontSize: smallSize, color: colors.foreground },
                    ]}
                  >
                    {range}
                  </Text>
                ))}
              </View>
            </View>

            {!!data.foldedAt && (
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                  {t("noticeFoldedAt")}
                </Text>
                <Text
                  selectable
                  style={[styles.metaValue, { fontSize: smallSize, color: colors.foreground }]}
                >
                  {data.foldedAt}
                </Text>
              </View>
            )}

            {!!mediaNote && (
              <Text
                style={[
                  styles.note,
                  {
                    fontSize: smallSize,
                    lineHeight: Math.round(smallSize * 1.45),
                    color: colors.foregroundMuted,
                  },
                ]}
              >
                {mediaNote}
              </Text>
            )}

            {data.hasOtherWarnings && (
              <Text
                accessibilityRole="alert"
                style={[
                  styles.note,
                  styles.warningText,
                  {
                    fontSize: smallSize,
                    lineHeight: Math.round(smallSize * 1.45),
                    color: colors.statusWarning,
                  },
                ]}
              >
                {t("noticeOtherWarnings")}
              </Text>
            )}
          </>
        );
      }}
    />
  );
}

const sortKeys = {
  time: "statusSortTime",
  size: "statusSortSize",
  tool: "statusSortTool",
  age: "statusSortAge",
} as const;

const noteKeys = {
  aged: "statusNoteAged",
  newest: "statusNoteNewest",
  protected: "statusNoteProtected",
} as const;

export function StatusNoticeItem({ item, theme, layout }: PluginTimelineItemProps<StatusNotice>) {
  const { data } = item;
  const { t, locale } = useTranslation(messages);
  const { colors } = theme;
  const smallSize = theme.fontSize?.sm ?? 12;
  const monoFont = resolveMonoFont(layout?.platform);
  const formatNumber = (n: number) => n.toLocaleString(locale);
  const formatTool = (tool: string) =>
    tool === "text" ? t("statusToolText") : tool === "exec" ? t("statusToolExec") : tool;

  const summary = t("statusSummary", {
    count: data.total,
    total: formatNumber(data.total),
    tokens: data.tokens,
  });
  const filterTool = data.toolFilter ? formatTool(data.toolFilter) : "";
  const filterHint = data.toolFilter
    ? t("statusFilterShort", { tool: filterTool, percent: data.percent })
    : "";
  const headerLabel = [summary, filterHint].filter(Boolean).join(" · ");

  return (
    <NoticeShell
      theme={theme}
      layout={layout}
      icon="List"
      summary={summary}
      hint={filterHint}
      headerLabel={headerLabel}
      raw={data.raw}
      renderDetails={() => {
        const metaParts = [
          t(sortKeys[data.sort]),
          t("statusShown", { shown: formatNumber(data.rows.length), total: formatNumber(data.total) }),
          data.toolFilter ? t("statusFilterDetail", { tool: filterTool, percent: data.percent }) : "",
        ].filter(Boolean);

        return (
          <>
            <Text
              style={[
                styles.note,
                styles.tabular,
                { fontSize: smallSize, lineHeight: Math.round(smallSize * 1.4), color: colors.foregroundMuted },
              ]}
            >
              {metaParts.join(" · ")}
            </Text>

            <View style={styles.table}>
              <View style={[styles.tableRow, styles.tableHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.colRef, styles.tableHeaderText, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                  {t("statusColRef")}
                </Text>
                <Text style={[styles.colType, styles.tableHeaderText, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                  {t("statusColType")}
                </Text>
                <Text style={[styles.colTokens, styles.tableHeaderText, { fontSize: smallSize, color: colors.foregroundMuted }]}>
                  {t("statusColTokens")}
                </Text>
              </View>

              {data.rows.map((row, index) => {
                const isUnrefed = row.ref === "(unrefed)";
                const refLabel = isUnrefed ? t("statusUnrefed") : row.ref;
                const toolLabel = formatTool(row.tool);
                const noteLabel = row.note ? t(noteKeys[row.note]) : "";
                return (
                  <View key={`${row.ref}-${index}`} style={styles.tableRow}>
                    <Text
                      selectable={!isUnrefed}
                      style={[
                        styles.colRef,
                        styles.tabular,
                        !isUnrefed && { fontFamily: monoFont },
                        {
                          fontSize: smallSize,
                          lineHeight: Math.round(smallSize * 1.4),
                          color: isUnrefed ? colors.foregroundMuted : colors.foreground,
                        },
                      ]}
                    >
                      {refLabel}
                    </Text>
                    <Text
                      style={[
                        styles.colType,
                        {
                          fontSize: smallSize,
                          lineHeight: Math.round(smallSize * 1.4),
                          color: colors.foreground,
                        },
                      ]}
                    >
                      {toolLabel}
                      {!!noteLabel && (
                        <Text style={{ color: colors.foregroundMuted }}>{" · "}{noteLabel}</Text>
                      )}
                    </Text>
                    <Text
                      style={[
                        styles.colTokens,
                        styles.tabular,
                        {
                          fontSize: smallSize,
                          lineHeight: Math.round(smallSize * 1.4),
                          color: colors.foreground,
                        },
                      ]}
                    >
                      {row.tokens}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: "stretch",
    minWidth: 0,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "transparent",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 6,
  },
  pressed: {
    opacity: 0.72,
  },
  iconSlot: {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  summary: {
    flex: 1,
    minWidth: 0,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  warningText: {
    fontWeight: "500",
  },
  chevronSlot: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  details: {
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: 6,
  },
  metaLabel: {
    flexShrink: 0,
  },
  metaValue: {
    flexShrink: 1,
    minWidth: 0,
    fontVariant: ["tabular-nums"],
  },
  rangeList: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 8,
    rowGap: 2,
  },
  rangeItem: {
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  note: {
    flexShrink: 1,
    minWidth: 0,
  },
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  table: {
    width: "100%",
    maxWidth: 430,
    gap: 3,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingVertical: 1,
  },
  tableHeader: {
    borderBottomWidth: 1,
    paddingBottom: 4,
    marginBottom: 2,
  },
  tableHeaderText: {
    fontWeight: "500",
  },
  colRef: {
    width: 78,
    flexShrink: 0,
  },
  colType: {
    flex: 1,
    minWidth: 0,
  },
  colTokens: {
    minWidth: 52,
    flexShrink: 0,
    textAlign: "right",
  },
  rawSection: {
    gap: 6,
    paddingTop: 2,
  },
  rawToggle: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingVertical: 2,
  },
  rawToggleText: {
    fontWeight: "500",
  },
  rawBox: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
  },
});
