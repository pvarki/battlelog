import { MAX_PACKAGE_BYTES } from "./plans/plans.ts";
import { unzipCapped } from "./zip.ts";

/**
 * Where a dropped file goes, sorted like ATAK's Import Manager: by extension,
 * and for a zip by what it holds. A `.json` is a settings file or GeoJSON,
 * which only its content tells apart.
 */
export type ImportKind =
  { kind: "package" | "iconset" | "map" | "plan" | "json" } | { kind: "unsupported"; why: string };

/** One import: a file, or a shapefile's .shp with its parts. */
export type ImportJob = { name: string; files: File[]; target: ImportKind };

const extension = (name: string) => name.match(/\.([^./]*)$/)?.[1]?.toLowerCase() ?? "";

const SHAPEFILE_PARTS = new Set(["shp", "shx", "dbf", "prj", "cpg"]);
const PLAN_FILES = new Set(["kml", "kmz", "gpx", "geojson"]);

const NOT_SUPPORTED: Record<string, string> = {
  sid: "MrSID imagery isn't supported",
  tif: "GeoTIFF imagery isn't supported: add it from a map server",
  tiff: "GeoTIFF imagery isn't supported: add it from a map server",
  mbtiles: "MBTiles isn't supported: convert it to PMTiles",
  dt0: "Terrain isn't supported yet",
  dt1: "Terrain isn't supported yet",
  dt2: "Terrain isn't supported yet",
};

/** What a zip holds, from its entry names alone. */
export const zipKind = (paths: string[]): ImportKind => {
  const lower = paths.map((p) => p.toLowerCase());
  if (lower.includes("manifest/manifest.xml")) return { kind: "package" };
  if (lower.some((p) => p.endsWith(".shp"))) return { kind: "plan" };
  if (lower.some((p) => p === "iconset.xml" || p.endsWith("/iconset.xml")))
    return { kind: "iconset" };
  if (lower.some((p) => p.endsWith(".cot"))) return { kind: "plan" };
  return { kind: "unsupported", why: "The zip holds nothing BattleLog imports" };
};

const zipEntries = (zip: Uint8Array): string[] => {
  const names: string[] = [];
  unzipCapped(
    zip,
    (file) => {
      names.push(file.name);
      return false;
    },
    { maxEntryBytes: MAX_PACKAGE_BYTES, maxTotalBytes: MAX_PACKAGE_BYTES },
  );
  return names;
};

export const kindOfName = (name: string): ImportKind | "zip" => {
  const ext = extension(name);
  if (ext === "zip") return "zip";
  if (ext === "json") return { kind: "json" };
  if (PLAN_FILES.has(ext)) return { kind: "plan" };
  if (ext === "pmtiles" || ext === "xml") return { kind: "map" };
  return {
    kind: "unsupported",
    why: NOT_SUPPORTED[ext] ?? (ext ? `BattleLog can't read .${ext} files` : "No file type"),
  };
};

/**
 * The picked files as imports, in the order picked. A shapefile's parts join
 * the .shp of the same name; parts without one are named as such.
 */
export const importJobs = async (files: File[]): Promise<ImportJob[]> => {
  const stem = (name: string) => name.replace(/\.[^.]*$/, "").toLowerCase();
  const shps = new Set(files.filter((f) => extension(f.name) === "shp").map((f) => stem(f.name)));
  const jobs: ImportJob[] = [];
  for (const file of files) {
    const ext = extension(file.name);
    if (ext === "shp") {
      const parts = files.filter(
        (f) => SHAPEFILE_PARTS.has(extension(f.name)) && stem(f.name) === stem(file.name),
      );
      jobs.push({ name: file.name, files: parts, target: { kind: "plan" } });
      continue;
    }
    if (SHAPEFILE_PARTS.has(ext)) {
      if (!shps.has(stem(file.name)))
        jobs.push({
          name: file.name,
          files: [file],
          target: { kind: "unsupported", why: "Part of a shapefile: pick it with its .shp" },
        });
      continue;
    }
    const kind = kindOfName(file.name);
    if (kind !== "zip") {
      jobs.push({ name: file.name, files: [file], target: kind });
      continue;
    }
    let target: ImportKind;
    try {
      target = zipKind(zipEntries(new Uint8Array(await file.arrayBuffer())));
    } catch {
      target = { kind: "unsupported", why: "Not a readable zip" };
    }
    jobs.push({ name: file.name, files: [file], target });
  }
  return jobs;
};
