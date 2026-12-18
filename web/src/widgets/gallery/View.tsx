import { Box, Loader, Text } from "@mantine/core";
import { ImageEventUpload } from "../../components/ImageEventUpload.tsx";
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
import { queryFilter } from "../../event-binding/query.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { ImageLibrary } from "../../media/ImageLibrary.tsx";
import { readImages } from "../../media/images.ts";
import { ImageEditor, ImageStrip } from "../../media/Images.tsx";
import { type GalleryConfig, galleryDocument } from "./widget.ts";

function Curated(props: WidgetViewProps<GalleryConfig>) {
  const { value, status, update } = useWidgetDocument({ ...props, document: galleryDocument });
  return (
    <>
      {props.editMode ? (
        <>
          <ImageEditor
            items={value.images}
            onChange={(images) => update({ images })}
            disabled={status === "loading" || status === "unavailable"}
          />
          <ImageLibrary
            disabled={status === "loading" || status === "unavailable"}
            onPick={(item) => update({ images: [...value.images, item] })}
          />
        </>
      ) : value.images.length ? (
        <ImageStrip items={value.images} />
      ) : (
        <Text size="sm">Add images in dashboard edit mode.</Text>
      )}
      <Text role="status" size="xs">
        {DOC_STATUS_LABEL[status]}
      </Text>
    </>
  );
}
function EventPhotos({ filter, field }: { filter: EventFilter; field: string }) {
  const { events, failed } = useLiveEvents({
    query: queryFor(filter),
    limit: 500,
    match: (e) => matchesEventFilter(e, filter),
  });
  const photos = events?.flatMap((e) => readImages(getPath(e.data, field)));
  return (
    <>
      {field === "images" && filter.types?.includes("image") && !activeDataFilters(filter) && (
        <Box mb="xs">
          <ImageEventUpload initialTags={filter.tags} />
        </Box>
      )}
      {failed && <StaleNotice />}
      {!photos ? (
        <Loader />
      ) : photos.length ? (
        <ImageStrip items={photos} />
      ) : (
        <Text size="sm">No matching images</Text>
      )}
    </>
  );
}
export default function Gallery(props: WidgetViewProps<GalleryConfig>) {
  const { config } = props;
  const filter = queryFilter(config);
  return (
    <Box h="100%" p="xs" style={{ overflow: "auto" }}>
      {config.source === "curated" ? (
        <Curated {...props} />
      ) : filter && config.field.trim() ? (
        <EventPhotos filter={filter} field={config.field.trim()} />
      ) : (
        <Placeholder
          title="Choose an event type and image field"
          detail="Select which photos this gallery shows."
          action={{ label: "Configure", onClick: props.onConfigure }}
        />
      )}
    </Box>
  );
}
