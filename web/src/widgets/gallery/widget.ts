import { IconPhoto } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor, WidgetDocumentDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { eventQueryShape } from "../../event-binding/query.ts";
import { type ImageItem, readImages } from "../../media/images.ts";

const configSchema = z
  .object({
    ...baseWidgetConfig,
    ...eventQueryShape,
    eventId: z.string().uuid().optional(),
    source: z.enum(["curated", "events"]).default("curated"),
    field: z.string().max(200).default("images"),
  })
  .strict();
export type GalleryConfig = z.infer<typeof configSchema>;
type GalleryDoc = { images: ImageItem[] };
export const galleryDocument: WidgetDocumentDescriptor<GalleryConfig, GalleryDoc> = {
  eventType: "gallery",
  empty: { images: [] },
  parse: (data) => ({ images: readImages((data as Partial<GalleryDoc> | null)?.images) }),
  headerFor: (config) => config.title?.trim() || "Image gallery",
};
const descriptor: WidgetDescriptor<GalleryConfig, GalleryDoc> = {
  type: "gallery",
  name: "Image gallery",
  description: "Photos and captions from uploads or events",
  Icon: IconPhoto,
  configSchema,
  defaultConfig: configSchema.parse({}),
  defaultSize: { w: 14, h: 8 },
  minSize: { w: 4, h: 3 },
  document: galleryDocument,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};
export default descriptor;
