import type { PluginAgentCommandContext, PluginAgentPanelProps, PluginClientContext } from "@getpaseo/plugin/client";
import { messages } from "./client/messages.ts";
import { AgentPanel, Overview } from "./client/panel.tsx";
import { SettingsScreen } from "./client/settings.tsx";
import { settingsDefinition } from "./shared/settings.ts";

const openPanel = ({ workspaceLayout, agent }: PluginAgentCommandContext) => {
  workspaceLayout.open({ panelId: "compression", params: { agentId: agent.id } });
};

export default function contribute(client: PluginClientContext) {
  const icon = "Layers";
  const title = messages.message("panel");
  const keywords = ["bili", "antigravity", "codex", "claude", "compression", "压缩"];
  const openSettings = () => client.openSettings(settingsDefinition.id);
  const registrations = [
    client.addSettingsScreen({
      id: settingsDefinition.id, icon: "Settings", title: messages.message("settings"), Component: SettingsScreen,
    }),
    client.addSettingsScreen({
      id: "overview", icon: "Activity", title: messages.message("overview"), Component: Overview,
    }),
    client.addAgentPanel({
      id: "compression", icon, title, locations: ["workspace", "explorer"],
      Component: (props: PluginAgentPanelProps) => <AgentPanel key={props.params.agentId} {...props} openSettings={openSettings} />,
    }),
    client.addCommandCenterItem({
      id: "compression", context: "agent", icon, title, keywords, onSelect: openPanel,
    }),
    client.addCommandCenterItem({
      id: "overview", context: "global", icon, title: messages.message("overviewCommand"), keywords,
      onSelect: () => client.openSettings("overview"),
    }),
    client.addSlashCommand({ name: "bili", description: title, argumentHint: "", context: "agent", onSubmit: openPanel }),
  ];
  return async () => {
    await Promise.all(registrations.reverse().map((remove) => remove()));
  };
}
