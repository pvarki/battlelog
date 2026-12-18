import type { EventResponse } from "../api.ts";
import { eventImage } from "../events/image-events.ts";
import { imageUrl } from "../media/images.ts";
import { ImageStrip } from "../media/Images.tsx";

export function EventImage({
  event,
  preview,
}: {
  event: EventResponse;
  preview?: "inline" | "link";
}) {
  const picture = eventImage(event);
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
    <a
      href={imageUrl(picture.imageId, "original")}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open full-size image — ${event.header}`}
      onClick={(e) => e.stopPropagation()}
    >
      {thumbnail}
    </a>
  );
}
