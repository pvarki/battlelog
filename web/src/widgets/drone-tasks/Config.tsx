import { NumberInput, SegmentedControl, Stack } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { DEFAULT_WAIT_MINUTES, type DroneTasksConfig, TASK_LIST_MODES } from "./widget.ts";

export default function DroneTasksSettings({
  config,
  onChange,
}: WidgetConfigProps<DroneTasksConfig>) {
  const mode = config.mode ?? "queue";
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <SegmentedControl
        data={Object.entries(TASK_LIST_MODES).map(([value, label]) => ({ value, label }))}
        value={mode}
        onChange={(m) => onChange({ ...config, mode: m as DroneTasksConfig["mode"] })}
      />
      {mode === "own" && (
        <NumberInput
          label="Long wait (minutes)"
          description="A request waiting this long shows its age in yellow"
          min={1}
          max={24 * 60}
          allowDecimal={false}
          value={config.waitMinutes ?? DEFAULT_WAIT_MINUTES}
          onChange={(value) => {
            if (typeof value === "number") onChange({ ...config, waitMinutes: value });
          }}
        />
      )}
    </Stack>
  );
}
