import { SegmentedControl, Select, Stack, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { QueryEditor } from "../../event-binding/editors.tsx";
import type { GalleryConfig } from "./widget.ts";
export default function GallerySettings({ config, onChange }: WidgetConfigProps<GalleryConfig>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <SegmentedControl
        aria-label="Gallery layout"
        data={[
          { value: "grid", label: "Grid" },
          { value: "carousel", label: "Carousel" },
        ]}
        value={config.layout}
        onChange={(value) =>
          onChange({ ...config, layout: value === "carousel" ? "carousel" : "grid" })
        }
      />
      <Select
        label="Image source"
        data={[
          { value: "curated", label: "Curated images" },
          { value: "events", label: "Event image field" },
        ]}
        value={config.source}
        onChange={(v) =>
          onChange(
            v === "events"
              ? { ...config, source: "events", types: config.types.trim() ? config.types : "image" }
              : { ...config, source: "curated" },
          )
        }
      />
      {config.source === "events" && (
        <>
          <QueryEditor query={config} onChange={onChange} />
          <TextInput
            label="Event name contains"
            placeholder="Any name"
            maxLength={200}
            value={config.search}
            onChange={(e) => onChange({ ...config, search: e.currentTarget.value })}
          />
          <TextInput
            label="Image field in event data"
            description="Use images for image events."
            value={config.field}
            onChange={(e) => onChange({ ...config, field: e.currentTarget.value })}
          />
        </>
      )}
    </Stack>
  );
}
