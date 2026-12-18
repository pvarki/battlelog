import { z } from "@hono/zod-openapi";
export const imageAttachment = z.object({
  kind: z.literal("battlelog-image"),
  imageId: z.string().uuid(),
  caption: z.string().max(1000),
});
export const imageEventData = z.object({ images: z.tuple([imageAttachment.strict()]) });
export const imageResponse = z.object({ imageId: z.string().uuid() });
export const binary = z.string().openapi({ type: "string", format: "binary" });
