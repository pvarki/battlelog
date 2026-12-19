import { z } from "zod";

export const imageItem = z.object({
  kind: z.literal("battlelog-image"),
  imageId: z.string().uuid(),
  caption: z.string().max(1000),
});
export type ImageItem = z.infer<typeof imageItem>;
/** Tags belong to the event when published, never to the stored attachment. */
export type ImageDraft = ImageItem & { tags?: string[] };
export const readImages = (value: unknown): ImageItem[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const parsed = imageItem.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
export const imageUrl = (id: string, variant: "thumbnail" | "original") =>
  `/api/v1/images/${encodeURIComponent(id)}/${variant}`;
