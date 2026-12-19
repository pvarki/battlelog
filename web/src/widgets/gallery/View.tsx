import { Box, Loader, Stack, Text } from "@mantine/core";
import { ImageEventUpload } from "../../components/ImageEventUpload.tsx";
import { ImageTagEditor } from "../../components/ImageTagEditor.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { DOC_STATUS_LABEL, useWidgetDocument } from "../../dashboard/useEventDocument.ts";
import {
  activeDataFilters,
  type EventFilter,
  matchesEventFilter,
  queryFor,
} from "../../event-binding/filter.ts";
import { getPath } from "../../event-binding/paths.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { t } from "../../i18n/index.ts";
import { readImages } from "../../media/images.ts";
import { ImageEditor } from "../../media/Images.tsx";
import { ImageStrip } from "../../media/ImageViewer.tsx";
import { type GalleryConfig, galleryDocument, galleryFilter } from "./widget.ts";

function Curated(props: WidgetViewProps<GalleryConfig>) {
  const { value, status, update } = useWidgetDocument({ ...props, document: galleryDocument });
  return (
    <>
      {props.editMode ? (
        <ImageEditor
          items={value.images}
          onChange={(images) => update({ images })}
          disabled={status === "loading" || status === "unavailable"}
        />
      ) : value.images.length ? (
        <ImageStrip items={value.images} layout={props.config.layout} />
      ) : (
        <Text size="sm">{t("widgets.gallery.addImagesInDashboardEdit")}</Text>
      )}
      <Text role="status" size="xs">
        {DOC_STATUS_LABEL[status]}
      </Text>
    </>
  );
}
function EventPhotos({
  filter,
  field,
  layout,
}: {
  filter: EventFilter;
  field: string;
  layout: GalleryConfig["layout"];
}) {
  const { events, failed } = useLiveEvents({
    query: queryFor(filter),
    limit: 500,
    match: (e) => matchesEventFilter(e, filter),
  });
  const photos = events?.flatMap((event) =>
    readImages(getPath(event.data, field)).map((item, i) => ({
      ...item,
      key: `${event.eventId}-${i}`,
      action: event.type === "image" && <ImageTagEditor key={event.eventId} event={event} />,
    })),
  );
  return (
    <>
      {field === "images" && filter.types?.includes("image") && !activeDataFilters(filter) && (
        <Box>
          <ImageEventUpload initialTags={filter.tags} />
          {filter.search && (
            <Text size="xs" c="dimmed">
              {t("widgets.gallery.onlyNamesContaining", { search: filter.search })}
            </Text>
          )}
        </Box>
      )}
      {failed && <StaleNotice />}
      {!photos ? (
        <Loader />
      ) : photos.length ? (
        <ImageStrip layout={layout} items={photos} />
      ) : (
        <Text size="sm">{t("widgets.gallery.noMatchingImages")}</Text>
      )}
    </>
  );
}
export default function Gallery(props: WidgetViewProps<GalleryConfig>) {
  const { config } = props;
  const filter = galleryFilter(config);
  return (
    <Stack h="100%" p="xs" gap="xs" style={{ overflow: "auto" }}>
      {config.source === "curated" ? (
        <Curated {...props} />
      ) : filter && config.field.trim() ? (
        <EventPhotos filter={filter} field={config.field.trim()} layout={config.layout} />
      ) : (
        <Placeholder
          title={t("widgets.gallery.chooseAnEventTypeAnd")}
          detail={t("widgets.gallery.selectWhichPhotosThisGallery")}
          action={{ label: t("common.configure"), onClick: props.onConfigure }}
        />
      )}
    </Stack>
  );
}
