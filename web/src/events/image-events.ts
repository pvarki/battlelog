import { api, type EventResponse } from "../api.ts";
import { type ImageDraft, readImages } from "../media/images.ts";

export const eventImage = (event: Pick<EventResponse, "type" | "data">) =>
  event.type === "image" ? readImages(event.data?.images)[0] : undefined;

export async function publishImage(
  { tags: pictureTags = [], ...picture }: ImageDraft,
  sharedTags: string[],
  locationPoint?: { lat: number; lng: number },
) {
  const tags: string[] = [];
  for (const tag of [...sharedTags, ...pictureTags]) {
    if (!tags.some((other) => other.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  const response = await api.events.$post({
    json: {
      type: "image",
      header: picture.caption.trim() || "Image",
      tags: tags.length ? tags : undefined,
      locationPoint,
      data: { images: [picture] },
    },
  });
  if (!response.ok) throw new Error((await response.json()).error || "Could not publish image");
}

export async function updateImageTags(
  event: Pick<EventResponse, "eventId" | "id">,
  tags: string[],
) {
  const response = await api.events[":eventId"].$patch({
    param: { eventId: event.eventId },
    json: { baseId: event.id, tags: tags.length ? tags : null },
  });
  if (response.status === 409)
    throw new Error(
      "This image changed. Refresh the page to review the latest tags before editing.",
    );
  if (!response.ok) throw new Error((await response.json()).error || "Could not save tags");
  return response.json();
}
