import { Stack } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";

/** Settings of a drone widget whose only option is its title. */
export default function DroneTitleConfig<T extends { title?: string }>({
  config,
  onChange,
}: WidgetConfigProps<T>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
    </Stack>
  );
}
