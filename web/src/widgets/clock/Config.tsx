import { Input, SegmentedControl, Select, Stack } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import type { ClockConfig } from "./widget.ts";

const timeZones = Intl.supportedValuesOf("timeZone");

const ClockConfigForm = ({ config, onChange }: WidgetConfigProps<ClockConfig>) => (
  <Stack>
    <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
    <Select
      label={t("clock.timeZone")}
      placeholder={t("clock.systemDefault")}
      searchable
      clearable
      data={timeZones}
      value={config.timeZone ?? null}
      onChange={(value) => onChange({ ...config, timeZone: value ?? undefined })}
    />
    <Input.Wrapper label={t("clock.timeFormat")}>
      <SegmentedControl
        fullWidth
        data={[
          { label: t("clock.24h"), value: "24h" },
          { label: t("clock.12h"), value: "12h" },
        ]}
        value={config.format}
        onChange={(value) => onChange({ ...config, format: value as ClockConfig["format"] })}
      />
    </Input.Wrapper>
  </Stack>
);

export default ClockConfigForm;
