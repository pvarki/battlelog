import { afterEach, expect, test, vi } from "vitest";
import type { ImageItem } from "../media/images.ts";
import { eventImage, publishImage } from "./image-events.ts";

const picture: ImageItem = {
  kind: "battlelog-image",
  imageId: "12345678-1234-4123-a123-123456789abc",
  caption: "North gate",
};

afterEach(() => vi.unstubAllGlobals());

test("publishes an image as a filterable event using the existing gallery field", async () => {
  const post = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", post);
  const point = { lat: 60.2, lng: 24.9 };
  await publishImage(picture, ["field"], point);
  const [url, init] = post.mock.calls[0]!;
  expect(url).toBe("/api/v1/events");
  expect(init.method).toBe("POST");
  const event = JSON.parse(String(init.body));
  expect(event).toEqual({
    type: "image",
    header: picture.caption,
    tags: ["field"],
    locationPoint: point,
    data: { images: [picture] },
  });
  expect(eventImage(event)).toEqual(picture);
  expect(eventImage({ ...event, type: "gallery" })).toBeUndefined();
  expect(eventImage({ ...event, data: { images: [null] } })).toBeUndefined();
});

test("reports a rejected event so the upload dialog can retain the picture", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "Missing picture" }, { status: 400 }));
  await expect(publishImage(picture, [])).rejects.toThrow("Missing picture");
});
