import { IconPhoto } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor, WidgetDocumentDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { eventQueryShape, queryFilter } from "../../event-binding/query.ts";
import { t } from "../../i18n/index.ts";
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
  name: t("widgets.gallery.imageGallery"),
  description: t("widgets.gallery.photosAndCaptionsFromUploads"),
  help: {
    summary: t("widgets.gallery.photosAndCaptionsFromA"),
    uses: [
      t("widgets.gallery.addImagesAndCaptionsIn"),
      t("widgets.gallery.chooseAnEventTypeAnd2"),
      t("widgets.gallery.filterByEventNameAnd"),
    ],
    technical: [
      t("widgets.gallery.curatedImagesBelongToA"),
      t("widgets.gallery.anEventBasedGalleryUpdates"),
    ],
  },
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
