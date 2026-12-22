import { SegmentedControl, Stack } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { type DroneMissionConfig, MISSION_PARTS } from "./widget.ts";

export default function DroneMissionSettings({
  config,
  onChange,
}: WidgetConfigProps<DroneMissionConfig>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <SegmentedControl
        data={Object.entries(MISSION_PARTS).map(([value, label]) => ({ value, label }))}
        value={config.show ?? "both"}
        onChange={(show) => onChange({ ...config, show: show as DroneMissionConfig["show"] })}
      />
    </Stack>
  );
}
