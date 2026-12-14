import { useState } from "react";
import { View } from "react-native";
import { useSettings, useTranslation, type SettingsState } from "@getpaseo/plugin/client";
import {
  Loading, SettingsAction, SettingsCard, SettingsInput,
  SettingsSection, SettingsSelect, SettingsSwitch, useToast,
} from "@getpaseo/plugin/client/ui";
import { settingsDefinition, settingsSchema, type Settings } from "../shared/settings.ts";
import { messages } from "./messages.ts";

type Ready = Extract<SettingsState<typeof settingsSchema>, { status: "ready" }>;
type Draft = Omit<Settings, "port"> & { port: string };

export function SettingsScreen() {
  const { t } = useTranslation(messages);
  const state = useSettings(settingsDefinition);
  if (state.status === "loading") return <Loading />;
  if (state.status !== "ready") {
    return (
      <SettingsCard>
        <SettingsAction label={t("readError")} actionLabel={t("reload")} onPress={() => void state.reload()} />
        {state.status === "invalid" && (
          <SettingsAction label={t("settings")} actionLabel={t("reset")} disabled={state.saving}
            onPress={() => void state.reset()} />
        )}
      </SettingsCard>
    );
  }
  return <Form key={state.revision} state={state} />;
}

function Form({ state }: { state: Ready }) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>({ ...state.values, port: String(state.values.port) });
  const change = <K extends keyof Draft>(key: K) =>
    (value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const managed = draft.mode === "managed";
  const manual = managed && draft.upstreamMode === "manual";

  // Ignore unfinished edits in fields hidden by a change of mode.
  const parsed = settingsSchema.safeParse({
    ...draft,
    port: managed ? (/^\d+$/.test(draft.port) ? Number(draft.port) : NaN) : state.values.port,
    binary: managed ? draft.binary : state.values.binary,
    externalUrl: managed ? state.values.externalUrl : draft.externalUrl,
    upstreamMode: managed ? draft.upstreamMode : state.values.upstreamMode,
    upstreamProxy: manual ? draft.upstreamProxy : state.values.upstreamProxy,
    modelWindows: managed ? draft.modelWindows : state.values.modelWindows,
    modelMaxOutputs: managed ? draft.modelMaxOutputs : state.values.modelMaxOutputs,
  });
  const changed = parsed.success && Object.keys(parsed.data).some((key) =>
    parsed.data[key as keyof Settings] !== state.values[key as keyof Settings]);
  const input = (key: "workspaces" | "target" | "binary" | "port" | "upstreamProxy" | "externalUrl" | "modelWindows" | "modelMaxOutputs",
    hint?: string, placeholder?: string) => (
    <SettingsInput key={key} label={t(key)} hint={hint} placeholder={placeholder}
      initialValue={draft[key]} onChangeText={change(key)} disabled={state.saving}
      error={parsed.error?.issues.some((issue) => issue.path[0] === key) ? t("invalid") : null} />
  );
  const save = async () => {
    if (!parsed.success || state.saving || !changed) return;
    if (await state.save(parsed.data, state.revision)) toast.show(t("saved"), { variant: "success" });
  };

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection title={t("general")}>
        <SettingsCard>
          <SettingsSwitch label={t("enabled")} hint={t("enabledHint")} value={draft.enabled}
            onValueChange={change("enabled")} disabled={state.saving} />
          <SettingsSwitch label={t("failOpen")} hint={t("failOpenHint")} value={draft.failOpen}
            onValueChange={change("failOpen")} disabled={state.saving} />
          {input("workspaces", t("workspacesHint"))}
          {input("target", t("targetHint"))}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("proxy")}>
        <SettingsCard>
          <SettingsSelect label={t("mode")} value={draft.mode} disabled={state.saving}
            options={[{ value: "managed", label: t("managed") }, { value: "external", label: t("external") }]}
            onValueChange={change("mode")} />
          {!managed && input("externalUrl", t("externalUrlHint"))}
          {managed && input("binary", t("binaryHint"))}
          {managed && input("port", t("portHint"))}
          {managed && (
            <SettingsSelect label={t("upstreamMode")} value={draft.upstreamMode} disabled={state.saving}
              hint={draft.upstreamMode === "auto" ? t("autoHint") : undefined}
              options={([ "auto", "manual", "direct" ] as const).map((value) => ({ value, label: t(value) }))}
              onValueChange={change("upstreamMode")} />
          )}
          {manual && input("upstreamProxy", t("upstreamProxyHint"))}
        </SettingsCard>
      </SettingsSection>

      {managed && (
        <SettingsSection title={t("limits")}>
          <SettingsCard>
            {input("modelWindows", t("limitsHint"), '{"gemini-4-neon-xhigh":1048576}')}
            {input("modelMaxOutputs", undefined, '{"gemini-4-neon-xhigh":65536}')}
          </SettingsCard>
        </SettingsSection>
      )}

      <SettingsCard>
        <SettingsAction label={t("changes")} hint={t("changesHint")} actionLabel={t(state.saving ? "saving" : "save")}
          onPress={() => void save()} disabled={!changed || state.saving} error={state.saveError ? t("saveError") : null} />
        {state.saveError && (
          <SettingsAction label={t("settings")} actionLabel={t("reload")} onPress={() => void state.reload()} />
        )}
      </SettingsCard>
    </View>
  );
}
