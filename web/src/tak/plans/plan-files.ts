import { strFromU8, strToU8, zipSync } from "fflate";
import { type CotEvent, toChange } from "../core/cot.ts";
import type { Sender } from "../core/identity.ts";
import { MAX_PACKAGE_BYTES, safeZipName, unzipLimited } from "../core/zip.ts";
import { escapeXml, parseCotXml, serializeCot } from "../protocol/cot-xml.ts";
import { geojsonToEvents, gpxToEvents, kmlToEvents } from "./overlay-files.ts";
import { createPlan, type Plan, savePlan } from "./plans.ts";

/** Plans as files: exported as ATAK data packages, imported from those and from KML, GPX, GeoJSON or shapefiles. */

/** The plan as an ATAK data package: one CoT file per item, importable in ATAK or another browser. */
export const exportPlan = (plan: Plan): Blob => {
  const files: Record<string, Uint8Array> = {};
  const contents = plan.entries
    .map(({ event }, i) => {
      const dir = `${i}-${safeZipName(event.uid)}`;
      const entry = `${dir}/${dir}.cot`;
      files[entry] = strToU8(serializeCot(event));
      return `<Content ignore="false" zipEntry="${escapeXml(entry)}"><Parameter name="uid" value="${escapeXml(event.uid)}"/></Content>`;
    })
    .join("");
  files["MANIFEST/manifest.xml"] = strToU8(
    `<MissionPackageManifest version="2"><Configuration><Parameter name="uid" value="${escapeXml(plan.id)}"/><Parameter name="name" value="${escapeXml(plan.name)}"/></Configuration><Contents>${contents}</Contents></MissionPackageManifest>`,
  );
  return new Blob([zipSync(files).slice()], { type: "application/zip" });
};

export const isCot = (path: string) => path.toLowerCase().endsWith(".cot");

/**
 * Only map items become drafts: a file from elsewhere must not be able to
 * make the user publish deletes or other control messages under their own name.
 */
export const planFromEvents = (name: string, events: CotEvent[]): Plan => {
  const entries = events
    .filter((event) => toChange(event)?.kind === "upsert")
    .map((event) => ({ event }));
  return savePlan({ ...createPlan(name), entries });
};

/** The CoT in a data package (ours or ATAK's). */
const packageEvents = (files: Record<string, Uint8Array>): CotEvent[] =>
  Object.entries(files)
    .filter(([path]) => isCot(path))
    .flatMap(([, bytes]) => parseCotXml(strFromU8(bytes)));

const kmzToKml = (zip: Uint8Array) => {
  const files = unzipLimited(zip, (path) => path.toLowerCase().endsWith(".kml"), MAX_PACKAGE_BYTES);
  // Google Earth reads doc.kml, or else the first KML in the archive.
  const kml = files["doc.kml"] ?? Object.values(files)[0];
  if (!kml) throw new Error("No KML in the KMZ");
  return strFromU8(kml);
};

const isShp = (path: string) => /\.shp$/i.test(path);

/** macOS zips carry AppleDouble copies (`__MACOSX/`, `._x.shp`) that aren't the real files. */
const isShapefilePart = (path: string) =>
  /\.(shp|dbf|prj|cpg)$/i.test(path) && !/(^|\/)(__MACOSX\/|\._)/.test(path);

/** Every layer among the files: each .shp with its same-named .dbf, .prj and .cpg. */
const shapefileEvents = async (
  files: Record<string, Uint8Array>,
  sender: Sender,
): Promise<CotEvent[]> => {
  // Its .prj reprojection needs proj4, which is too big to load with the map.
  const { readShapefile } = await import("./shapefile.ts");
  const byPath = new Map(Object.entries(files).map(([path, bytes]) => [path.toLowerCase(), bytes]));
  const features = Object.keys(files)
    .filter(isShp)
    .flatMap((shpPath) => {
      const sibling = (ext: string) => byPath.get(`${shpPath.slice(0, -3)}${ext}`.toLowerCase());
      const text = (ext: string) => {
        const bytes = sibling(ext);
        return bytes && strFromU8(bytes);
      };
      const shp = files[shpPath] as Uint8Array;
      return readShapefile({ shp, dbf: sibling("dbf"), prj: text("prj"), cpg: text("cpg") })
        .features;
    });
  return geojsonToEvents({ type: "FeatureCollection", features }, sender);
};

export const IMPORT_ACCEPT = ".zip,.kml,.kmz,.gpx,.geojson,.json,.shp,.shx,.dbf,.prj,.cpg";

const stem = (file: File) => file.name.replace(/\.[^.]*$/, "");

/**
 * A plan from a data package, KML/KMZ, GPX, GeoJSON or shapefile (zipped, or
 * its .shp picked together with the .dbf and .prj); drawings name `sender` as
 * their creator.
 */
export const importPlan = async (files: File[], sender: Sender): Promise<Plan> => {
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_PACKAGE_BYTES)
    throw new Error("File is too large to import");
  const shp = files.find((f) => isShp(f.name));
  if (shp) {
    const loose = Object.fromEntries(
      await Promise.all(files.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())])),
    );
    return planFromEvents(stem(shp), await shapefileEvents(loose, sender));
  }
  const [file] = files;
  if (!file || files.length > 1)
    throw new Error("Import one file at a time, or a shapefile's .shp with its .dbf and .prj");
  const extension = file.name.match(/\.([^.]*)$/)?.[1]?.toLowerCase();
  const name = stem(file);
  if (extension === "kml") return planFromEvents(name, kmlToEvents(await file.text(), sender));
  if (extension === "gpx") return planFromEvents(name, gpxToEvents(await file.text(), sender));
  if (extension === "geojson" || extension === "json")
    return planFromEvents(name, geojsonToEvents(await file.text(), sender));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (extension === "kmz") return planFromEvents(name, kmlToEvents(kmzToKml(bytes), sender));
  const shapefile = unzipLimited(bytes, isShapefilePart, MAX_PACKAGE_BYTES);
  if (Object.keys(shapefile).some(isShp))
    return planFromEvents(name, await shapefileEvents(shapefile, sender));
  return planFromEvents(name, packageEvents(unzipLimited(bytes, isCot)));
};
