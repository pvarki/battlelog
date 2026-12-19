import { z } from "zod";
import type { MapSource } from "./basemaps.ts";
import { blockedAsHttp, tileUrls, toMapSource } from "./custom-sources.ts";
import { TM35FIN } from "./tm35fin.ts";

const level = z.number().int().min(0).max(24);
export const demSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().min(1),
    url: z.string().refine((value) => {
      try {
        return tileUrls(value).tiles.every((tile) => {
          const url = new URL(tile);
          return (
            !url.username &&
            !url.password &&
            !url.hash &&
            ["{x}", "{y}", "{z}"].every((k) => tile.includes(k))
          );
        });
      } catch {
        return false;
      }
    }, "Use an HTTP(S) XYZ tile URL without embedded credentials"),
    encoding: z.enum(["mapbox", "terrarium", "unknown"]),
    projection: z.enum(["mercator", TM35FIN]),
    minzoom: level,
    maxzoom: level,
    tileSize: z.union([z.literal(256), z.literal(512)]),
    scheme: z.enum(["xyz", "tms"]),
  })
  .refine((s) => s.minzoom <= s.maxzoom, "Invalid terrain zoom range");
export type Dem = z.infer<typeof demSchema>;

export const readDem = (data: unknown, id: string): Dem => {
  const raw = z
    .object({
      title: z.string(),
      url: z.string(),
      encoding: z.string().optional(),
      projection: z.union([z.string(), z.number()]).optional(),
      srid: z.union([z.string(), z.number()]).optional(),
      minZoom: level.optional(),
      maxZoom: level.optional(),
      minzoom: level.optional(),
      maxzoom: level.optional(),
      tileSize: z.number().optional(),
      scheme: z.string().optional(),
    })
    .parse(data);
  const projection = String(raw.projection ?? raw.srid ?? 3857).replace(/^EPSG:/i, "");
  const encoding = raw.encoding?.toLowerCase();
  return demSchema.parse({
    id,
    label: raw.title,
    url: raw.url.trim(),
    encoding: encoding === "terrain-rgb" ? "mapbox" : (encoding ?? "unknown"),
    projection: projection === "3067" ? TM35FIN : projection === "3857" ? "mercator" : projection,
    minzoom: raw.minZoom ?? raw.minzoom ?? 0,
    maxzoom: raw.maxZoom ?? raw.maxzoom ?? 14,
    tileSize: raw.tileSize ?? 256,
    scheme: raw.scheme ?? tileUrls(raw.url).scheme,
  });
};

export const terrainSchema = z.object({
  source: z.string(),
  enabled: z.boolean(),
  exaggeration: z.number().min(1).max(4),
  shade: z.number().min(0).max(1),
  slope: z.boolean(),
  interval: z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(20), z.literal(50)]),
});
export type TerrainSettings = z.infer<typeof terrainSchema>;
export const flat: TerrainSettings = {
  source: "",
  enabled: false,
  exaggeration: 1,
  shade: 0.5,
  slope: false,
  interval: 0,
};
export const demMap = (dem: Dem): MapSource => {
  const source = toMapSource({ ...dem, tiles: tileUrls(dem.url).tiles });
  source.spec.tileSize = dem.tileSize;
  return { ...source, projection: dem.projection };
};
export const terrainProblem = (dem: Dem, projection: string, pageProtocol = location.protocol) => {
  if (blockedAsHttp([dem.url], pageProtocol)) return "This page requires HTTPS terrain tiles.";
  if (dem.encoding === "unknown")
    return "Select the tile encoding supplied by the terrain provider.";
  if (dem.projection !== projection)
    return (
      "Terrain needs a matching background map (" +
      (dem.projection === TM35FIN ? "TM35FIN" : "Web Mercator") +
      ")."
    );
};
