import { notifications } from "@mantine/notifications";
import { useEffect, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import type { MapSource } from "../map/basemaps.ts";
import {
  type AreaRing,
  areaTiles,
  openAreaCache,
  saveTiles,
  templateOf,
  tilesIn,
  tileUrl,
} from "../map/offline-area.ts";

/**
 * Map areas downloaded in this browser, the downloads under way and whether
 * the viewer is choosing a new area. The tiles stay in this browser, so the
 * list does too: it's left out of the settings file.
 */

export const AREAS_KEY = "battlelog.tak.offlineAreas";

const templateSchema = z.object({
  tiles: z.array(z.string()).min(1).readonly(),
  scheme: z.enum(["xyz", "tms"]).optional(),
  tileSize: z.number().optional(),
  projection: z.literal("EPSG:3067").optional(),
});
const savedAreaSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceId: z.string(),
  sourceLabel: z.string(),
  template: templateSchema,
  elevation: z
    .object({ template: templateSchema, fromZoom: z.number().int(), toZoom: z.number().int() })
    .optional(),
  area: z.array(z.tuple([z.number(), z.number()])).min(3),
  fromZoom: z.number().int(),
  toZoom: z.number().int(),
  tiles: z.number(),
  bytes: z.number(),
  failed: z.number(),
  /** False while downloading, and for good if the page closed before it finished. */
  finished: z.boolean(),
});

export type SavedArea = z.infer<typeof savedAreaSchema>;
export type AreaProgress = { done: number; total: number; bytes: number };

type State = {
  areas: SavedArea[];
  downloads: ReadonlyMap<string, AreaProgress>;
  /** Choosing an area on the map, on this map if one was named. */
  selecting?: { sourceId?: string };
};

const read = (): SavedArea[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(AREAS_KEY) ?? "[]");
    return Array.isArray(list)
      ? list.filter((a): a is SavedArea => savedAreaSchema.safeParse(a).success)
      : [];
  } catch {
    return [];
  }
};

let state: State = { areas: read(), downloads: new Map() };
const listeners = new Set<() => void>();
const aborts = new Map<string, AbortController>();

const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  if ("areas" in change) {
    try {
      localStorage.setItem(AREAS_KEY, JSON.stringify(state.areas));
    } catch {
      // storage full: the list lasts until reload, the tiles stay cached
    }
  }
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useOfflineAreas = () => useSyncExternalStore(subscribe, () => state);

export const startAreaSelection = (sourceId?: string) => set({ selecting: { sourceId } });
export const stopAreaSelection = () => set({ selecting: undefined });

const tileUrls = (area: Pick<SavedArea, "area" | "fromZoom" | "toZoom" | "template">) =>
  areaTiles(area.area, area.fromZoom, area.toZoom, area.template).map((tile) =>
    tileUrl(area.template, tile, devicePixelRatio),
  );

const urlsOf = (area: SavedArea) => [
  ...tileUrls(area),
  ...(area.elevation ? tileUrls({ ...area.elevation, area: area.area }) : []),
];
const updateArea = (id: string, change: Partial<SavedArea>) =>
  set({ areas: state.areas.map((a) => (a.id === id ? { ...a, ...change } : a)) });

const withoutDownload = (id: string) => {
  const downloads = new Map(state.downloads);
  downloads.delete(id);
  return downloads;
};

/** Starts the download and returns at once: it carries on while the viewer works. */
export const downloadArea = async (request: {
  name: string;
  source: MapSource;
  elevation?: SavedArea["elevation"];
  area: AreaRing;
  fromZoom: number;
  toZoom: number;
}) => {
  const { source, ...rest } = request;
  const saved: SavedArea = {
    ...rest,
    id: crypto.randomUUID(),
    sourceId: source.id,
    sourceLabel: source.label,
    template: templateOf(source),
    tiles: 0,
    bytes: 0,
    failed: 0,
    finished: false,
  };
  const urls = urlsOf(saved);
  saved.tiles = urls.length;
  const abort = new AbortController();
  aborts.set(saved.id, abort);
  const progress = (done: number, bytes: number) =>
    set({ downloads: new Map(state.downloads).set(saved.id, { done, total: urls.length, bytes }) });
  set({ areas: [...state.areas, saved] });
  progress(0, 0);
  void navigator.storage?.persist?.();
  const { failed, bytes } = await saveTiles(urls, progress, abort.signal);
  aborts.delete(saved.id);
  if (abort.signal.aborted) return;
  updateArea(saved.id, { failed, bytes, finished: true });
  set({ downloads: withoutDownload(saved.id) });
  notifications.show({
    color: failed ? "warning" : "success",
    message: `${saved.name}: ${failed ? `${failed} of ${urls.length} tiles failed` : "saved for offline use"}.`,
  });
};

/** Removes the area and its tiles, keeping those another saved area also needs. */
export const deleteArea = async (id: string) => {
  aborts.get(id)?.abort();
  aborts.delete(id);
  const area = state.areas.find((a) => a.id === id);
  set({ areas: state.areas.filter((a) => a.id !== id), downloads: withoutDownload(id) });
  if (!area || !globalThis.caches) return;
  const kept = new Set(state.areas.flatMap(urlsOf));
  const cache = await openAreaCache();
  await Promise.all(
    urlsOf(area)
      .filter((url) => !kept.has(url))
      .map((url) => cache.delete(url)),
  );
};

/** A tile from the middle of the area at its widest level, as its picture in the list. */
export const thumbnailOf = (area: SavedArea) => {
  const tiles = tilesIn(area.area, area.fromZoom, area.template);
  const middle = tiles[Math.floor(tiles.length / 2)];
  return middle && tileUrl(area.template, middle, devicePixelRatio);
};

/** What this site may still keep, refreshed whenever the saved areas change. */
export const useStorageEstimate = () => {
  const { areas, downloads } = useOfflineAreas();
  const [estimate, setEstimate] = useState<{ usage: number; quota: number }>();
  useEffect(() => {
    let live = true;
    navigator.storage
      ?.estimate()
      .then(({ usage, quota }) => {
        if (live && quota) setEstimate({ usage: usage ?? 0, quota });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [areas, downloads.size]);
  return estimate;
};
