import { SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { embeddableUrl, type IframeConfig, isAppOrigin, type SandboxLevel } from "./widget.ts";

const REFRESH_OPTIONS = [
  { value: "off", label: "Off" },
  { value: "30", label: "Every 30 seconds" },
  { value: "60", label: "Every minute" },
  { value: "300", label: "Every 5 minutes" },
  { value: "900", label: "Every 15 minutes" },
  { value: "3600", label: "Every hour" },
];

const SANDBOX_HELP: Record<SandboxLevel, string> = {
  strict: "No scripts, forms or popups — static pages only.",
  standard:
    "Scripts, forms and popups run. The page keeps its own origin but can't reach BattleLog.",
};

const urlError = (raw: string): string | undefined => {
  if (!raw.trim()) return undefined;
  const url = embeddableUrl(raw);
  if (!url) return "Only http:// and https:// addresses can be embedded";
  if (isAppOrigin(url, window.location.origin)) return "BattleLog's own pages can't be embedded";
  return undefined;
};

const IframeConfigForm = ({ config, onChange }: WidgetConfigProps<IframeConfig>) => {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <TextInput
        label="Page URL"
        placeholder="https://example.com"
        description="Any http or https address. Many sites refuse to be embedded; those can still be opened in a new tab."
        error={urlError(config.url)}
        value={config.url}
        onChange={(e) => onChange({ ...config, url: e.currentTarget.value })}
      />
      <Stack gap={4}>
        <Text fz="sm" fw={500}>
          Sandbox
        </Text>
        <SegmentedControl
          data={[
            { value: "standard", label: "Standard" },
            { value: "strict", label: "Strict" },
          ]}
          value={config.sandbox}
          onChange={(v) => onChange({ ...config, sandbox: v as SandboxLevel })}
        />
        <Text fz="xs" c="dimmed">
          {SANDBOX_HELP[config.sandbox]}
        </Text>
      </Stack>
      <Select
        label="Auto-refresh"
        data={REFRESH_OPTIONS}
        value={config.refreshSeconds ? String(config.refreshSeconds) : "off"}
        allowDeselect={false}
        onChange={(v) =>
          onChange({ ...config, refreshSeconds: v && v !== "off" ? Number(v) : undefined })
        }
      />
    </Stack>
  );
};

export default IframeConfigForm;
