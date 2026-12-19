import type { EventResponse } from "../api.ts";
import { eventImage } from "../events/image-events.ts";
import { t } from "../i18n/index.ts";
import { imageUrl, readImages } from "../media/images.ts";
import { ImageStrip, useImageViewer } from "../media/ImageViewer.tsx";

export function EventImage({
  event,
  preview,
}: {
  event: EventResponse;
  preview?: "inline" | "link";
}) {
  const picture = eventImage(event);
  const { link, viewer } = useImageViewer(picture ? [picture] : []);
  if (!preview && event.type?.startsWith("form-")) {
    return <ImageStrip items={Object.values(event.data ?? {}).flatMap(readImages)} />;
  }
  if (!picture) return null;
  if (!preview) return <ImageStrip items={[picture]} maxHeight={480} />;
  const thumbnail = (
    <img
      src={imageUrl(picture.imageId, "thumbnail")}
      loading="lazy"
      width={40}
      height={32}
      style={{
        objectFit: "cover",
        borderRadius: "var(--mantine-radius-xs)",
        verticalAlign: "middle",
        marginRight: 6,
      }}
      alt=""
    />
  );
  // Explorer already wraps the thumbnail and header in a button.
  if (preview === "inline") return thumbnail;
  return (
    <>
      <a {...link(0)} aria-label={t("components.eventImage.openFull", { header: event.header })}>
        {thumbnail}
      </a>
      {viewer}
    </>
  );
}
