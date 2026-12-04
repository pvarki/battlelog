import { Select, Stack } from "@mantine/core";
import { locations } from "../../../../server/src/services/drone-weather/locations.ts";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import type { DroneWeatherConfig } from "./widget.ts";

const places = Array.from(locations, ([value, label]) => ({ value, label }));

export default function DroneWeatherSettings({
  config,
  onChange,
}: WidgetConfigProps<DroneWeatherConfig>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <Select
        label="Forecast location"
        placeholder="Choose an FMI location"
        searchable
        clearable
        data={places}
        value={config.geoid ?? null}
        onChange={(geoid) => onChange({ ...config, geoid: geoid ?? undefined })}
      />
    </Stack>
  );
}
