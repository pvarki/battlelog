import type { RasterSourceSpecification } from "maplibre-gl";
import { type CustomSource, isCustomSource, toMapSource } from "./custom-sources.ts";
import { useOfflineMaps } from "./offline-maps.ts";
import { useTakMapSources } from "./tak-sources.ts";
import { JHS180_ZOOM_OFFSET, type MapProjection, mmlTm35finTemplate, TM35FIN } from "./tm35fin.ts";

/**
 * Background maps. Each is a raster tile source, so offline use later means
 * adding a source that reads cached or downloaded tiles; the map code stays.
 *
 * MML maps come from MML's open WMTS when a (free) API key is configured.
 * Without one they fall back to Kapsi's WMS of the same maps, which still
 * works but runs on a backend Kapsi has started retiring. Both are drawn in
 * TM35FIN, the projection MML makes them in: warped into Web Mercator, their
 * labels turn and overview maps blur.
 */

const MML_KEY: string | undefined = import.meta.env.VITE_MML_API_KEY;
const MML_ATTRIBUTION = "© Maanmittauslaitos (CC BY 4.0)";

const KAPSI_TILE_SIZE = 512;

// Twice the tile's size in pixels, for sharp text on high-density screens.
const kapsiWms = (layer: string, format: "png" | "jpg") =>
  `https://tiles.kartat.kapsi.fi/${layer}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${layer}&STYLES=&SRS=${TM35FIN}&BBOX={bbox}&WIDTH=${KAPSI_TILE_SIZE * 2}&HEIGHT=${KAPSI_TILE_SIZE * 2}&FORMAT=image/${format === "jpg" ? "jpeg" : "png"}`;

/** A raster map: a background, or an overlay drawn over one. */
export type MapSource = {
  id: string;
  label: string;
  spec: RasterSourceSpecification;
  /** custom and offline: added in this browser, so the viewer may remove them; tak: given by TAK Server. */
  origin: "builtin" | "custom" | "offline" | "tak";
  /** The projection its tiles are cut in; absent: Web Mercator. The background map sets the map's. */
  projection?: MapProjection;
};

export const projectionOf = (source: MapSource | undefined): MapProjection =>
  source?.projection ?? "mercator";

// JHS 180 has 16 levels; MML's ETRS-TM35FIN matrix set serves them all.
const MML_LEVELS = 16;

const mml = (
  label: string,
  wmtsLayer: string,
  format: "png" | "jpg",
  kapsiLayer: string,
): Omit<MapSource, "id"> => ({
  label,
  origin: "builtin",
  projection: TM35FIN,
  spec: MML_KEY
    ? {
        type: "raster",
        tiles: [mmlTm35finTemplate(wmtsLayer, format, MML_KEY)],
        tileSize: 256,
        minzoom: JHS180_ZOOM_OFFSET,
        maxzoom: JHS180_ZOOM_OFFSET + MML_LEVELS - 1,
        attribution: MML_ATTRIBUTION,
      }
    : {
        type: "raster",
        tiles: [kapsiWms(kapsiLayer, format)],
        tileSize: KAPSI_TILE_SIZE,
        maxzoom: 19,
        attribution: MML_ATTRIBUTION,
      },
});

const BASEMAPS = {
  topographic: mml("MML topographic", "maastokartta", "png", "peruskartta"),
  background: mml("MML background", "taustakartta", "png", "taustakartta"),
  // ponytail: ortokuva's WMTS format (jpg) is unverified without a key; check on first keyed run.
  orthophoto: mml("MML orthophoto", "ortokuva", "jpg", "ortokuva"),
  osm: {
    label: "OpenStreetMap",
    origin: "builtin",
    spec: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
      maxzoom: 19,
    },
  },
} satisfies Record<string, Omit<MapSource, "id">>;

export const BUILTIN_SOURCES: MapSource[] = Object.entries(BASEMAPS).map(([id, source]) => ({
  id,
  ...source,
}));

export const DEFAULT_BASEMAP = "topographic";

/** Every map this viewer can choose: built in, added by URL, offline files, and from TAK. */
export const useMapSources = (
  custom: CustomSource[],
  clientUid: string | undefined,
): MapSource[] => [
  ...BUILTIN_SOURCES,
  ...custom.filter(isCustomSource).map((source) => toMapSource(source)),
  ...useOfflineMaps(),
  ...useTakMapSources(clientUid),
];
