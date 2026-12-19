import { strFromU8 } from "fflate";
import { type CotEvent, toChange } from "./cot.ts";
import { dataPackageContents, type PackageContent } from "./datapackage-contents.ts";
import { type CustomSource, parseAtakMapSource } from "./map/custom-sources.ts";
import { type Iconset, parseIconset } from "./map/iconsets.ts";
import { type Dem, readDem } from "./map/terrain.ts";
import { MAX_PACKAGE_BYTES } from "./plans/plans.ts";
import { parseCotXml } from "./protocol/cot-xml.ts";

/** What a data package holds that BattleLog takes, and the entries it leaves out with why. */
export type PackageImport = {
  sources: CustomSource[];
  dems: Dem[];
  iconsets: Iconset[];
  /** Map items, for a draft plan. */
  events: CotEvent[];
  /** The label of the map ATAK's preferences select. */
  basemap?: string;
  skipped: { path: string; why: string }[];
};

type Kind = "cot" | "iconset" | "source" | "pref" | "terrain";

// ATAK's import sorters by the content type a manifest may name; such an entry goes to that sorter only.
const BY_CONTENT_TYPE: Record<string, Kind> = {
  Terrain: "terrain",
  terrain: "terrain",
  "CoT Event": "cot",
  "User Icon Set": "iconset",
  "ATAK Preferences": "pref",
};

// Of ATAK's preferences only this is taken: the rest are device settings, and some hold credentials.
const BASEMAP_PREF = "MobileLayerSelectionAdapter.selected";

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

const xmlRoot = (text: string) =>
  new DOMParser().parseFromString(text.replace(/^\s*<\?xml[^?]*\?>/, ""), "application/xml")
    .documentElement;

/** What an untyped entry is, by its content as ATAK's sorters tell; the extension only for CoT. */
const sniff = (path: string, data: Uint8Array): Kind | undefined => {
  if (path.toLowerCase().endsWith(".cot")) return "cot";
  if (data[0] === 0x50 && data[1] === 0x4b) return "iconset";
  const text = strFromU8(data)
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (text.startsWith("{")) {
    const json: unknown = JSON.parse(text);
    return (json as { content?: unknown } | null)?.content === "terrain" ? "terrain" : undefined;
  }
  if (!text.startsWith("<")) return undefined;
  const root = xmlRoot(text)?.nodeName;
  if (root === "event") return "cot";
  if (root === "customMapSource" || root === "customWmsMapSource") return "source";
  if (root === "preferences") return "pref";
  return undefined;
};

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Sorts a TAK data package's contents like ATAK's importer: map sources, icon
 * sets, map items, and of its preferences only the selected map. Throws when
 * the zip isn't a data package.
 */
export const readDataPackage = (
  zip: Uint8Array,
  newId = () => `custom:${crypto.randomUUID()}`,
): PackageImport => {
  if (zip.length > MAX_PACKAGE_BYTES) throw new Error("Package is too large to import");
  const contents = dataPackageContents(zip, {
    maxEntryBytes: MAX_ENTRY_BYTES,
    maxTotalBytes: MAX_PACKAGE_BYTES,
  });
  if (!contents) throw new Error("No MANIFEST/manifest.xml: not a data package");
  const result: PackageImport = { dems: [], sources: [], iconsets: [], events: [], skipped: [] };
  const skip = (path: string, why: string) => result.skipped.push({ path, why });

  const take = ({ path, contentType, data }: PackageContent) => {
    const kind = contentType ? BY_CONTENT_TYPE[contentType] : sniff(path, data);
    if (!kind) {
      skip(
        path,
        contentType ? `${contentType} isn't imported here` : "Not a kind BattleLog imports",
      );
      return;
    }
    if (kind === "terrain") {
      try {
        result.dems.push(readDem(JSON.parse(strFromU8(data).replace(/^\uFEFF/, "")), newId()));
      } catch {
        skip(path, "Invalid or unsupported terrain definition");
      }
      return;
    }
    if (kind === "iconset") return void result.iconsets.push(parseIconset(data));
    const text = strFromU8(data);
    if (kind === "source") return void result.sources.push(parseAtakMapSource(text, newId()));
    if (kind === "cot") {
      const items = parseCotXml(text).filter((event) => toChange(event)?.kind === "upsert");
      if (items.length === 0) return skip(path, "No map items");
      return void result.events.push(...items);
    }
    const entries = Array.from(xmlRoot(text)?.getElementsByTagName("entry") ?? []);
    const basemap = entries
      .find((entry) => entry.getAttribute("key") === BASEMAP_PREF)
      ?.textContent?.trim();
    if (basemap) result.basemap = basemap;
    const unused = entries.length - (basemap ? 1 : 0);
    if (unused > 0)
      skip(path, `${unused} setting${unused === 1 ? "" : "s"} not used: only the map is taken`);
  };

  for (const content of contents) {
    try {
      take(content);
    } catch (err) {
      skip(content.path, err instanceof Error ? err.message : String(err));
    }
  }
  result.skipped = result.skipped.map((s) => ({ ...s, path: fileName(s.path) }));
  return result;
};

/** The list with the imported sources added, one with the same name replaced but keeping its id. */
export const mergeSources = (
  list: CustomSource[],
  imported: CustomSource[],
): { list: CustomSource[]; added: CustomSource[] } => {
  const byLabel = new Map(list.map((s) => [s.label, s]));
  const added = imported.map((s) => ({ ...s, id: byLabel.get(s.label)?.id ?? s.id }));
  const replaced = new Set(added.map((s) => s.id));
  return { list: [...list.filter((s) => !replaced.has(s.id)), ...added], added };
};
