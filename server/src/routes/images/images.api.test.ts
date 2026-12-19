import "varlock/auto-load";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { v7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { events, images } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventResponseSchema } from "../events/events.apiSchema.ts";
import { imageResponse } from "./images.apiSchema.ts";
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
  test("staging files is silent and each published image event holds exactly one picture", async () => {
    const bytes = await sharp({
      create: { width: 20, height: 20, channels: 3, background: "blue" },
    })
      .webp()
      .toBuffer();
    const upload = async (caption: string) => {
      const res = await app.request("/api/v1/images", {
        method: "POST",
        headers: identity,
        body: new Uint8Array(bytes),
      });
      expect(res.status).toBe(201);
      return { kind: "battlelog-image", ...imageResponse.parse(await res.json()), caption };
    };
    const first = await upload("North");
    const second = await upload("South");
    const list = async () => {
      const res = await app.request("/api/v1/events?types=image&createdBy=" + actor);
      return eventResponseSchema.array().parse(await res.json());
    };
    expect(await list()).toHaveLength(0);
    const publish = (data: unknown) =>
      app.request("/api/v1/events", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ type: "image", header: "Field report", data }),
      });
    for (const data of [
      null,
      { images: [] },
      { images: [first, second] },
      { images: [first], extra: second },
      { ...second, images: [first] },
      { images: [{ ...first, imageId: v7() }] },
    ]) {
      expect((await publish(data)).status).toBe(400);
    }
    for (const item of [first, second])
      expect((await publish({ images: [item] })).status).toBe(201);
    const rows = await list();
    expect(rows.map((row) => row.data.images)).toEqual([[second], [first]]);
    expect(rows[0]!.eventId).not.toBe(rows[1]!.eventId);
    const latest = rows[0]!;
    const patch = (change: object, baseId = latest.id) =>
      app.request("/api/events/" + latest.eventId, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ baseId, ...change }),
      });
    expect((await patch({ data: { images: [] } })).status).toBe(400);
    expect((await patch({ header: "South gate" })).status).toBe(200);
    const edited = (await list())[0]!;
    expect(edited).toMatchObject({ header: "South gate", data: { images: [second] } });
    expect((await patch({ tags: ["river"] }, edited.id)).status).toBe(200);
    expect((await patch({ tags: ["stale"] }, edited.id)).status).toBe(409);
    const tagged = await list();
    expect(tagged).toHaveLength(2);
    expect(tagged[0]).toMatchObject({
      eventId: latest.eventId,
      header: "South gate",
      tags: ["river"],
      data: { images: [second] },
    });
    expect(tagged[1]).toEqual(rows[1]);
    const photos = async (q: string, tag: string) => {
      const res = await app.request("/api/v1/images/library?" + new URLSearchParams({ q, tag }), {
        headers: identity,
      });
      expect(res.status).toBe(200);
      return res.json();
    };
    expect(await photos("SOUTH", "IVE")).toMatchObject({
      items: [{ imageId: second.imageId, header: "South gate", tags: ["river"] }],
    });
    expect(await photos("Field report", "river")).toMatchObject({ items: [] });
    expect(await photos("South", "%")).toMatchObject({ items: [] });
    expect((await patch({ tags: null }, tagged[0]!.id)).status).toBe(200);
    expect((await list())[0]).toMatchObject({ tags: null, data: { images: [second] } });
    expect(await photos("South", "river")).toMatchObject({ items: [] });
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
    const { imageId } = imageResponse.parse(await upload.json());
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
