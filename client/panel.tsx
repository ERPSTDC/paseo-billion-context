import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  openExternalUrl, useAgent, useRpc, useTranslation, type PluginAgentPanelProps, type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, SettingsCard, SettingsSelect, useToast } from "@getpaseo/plugin/client/ui";
import { controlRpc, sessionRpc, statusRpc, type Session, type Status } from "../shared/contracts.ts";
import { messages } from "./messages.ts";

type Colors = PluginSurfaceProps["theme"]["colors"];
type Action = "start" | "restart" | "stop";

export function AgentPanel({ params, theme, openSettings }: PluginAgentPanelProps & { openSettings(): void }) {
  const provider = useAgent(params.agentId, (agent) => agent.provider);
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.panel}>
      <Dashboard colors={theme.colors} agentId={params.agentId} provider={provider} openSettings={openSettings} />
    </ScrollView>
  );
}

export function Overview({ theme }: PluginSurfaceProps) {
  return <Dashboard colors={theme.colors} />;
}

function Dashboard({ colors, agentId, provider, openSettings }: {
  colors: Colors;
  agentId?: string;
  provider?: string | null;
  openSettings?: () => void;
}) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const read = useRpc(statusRpc);
  const control = useRpc(controlRpc);
  const override = useRpc(sessionRpc);
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(!agentId);

  // Poll only while mounted. Discard pending results when a command or fresh read supersedes them.
  useEffect(() => {
    if (busy) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await read(agentId ? { agentId } : {});
        if (closed) return;
        setStatus(next);
        if (!next.running || next.mode === "external") setConfirm(null);
        setFailed(false);
      } catch {
        if (closed) return;
        setFailed(true);
      }
      timer = setTimeout(poll, 5000);
    };
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [read, agentId, revision, busy]);

  const act = async (command: () => Promise<{ ok: boolean }>) => {
    if (busy) return;
    setBusy(true);
    setConfirm(null);
    try {
      if (!(await command()).ok) toast.error(t("actionError"));
    } catch {
      toast.error(t("actionError"));
    } finally {
      setBusy(false);
      setRevision((n) => n + 1);
    }
  };

  const heading = [styles.heading, { color: colors.foreground }];
  const muted = [styles.small, { color: colors.foregroundMuted }];
  const card = [styles.card, { borderColor: colors.border, backgroundColor: colors.surface1 }];
  const button = (icon: string, label: string, onPress: () => void, danger = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={({ pressed }) => [
        styles.button, { borderColor: colors.border, backgroundColor: colors.surface0, opacity: busy || pressed ? 0.55 : 1 },
      ]}>
      <Icon name={icon} color={danger ? colors.statusDanger : colors.foreground} size={14} />
      <Text style={[styles.buttonText, { color: danger ? colors.statusDanger : colors.foreground }]}>{label}</Text>
    </Pressable>
  );
  const refresh = button("RefreshCw", t("refresh"), () => setRevision((n) => n + 1));
  if (failed) return (
    <View style={card}>
      <Text accessibilityRole="alert" style={muted}>{t("statusError")}</Text>
      <View style={styles.row}>{refresh}</View>
    </View>
  );
  if (!status) return <Loading />;

  const { enabled, paused, running, baseUrl, mode, current, sessionEnabled } = status;
  const supported = provider === "antigravity" || provider === "codex" || provider === "claude";
  const state = !enabled ? "disabled" : paused ? "paused" : running ? "online" : "offline";
  const color = state === "online" ? colors.statusSuccess
    : state === "offline" ? colors.statusDanger : colors.foregroundMuted;
  const source = (["direct", "environment", "system", "manual", "external"] as const)
    .find((key) => status.upstreamSource === key);
  const web = () => {
    if (baseUrl) void openExternalUrl(baseUrl + "/__bili/").catch(() => toast.error(t("webError")));
  };
  const number = (n: number) => n.toLocaleString(locale);
  const hasStats = running && !status.error;
  const diagnostics = [
    [t("upstreamMode"), source && running ? t(source) : "—"],
    [t("failOpen"), t(status.failOpen ? "on" : "off")],
    [t("reports"), status.reportCount ?? "—"],
    [t("blindTunnels"), hasStats ? status.blindTunnels : "—"],
    [t("unrecognizedPaths"), hasStats ? status.unrecognizedPaths : "—"],
    [t("conflicts"), hasStats ? status.conflicts : "—"],
  ] as const;

  return (
    <View style={styles.stack}>
      <View style={card}>
        <View style={styles.row}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <Text style={heading}>{t(state)}</Text>
          <Text style={muted}>{t(mode)}{status.version ? " · bili " + status.version : ""}</Text>
        </View>
        {baseUrl && <Text selectable style={muted}>{baseUrl}</Text>}
        {status.error && <Text accessibilityRole="alert" style={[styles.small, { color: colors.statusDanger }]}>
          {locale.startsWith("zh") ? chineseErrors[status.error] ?? status.error : status.error}
        </Text>}
        <View style={styles.row}>
          {refresh}
          {openSettings && button("Settings", t("settings"), openSettings)}
          {running && baseUrl && button("ExternalLink", t("webUi"), web)}
        </View>
        {enabled && mode === "managed" && (
          confirm && running ? (
            <>
              <Text style={muted}>{t("interrupt")}</Text>
              <View style={styles.row}>
                {button("X", t("cancel"), () => setConfirm(null))}
                {button("Check", t("confirm") + " · " + t(confirm), () => void act(() => control({ action: confirm })), true)}
              </View>
            </>
          ) : (
            <View style={styles.row}>
              {running ? (
                <>
                  {button("RotateCw", t("restart"), () => setConfirm("restart"))}
                  {button("Square", t("stop"), () => setConfirm("stop"), true)}
                </>
              ) : button("Play", t("start"), () => void act(() => control({ action: "start" })))}
            </View>
          )
        )}
      </View>

      {agentId && (
        <View style={styles.stack}>
          <View style={card}>
            <View style={styles.row}>
              <Text style={heading}>{t("current")}</Text>
              <Text style={muted}>{t(status.route)}</Text>
            </View>
            {provider && !supported ? <Text style={muted}>{t("unsupported")}</Text>
              : current ? <SessionUsage session={current} colors={colors} />
              : <Text style={muted}>{t("noMatch")}</Text>}
          </View>
          {supported && (
            <SettingsCard>
              <SettingsSelect label={t("sessionMode")} hint={t(status.providerEnabled === false ? "providerOff" : "nextOpen")}
                disabled={busy || !enabled || status.providerEnabled === false}
                value={sessionEnabled === null ? "inherit" : sessionEnabled ? "on" : "off"}
                options={([ "inherit", "on", "off" ] as const).map((value) => ({ value, label: t(value) }))}
                onValueChange={(value) => void act(() => override({
                  agentId, enabled: value === "inherit" ? null : value === "on",
                }))} />
            </SettingsCard>
          )}
        </View>
      )}

      <View style={card}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          onPress={() => setExpanded((open) => !open)} style={styles.row}>
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={16} color={colors.foreground} />
          <Text style={heading}>{t("diagnostics")}</Text>
        </Pressable>
        {expanded && diagnostics.map(([name, value]) => (
          <View style={styles.between} key={name}>
            <Text style={muted}>{name}</Text>
            <Text style={[styles.value, { color: colors.foreground }]}>{typeof value === "number" ? number(value) : value}</Text>
          </View>
        ))}
      </View>

      {!agentId && (
        <View style={card}>
          <Text style={heading}>{t("recent")}</Text>
          {!status.sessions.length && <Text style={muted}>{t("empty")}</Text>}
          {status.sessions.slice(0, 5).map((row) => (
            <View key={row.id} style={[styles.session, { borderColor: colors.border }]}>
              <Text selectable numberOfLines={1} style={muted}>{row.id}</Text>
              <SessionUsage session={row} colors={colors} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function SessionUsage({ session, colors }: { session: Session; colors: Colors }) {
  const { t, locale } = useTranslation(messages);
  const number = (n: number) => n.toLocaleString(locale);
  const { model, contextTokens, contextWindow, cacheHitPct } = session;
  const ratio = contextWindow > 0 ? (contextTokens / contextWindow) * 100 : null;
  const muted = [styles.small, { color: colors.foregroundMuted }];
  const metrics = [
    [t("blocks"), number(session.blocks)],
    [t("cacheHit"), cacheHitPct === null ? "—" : cacheHitPct + "%"],
    [t("requests"), number(session.requests)],
    [t("cached"), number(session.cachedTokens)],
  ] as const;
  return (
    <View style={styles.stack}>
      {!!model && <Text numberOfLines={1} style={[styles.value, { color: colors.foreground }]}>{model}</Text>}
      <View style={styles.between}>
        <Text style={muted}>{t("usage")}</Text>
        <Text style={[styles.value, { color: colors.foreground }]}>
          {number(contextTokens)}{ratio !== null && " / " + number(contextWindow) + " · " + ratio.toFixed(1) + "%"}
        </Text>
      </View>
      {ratio !== null && (
        <View style={[styles.track, { backgroundColor: colors.surface2 }]}>
          <View style={[styles.track, {
            width: `${Math.min(100, ratio)}%`, backgroundColor: ratio >= 90 ? colors.statusWarning : colors.accent,
          }]} />
        </View>
      )}
      <View style={styles.row}>
        {metrics.map(([name, value]) => (
          <View style={styles.metric} key={name}>
            <Text style={muted}>{name}</Text>
            <Text style={[styles.metricValue, { color: colors.foreground }]}>{value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const chineseErrors: Record<string, string> = {
  "Check the Billion Context settings": "请检查 Billion Context 设置",
  "Invalid external URL": "外部地址无效",
  "Invalid upstream proxy": "上游代理无效",
  "Port unavailable": "端口不可用",
  "Cannot launch bili": "无法启动 bili，请检查程序路径",
  "bili exited": "bili 已退出",
  "bili startup timed out": "bili 启动超时",
  "bili health check failed": "bili 健康检查失败",
  "bili statistics unavailable": "无法读取 bili 统计",
  "Proxy stopped": "代理已停止",
  "Proxy disabled": "代理未启用",
  "External proxy is read-only": "外部代理只可查看",
};

const styles = StyleSheet.create({
  panel: { padding: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
  stack: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 6 },
  session: { borderTopWidth: 1, paddingTop: 14, gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  heading: { fontSize: 15, fontWeight: "600" },
  small: { fontSize: 12, lineHeight: 17 },
  value: { fontSize: 13, fontWeight: "500", fontVariant: ["tabular-nums"] },
  button: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10,
    minHeight: 34, borderRadius: 8, borderWidth: 1 },
  buttonText: { fontSize: 13, fontWeight: "500" },
  track: { height: 6, borderRadius: 3 },
  metric: { flexGrow: 1, flexBasis: 96, gap: 3 },
  metricValue: { fontSize: 17, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
