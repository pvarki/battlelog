import { z } from "zod";
import type { MapSource } from "./basemaps.ts";
import { overlayFits } from "./rasters.ts";

/** A map drawn see-through over the background; the viewer's list is ordered top first. */
export type MapOverlay = { id: string; opacity: number; on: boolean };

const overlaySchema = z.object({ id: z.string(), opacity: z.number(), on: z.boolean() });

export const DEFAULT_OPACITY = 0.6;

/** Stored overlays may come from an imported settings file: one that's malformed is skipped. */
export const validOverlays = (list: readonly unknown[]): MapOverlay[] =>
  list.filter((o): o is MapOverlay => overlaySchema.safeParse(o).success);

/** The one overlay earlier versions kept, as the start of the list. */
export const legacyOverlays = (id: unknown, opacity: unknown): MapOverlay[] =>
  typeof id === "string"
    ? [{ id, opacity: typeof opacity === "number" ? opacity : DEFAULT_OPACITY, on: true }]
    : [];

/** A newly added overlay goes on top, as in ATAK's layer stack. */
export const addOverlay = (list: readonly MapOverlay[], id: string): MapOverlay[] =>
  list.some((o) => o.id === id)
    ? list.map((o) => (o.id === id ? { ...o, on: true } : o))
    : [{ id, opacity: DEFAULT_OPACITY, on: true }, ...list];

/** Moves an overlay up (-1, towards the top) or down (+1); at an end it stays. */
export const moveOverlay = (list: readonly MapOverlay[], id: string, by: -1 | 1): MapOverlay[] => {
  const from = list.findIndex((o) => o.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= list.length) return [...list];
  const moved = [...list];
  [moved[from], moved[to]] = [moved[to] as MapOverlay, moved[from] as MapOverlay];
  return moved;
};

/** What to draw over the background, bottom first: switched on, known, and cut in its projection. */
export const drawnOverlays = (
  list: readonly MapOverlay[],
  sources: readonly MapSource[],
  basemap: MapSource,
): { source: MapSource; opacity: number }[] =>
  list
    .flatMap((o) => {
      const source = sources.find((s) => s.id === o.id);
      return o.on && source && source.id !== basemap.id && overlayFits(basemap, source)
        ? [{ source, opacity: o.opacity }]
        : [];
    })
    .reverse();
