import { SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import { embeddableUrl, type IframeConfig, isAppOrigin, type SandboxLevel } from "./widget.ts";

const REFRESH_OPTIONS = [
  { value: "off", label: t("common.off") },
  { value: "30", label: t("iframe.every30s") },
  { value: "60", label: t("iframe.everyMinute") },
  { value: "300", label: t("iframe.every5min") },
  { value: "900", label: t("iframe.every15min") },
  { value: "3600", label: t("iframe.everyHour") },
];

const SANDBOX_HELP: Record<SandboxLevel, string> = {
  strict: t("iframe.strictHelp"),
  standard: t("iframe.standardHelp"),
};

const urlError = (raw: string): string | undefined => {
  if (!raw.trim()) return undefined;
  const url = embeddableUrl(raw);
  if (!url) return t("iframe.httpOnly");
  if (isAppOrigin(url, window.location.origin)) return t("iframe.ownPages");
  return undefined;
};

const IframeConfigForm = ({ config, onChange }: WidgetConfigProps<IframeConfig>) => {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <TextInput
        label={t("iframe.pageUrl")}
        placeholder="https://example.com"
        description={t("iframe.pageUrlHint")}
        error={urlError(config.url)}
        value={config.url}
        onChange={(e) => onChange({ ...config, url: e.currentTarget.value })}
      />
      <Stack gap={4}>
        <Text fz="sm" fw={500}>
          {t("iframe.sandbox")}
        </Text>
        <SegmentedControl
          data={[
            { value: "standard", label: t("iframe.standard") },
            { value: "strict", label: t("iframe.strict") },
          ]}
          value={config.sandbox}
          onChange={(v) => onChange({ ...config, sandbox: v as SandboxLevel })}
        />
        <Text fz="xs" c="dimmed">
          {SANDBOX_HELP[config.sandbox]}
        </Text>
      </Stack>
      <Select
        label={t("iframe.autoRefresh")}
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
