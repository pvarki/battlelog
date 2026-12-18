import "varlock/auto-load";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { v7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { events, images } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventResponseSchema } from "../events/events.apiSchema.ts";
const app = createApp(),
  actor = "image-" + v7(),
  identity = { "x-clientcert-dn": "CN=" + actor };
const json = { "Content-Type": "application/json", ...identity };
describe.runIf(await checkDbUp("image attachments"))("PostgreSQL images", () => {
  afterAll(async () => {
    await db.delete(events).where(eq(events.createdBy, actor));
    await db.delete(images).where(eq(images.createdBy, actor));
    await pool.end();
  });
  test("stores original and thumbnail once, preserves historical captions and rejects dangling references", async () => {
    const bytes = await sharp({
      create: { width: 720, height: 360, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer();
    const upload = await app.request("/api/images", {
      method: "POST",
      headers: identity,
      body: new Uint8Array(bytes),
    });
    expect(upload.status).toBe(201);
    const { imageId } = z.object({ imageId: z.string().uuid() }).parse(await upload.json());
    const [stored] = await db.select().from(images).where(eq(images.id, imageId));
    expect(stored?.original.equals(bytes)).toBe(true);
    expect((await sharp(stored!.thumbnail).metadata()).width).toBe(480);
    const image = await app.request("/api/v1/images/" + imageId + "/original", {
      headers: identity,
    });
    expect(image.headers.get("content-type")).toContain("image/png");
    expect(Buffer.from(await image.arrayBuffer()).equals(bytes)).toBe(true);
    const photo = (id: string, caption: string) => ({
      kind: "battlelog-image",
      imageId: id,
      caption,
    });
    const post = await app.request("/api/events", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        type: "photo",
        header: actor,
        data: { photos: [photo(imageId, "First")] },
      }),
    });
    expect(post.status).toBe(201);
    const original = eventResponseSchema.parse(await post.json());
    const patch = (id: string) =>
      app.request("/api/events/" + original.eventId, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ baseId: original.id, data: { photos: [photo(id, "Second")] } }),
      });
    expect((await patch(v7())).status).toBe(400);
    expect((await patch(imageId)).status).toBe(200);
    const library = await app.request("/api/v1/images/library?q=" + actor, { headers: identity });
    expect(await library.json()).toMatchObject({
      items: [{ imageId, caption: "Second", header: actor }],
      next: null,
    });
    const history = await app.request(
      "/api/v1/events?eventId=" + original.eventId + "&includeHistory=true",
    );
    expect(
      eventResponseSchema
        .array()
        .parse(await history.json())
        .map((row) => row.data.photos[0]?.caption),
    ).toEqual(["Second", "First"]);
    expect(
      (
        await app.request("/api/images", {
          method: "POST",
          headers: identity,
          body: "not a picture",
        })
      ).status,
    ).toBe(400);
  });
});
