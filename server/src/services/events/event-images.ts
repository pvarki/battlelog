import { inArray } from "drizzle-orm";
import type { Transaction } from "../../db/client.ts";
import { eventImages, type EventRow, images } from "../../db/schema.ts";
import { imageAttachment, imageEventData } from "../../routes/images/images.apiSchema.ts";

export class MissingImageError extends Error {}

export function imageCaptions(data: unknown) {
  const captions = new Map<string, string>();
  const pending: unknown[] = [data];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== "object") continue;
    if ("kind" in value && value.kind === "battlelog-image") {
      const item = imageAttachment.safeParse(value);
      if (!item.success) throw new MissingImageError("Invalid image reference or caption");
      captions.set(item.data.imageId.toLowerCase(), item.data.caption);
    } else for (const child of Object.values(value)) pending.push(child);
  }
  return captions;
}

export async function linkEventImages(tx: Transaction, row: EventRow) {
  const ids = [...imageCaptions(row.data).keys()];
  if (row.type === "image") {
    const data = imageEventData.safeParse(row.data);
    if (!data.success || ids.length !== 1 || ids[0] !== data.data.images[0].imageId.toLowerCase())
      throw new MissingImageError("An image event requires exactly one picture in data.images");
  }
  if (!ids.length) return;
  const found = await tx
    .select({ id: images.id })
    .from(images)
    .where(inArray(images.id, ids))
    .for("key share");
  if (found.length !== ids.length)
    throw new MissingImageError("An attached image is unavailable. Upload it again.");
  await tx.insert(eventImages).values(found.map(({ id }) => ({ imageId: id, versionId: row.id })));
}
