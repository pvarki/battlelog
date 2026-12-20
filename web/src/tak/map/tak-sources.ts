import { strFromU8 } from "fflate";
import { useEffect, useSyncExternalStore } from "react";
import { MAX_PACKAGE_BYTES, unzipLimited } from "../plans/plans.ts";
import { readCapped, takBaseUrl, takGetText, TakRequestError } from "../rest.ts";
import { useTakStatus } from "../session.ts";
import type { MapSource } from "./basemaps.ts";
import {
  MapSourceError,
  parseAtakMapSource,
  sourceFromFields,
  toMapSource,
} from "./custom-sources.ts";

/**
 * Maps TAK Server hands its users: the server-wide map layers and the map
 * source files in the device profile TAK keeps for this client. Read-only,
 * fetched again on every connect, and kept for this tab only.
 */

/** One of TAK Server's `/Marti/api/maplayers` entries; only what we read. */
export type TakMapLayer = { uid: string; type?: string; enabled?: boolean } & Record<
  string,
  unknown
>;

const field = (layer: TakMapLayer) => (name: string) => {
  const value = layer[name];
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value).trim() || undefined
    : undefined;
};

/** A map TAK gave that can't be drawn here, and why. */
export type RefusedMap = { id: string; label: string; reason: string };

export type TakMaps = { sources: MapSource[]; refused: RefusedMap[] };

const refusal = (id: string, label: string, err: unknown): RefusedMap => ({
  id,
  label,
  reason: err instanceof MapSourceError ? err.message : "Its map source couldn't be read.",
});

const split = (results: (MapSource | RefusedMap)[]): TakMaps => ({
  sources: results.filter((r): r is MapSource => "spec" in r),
  refused: results.filter((r): r is RefusedMap => "reason" in r),
});

export const mapLayerSources = (layers: TakMapLayer[]): TakMaps =>
  split(
    layers.flatMap((layer): (MapSource | RefusedMap)[] => {
      if (layer.enabled === false) return [];
      const id = `tak:layer:${layer.uid}`;
      try {
        const wms = layer.type?.toUpperCase() === "WMS";
        return [toMapSource(sourceFromFields(field(layer), wms, id), "tak")];
      } catch (err) {
        const label = typeof layer.name === "string" && layer.name ? layer.name : layer.uid;
        return [refusal(id, label, err)];
      }
    }),
  );

const MAP_SOURCE_XML = /<custom(Wms)?MapSource\b/;

/** The map sources in a device profile, a data package of preference and other files. */
export const profileSources = (zip: Uint8Array): TakMaps => {
  const files = unzipLimited(zip, (path) => path.toLowerCase().endsWith(".xml"), MAX_PACKAGE_BYTES);
  return split(
    Object.entries(files).flatMap(([path, bytes]): (MapSource | RefusedMap)[] => {
      const xml = strFromU8(bytes);
      if (!MAP_SOURCE_XML.test(xml)) return [];
      const id = `tak:profile:${path}`;
      try {
        return [toMapSource(parseAtakMapSource(xml, id), "tak")];
      } catch (err) {
        const name = /<name>([^<]+)<\/name>/.exec(xml)?.[1]?.trim();
        return [refusal(id, name || (path.split("/").at(-1) ?? path), err)];
      }
    }),
  );
};

const NO_MAPS: TakMaps = { sources: [], refused: [] };

const fetchMapLayers = async (): Promise<TakMaps> => {
  const json = await takGetText("/Marti/api/maplayers/all");
  return json
    ? mapLayerSources((JSON.parse(json) as { data?: TakMapLayer[] }).data ?? [])
    : NO_MAPS;
};

const fetchProfileSources = async (clientUid: string): Promise<TakMaps> => {
  const query = new URLSearchParams({ syncSecago: "-1", clientUid });
  const path = "/Marti/api/device/profile/connection";
  const res = await fetch(`${takBaseUrl()}${path}?${query}`, { credentials: "include" });
  if (res.status === 204 || res.status === 404) return NO_MAPS;
  if (!res.ok) throw new TakRequestError(path, res.status);
  const tooLarge = () => new Error("Device profile is too large");
  return profileSources(await readCapped(res, MAX_PACKAGE_BYTES, tooLarge));
};

let maps: TakMaps = NO_MAPS;
const listeners = new Set<() => void>();

let refreshing = false;

/** A failed fetch keeps what it gave last time rather than dropping a map in use. */
const lastGood = (prefix: string) => (err: unknown) => {
  console.warn("TAK map sources failed to load", err);
  const fromHere = <T extends { id: string }>(list: T[]) =>
    list.filter((s) => s.id.startsWith(prefix));
  return { sources: fromHere(maps.sources), refused: fromHere(maps.refused) };
};

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);

const refresh = async (clientUid: string) => {
  const [layers, profile] = await Promise.all([
    fetchMapLayers().catch(lastGood("tak:layer:")),
    fetchProfileSources(clientUid).catch(lastGood("tak:profile:")),
  ]);
  maps = {
    sources: [...layers.sources, ...profile.sources].sort(byLabel),
    refused: [...layers.refused, ...profile.refused].sort(byLabel),
  };
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Every map on screen asks on connect; one fetch answers them all. */
const refreshOnce = (clientUid: string) => {
  if (refreshing) return;
  refreshing = true;
  void refresh(clientUid).finally(() => {
    refreshing = false;
  });
};

/** TAK's maps for this client, fetched whenever the connection comes up. */
export const useTakMapSources = (clientUid: string | undefined): MapSource[] => {
  const live = useTakStatus().connection === "live";
  useEffect(() => {
    if (live && clientUid) refreshOnce(clientUid);
  }, [live, clientUid]);
  return useSyncExternalStore(subscribe, () => maps.sources);
};

/** TAK's maps that can't be drawn here, with why; fetched with the ones that can. */
export const useRefusedTakMaps = (): RefusedMap[] =>
  useSyncExternalStore(subscribe, () => maps.refused);
