import { OpenAPIHono, z } from "@hono/zod-openapi";
import { and, desc, eq, sql } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import sharp from "sharp";
import { validate } from "uuid";
import { db } from "../../db/client.ts";
import { eventImages, events, images } from "../../db/schema.ts";
import { logger } from "../../lib/logger.ts";
import { userIdentity } from "../../middleware/user-identity.ts";
import { imageCaptions } from "../../services/events/event-images.ts";
import { isHead } from "../../services/events/event-rules.ts";
import { binary, imageResponse } from "./images.apiSchema.ts";

const limit = 12 * 1024 * 1024;
const formats = new Map([
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
]);

// Sweep abandoned uploads in batches. Historical event references protect their
// bytes. Skip images currently being attached, then recheck on a fresh snapshot.
let nextSweep = 0;
async function sweepUploads() {
  if (Date.now() < nextSweep) return;
  nextSweep = Date.now() + 3_600_000;
  try {
    const count = await db.transaction(async (tx) => {
      const stale = await tx.execute<{ id: string }>(sql`SELECT id FROM images i
        WHERE created_at < now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM event_images e WHERE e.image_id=i.id)
        ORDER BY created_at LIMIT 32 FOR UPDATE OF i SKIP LOCKED`);
      for (const row of stale.rows)
        await tx.execute(sql`DELETE FROM images i WHERE i.id=${row.id}
        AND NOT EXISTS (SELECT 1 FROM event_images e WHERE e.image_id=i.id)`);
      return stale.rows.length;
    });
    if (count === 32) nextSweep = 0;
  } catch (err) {
    logger.warn({ err }, "Could not remove abandoned image uploads");
  }
}

const libraryQuery = z.object({
  q: z.string().trim().max(200).default(""),
  tag: z.string().trim().max(200).default(""),
  cursor: z
    .string()
    .refine(
      (c) => c.length === 73 && c[36] === "/" && validate(c.slice(0, 36)) && validate(c.slice(37)),
    )
    .optional(),
});
export const imageRoutes = new OpenAPIHono();
imageRoutes
  .use("/images/*", userIdentity())
  .post(
    "/images",
    userIdentity(),
    bodyLimit({
      maxSize: limit,
      onError: (c) => c.json({ error: "Maximum image size is 12 MiB" }, 413),
    }),
    async (c) => {
      const original = Buffer.from(await c.req.arrayBuffer());
      let thumbnail: Buffer;
      let mimeType: string | undefined;
      let width: number;
      let height: number;
      try {
        const decoder = sharp(original, { limitInputPixels: 25_000_000, failOn: "warning" });
        const meta = await decoder.metadata();
        mimeType = formats.get(meta.format);
        if (!mimeType || !meta.width || !meta.height || (meta.pages ?? 1) !== 1)
          return c.json({ error: "Choose a still JPEG, PNG or WebP image" }, 415);
        width = meta.width;
        height = meta.height;
        thumbnail = await decoder
          .rotate()
          .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
          .webp()
          .toBuffer();
      } catch {
        return c.json({ error: "Invalid image or image exceeds 25 megapixels" }, 400);
      }
      await sweepUploads();
      const [image] = await db
        .insert(images)
        .values({
          original,
          thumbnail,
          mimeType,
          width,
          height,
          createdBy: c.get("userCn") ?? "anonymous",
        })
        .returning({ imageId: images.id });
      return c.json(image, 201);
    },
  )
  .get("/images/library", async (c) => {
    const params = libraryQuery.safeParse(c.req.query());
    if (!params.success) return c.json({ error: "Invalid image library query" }, 400);
    const { q, tag, cursor } = params.data;
    const rows = await db
      .select({
        version: events.id,
        header: events.header,
        tags: events.tags,
        data: events.data,
        imageId: eventImages.imageId,
      })
      .from(eventImages)
      .innerJoin(events, eq(events.id, eventImages.versionId))
      .where(
        and(
          isHead,
          q ? sql`strpos(lower(${events.header}),lower(${q}))>0` : undefined,
          tag
            ? sql`exists (select 1 from unnest(${events.tags}) as t(tag)
            where strpos(lower(t.tag), lower(${tag}))>0)`
            : undefined,
          cursor
            ? sql`(${events.id},${eventImages.imageId}) < (${cursor.slice(0, 36)}::uuid,${cursor.slice(37)}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(events.id), desc(eventImages.imageId))
      .limit(31);
    const page = rows.slice(0, 30),
      last = page.at(-1);
    return c.json({
      items: page.map((row) => ({
        versionId: row.version,
        imageId: row.imageId,
        caption: imageCaptions(row.data).get(row.imageId) ?? "",
        header: row.header,
        tags: row.tags ?? [],
      })),
      next: rows.length > 30 && last ? last.version + "/" + last.imageId : null,
    });
  })
  .get("/images/:id/:variant", async (c) => {
    const { id, variant } = c.req.param();
    if (!validate(id) || !["original", "thumbnail"].includes(variant)) return c.notFound();
    const small = variant === "thumbnail";
    const [image] = await db
      .select({ bytes: small ? images.thumbnail : images.original, mime: images.mimeType })
      .from(images)
      .where(eq(images.id, id));
    if (!image) return c.notFound();
    c.header("Content-Type", small ? "image/webp" : image.mime);
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
    return c.body(new Uint8Array(image.bytes));
  });

imageRoutes.openAPIRegistry.registerPath({
  method: "get",
  path: "/images/library",
  request: { query: libraryQuery },
  responses: {
    200: {
      description: "Image attachments from current events, paged newest first",
      content: {
        "application/json": {
          schema: z.object({
            items: z.array(
              z.object({
                versionId: z.string().uuid(),
                imageId: z.string().uuid(),
                caption: z.string(),
                header: z.string(),
                tags: z.array(z.string()),
              }),
            ),
            next: z.string().nullable(),
          }),
        },
      },
    },
  },
});
imageRoutes.openAPIRegistry.registerPath({
  method: "post",
  path: "/images",
  request: {
    body: {
      required: true,
      content: {
        "image/png": { schema: binary },
        "image/jpeg": { schema: binary },
        "image/webp": { schema: binary },
      },
    },
  },
  responses: {
    201: {
      description: "Stored original and thumbnail",
      content: { "application/json": { schema: imageResponse } },
    },
    400: { description: "Invalid image" },
    413: { description: "Image exceeds 12 MiB" },
    415: { description: "Unsupported image format" },
  },
});
imageRoutes.openAPIRegistry.registerPath({
  method: "get",
  path: "/images/{id}/{variant}",
  request: {
    params: z.object({ id: z.string().uuid(), variant: z.enum(["thumbnail", "original"]) }),
  },
  responses: {
    200: { description: "Original or WebP thumbnail", content: { "image/*": { schema: binary } } },
    404: { description: "Unknown image" },
  },
});
