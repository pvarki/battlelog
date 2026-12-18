import { api, type EventResponse } from "../api.ts";
import { type ImageItem, readImages } from "../media/images.ts";

export const eventImage = (event: Pick<EventResponse, "type" | "data">) =>
  event.type === "image" ? readImages(event.data?.images)[0] : undefined;

export async function publishImage(
  picture: ImageItem,
  tags: string[],
  locationPoint?: { lat: number; lng: number },
) {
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
