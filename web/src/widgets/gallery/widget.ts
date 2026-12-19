import { IconPhoto } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor, WidgetDocumentDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { eventQueryShape, queryFilter } from "../../event-binding/query.ts";
import { type ImageItem, readImages } from "../../media/images.ts";

const configSchema = z
  .object({
    ...baseWidgetConfig,
    ...eventQueryShape,
    eventId: z.string().uuid().optional(),
    source: z.enum(["curated", "events"]).default("curated"),
    layout: z.enum(["grid", "carousel"]).default("grid"),
    search: z.string().max(200).default(""),
    field: z.string().max(200).default("images"),
  })
  .strict();
export type GalleryConfig = z.infer<typeof configSchema>;
export const galleryFilter = (config: GalleryConfig) => {
  const filter = queryFilter(config);
  return filter && { ...filter, search: config.search.trim() || undefined };
};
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
  description: "Photos with captions",
  group: "media",
  help: {
    summary: "Photos and captions from a collection or matching events.",
    uses: [
      "Add images and captions in edit mode",
      "Choose an event type and image field to build a live gallery",
      "Filter by event name and tags, then browse a grid or carousel",
    ],
    technical: [
      "Curated images belong to a versioned gallery event",
      "An event-based gallery updates as matching events arrive",
    ],
  },
  Icon: IconPhoto,
  configSchema,
  defaultConfig: configSchema.parse({}),
  defaultSize: { w: 14, h: 8 },
  minSize: { w: 4, h: 3 },
  needsSetup: false,
  document: galleryDocument,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};
export default descriptor;
