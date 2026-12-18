import { Select, Stack, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { QueryEditor } from "../../event-binding/editors.tsx";
import type { GalleryConfig } from "./widget.ts";
export default function GallerySettings({ config, onChange }: WidgetConfigProps<GalleryConfig>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <Select
        label="Image source"
        data={[
          { value: "curated", label: "Curated images" },
          { value: "events", label: "Event image field" },
        ]}
        value={config.source}
        onChange={(v) => onChange({ ...config, source: v === "events" ? "events" : "curated" })}
      />
      {config.source === "events" && (
        <>
          <QueryEditor query={config} onChange={onChange} />
          <TextInput
            label="Image field in event data"
            value={config.field}
            onChange={(e) => onChange({ ...config, field: e.currentTarget.value })}
          />
        </>
      )}
    </Stack>
  );
}
