import { SegmentedControl, Select, Stack, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { QueryEditor } from "../../event-binding/editors.tsx";
import { t } from "../../i18n/index.ts";
import type { GalleryConfig } from "./widget.ts";
export default function GallerySettings({ config, onChange }: WidgetConfigProps<GalleryConfig>) {
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <SegmentedControl
        aria-label={t("widgets.gallery.galleryLayout")}
        data={[
          { value: "grid", label: t("widgets.gallery.grid") },
          { value: "carousel", label: t("widgets.gallery.carousel") },
        ]}
        value={config.layout}
        onChange={(value) =>
          onChange({ ...config, layout: value === "carousel" ? "carousel" : "grid" })
        }
      />
      <Select
        label={t("widgets.gallery.imageSource")}
        data={[
          { value: "curated", label: t("widgets.gallery.curatedImages") },
          { value: "events", label: t("widgets.gallery.eventImageField") },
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
            label={t("widgets.gallery.eventNameContains")}
            placeholder={t("widgets.gallery.anyName")}
            maxLength={200}
            value={config.search}
            onChange={(e) => onChange({ ...config, search: e.currentTarget.value })}
          />
          <TextInput
            label={t("widgets.gallery.imageFieldInEventData")}
            description={t("widgets.gallery.useImagesForImageEvents")}
            value={config.field}
            onChange={(e) => onChange({ ...config, field: e.currentTarget.value })}
          />
        </>
      )}
    </Stack>
  );
}
