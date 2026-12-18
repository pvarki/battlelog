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
        <Text size="sm">Add images in dashboard edit mode.</Text>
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
              Only event names containing “{filter.search}” appear here.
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
        <Text size="sm">No matching images</Text>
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
          title="Choose an event type and image field"
          detail="Select which photos this gallery shows."
          action={{ label: "Configure", onClick: props.onConfigure }}
        />
      )}
    </Stack>
  );
}
