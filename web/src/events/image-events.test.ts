import { afterEach, expect, test, vi } from "vitest";
import type { ImageItem } from "../media/images.ts";
import { eventImage, publishImage, updateImageTags } from "./image-events.ts";

const picture: ImageItem = {
  kind: "battlelog-image",
  imageId: "12345678-1234-4123-a123-123456789abc",
  caption: "North gate",
};

const jsonBody = (init: RequestInit) => {
  if (typeof init.body !== "string") throw new Error("Expected JSON string request body");
  return JSON.parse(init.body);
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
  const event = jsonBody(init);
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

test("batch tags and picture tags are combined once on each event, outside the attachment", async () => {
  const post = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", post);
  const shared = ["Field"];
  const second = { ...picture, imageId: "12345678-1234-4123-a123-123456789abd" };
  await publishImage({ ...picture, tags: ["north", "field"] }, shared);
  await publishImage({ ...second, tags: ["south"] }, shared);
  const events = post.mock.calls.map(([, init]) => jsonBody(init));
  expect(events[0]).toMatchObject({ tags: ["Field", "north"] });
  expect(events[1]).toMatchObject({ tags: ["Field", "south"] });
  expect(events.map((e) => e.data.images)).toEqual([[picture], [second]]);
  expect(shared).toEqual(["Field"]);
});

test("editing tags patches only the selected version and can clear all tags", async () => {
  const base = { eventId: "photo", id: "version" };
  const patch = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ ...base, id: "new", tags: ["river"] }))
    .mockResolvedValueOnce(Response.json({ ...base, id: "next", tags: null }));
  vi.stubGlobal("fetch", patch);
  const saved = await updateImageTags(base, ["river"]);
  expect(saved.tags).toEqual(["river"]);
  await updateImageTags(saved, []);
  expect(patch.mock.calls[0]?.[0]).toBe("/api/v1/events/photo");
  expect(patch.mock.calls[0]?.[1].method).toBe("PATCH");
  expect(patch.mock.calls.map(([, init]) => jsonBody(init))).toEqual([
    { baseId: "version", tags: ["river"] },
    { baseId: "new", tags: null },
  ]);
});

test("a stale tag edit is reported without retrying over another user's change", async () => {
  const patch = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
  vi.stubGlobal("fetch", patch);
  await expect(updateImageTags({ eventId: "photo", id: "old" }, ["lake"])).rejects.toThrow(
    "changed",
  );
  expect(patch).toHaveBeenCalledTimes(1);
});
