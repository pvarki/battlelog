import { strFromU8 } from "fflate";
import { unzipCapped, ZipLimitError } from "./zip.ts";

export type PackageContent = {
  /** Path in the package zip. */
  path: string;
  /** The manifest's `contentType`; ATAK hands such content only to the importer of that type. */
  contentType?: string;
  data: Uint8Array;
};

const MANIFEST_SUFFIX = "MANIFEST/manifest.xml";

type Limits = { maxEntryBytes: number; maxTotalBytes: number };

const unzip = (zip: Uint8Array, accept: (name: string) => boolean, limits: Limits) => {
  try {
    return unzipCapped(zip, ({ name }) => accept(name), limits);
  } catch (err) {
    if (err instanceof ZipLimitError) throw err;
    throw new Error("Not a zip file", { cause: err });
  }
};

/**
 * The contents a TAK data package's manifest lists, or undefined when the zip
 * has no manifest. Like ATAK, the manifest is found by suffix and content
 * paths are relative to the folder holding `MANIFEST/`; ignored and missing
 * entries are left out.
 */
export const dataPackageContents = (
  zip: Uint8Array,
  limits: Limits,
): PackageContent[] | undefined => {
  const manifests = unzip(zip, (name) => name.endsWith(MANIFEST_SUFFIX), limits);
  const manifestPath = Object.keys(manifests).sort((a, b) => a.length - b.length)[0];
  if (manifestPath === undefined) return undefined;
  const base = manifestPath.slice(0, -MANIFEST_SUFFIX.length);
  const xml = strFromU8(manifests[manifestPath] as Uint8Array);
  const root = new DOMParser().parseFromString(xml, "application/xml").documentElement;
  if (root?.nodeName !== "MissionPackageManifest") throw new Error("Invalid data package manifest");

  const listed = Array.from(root.getElementsByTagName("Content")).flatMap((content) => {
    const zipEntry = content.getAttribute("zipEntry");
    if (!zipEntry || content.getAttribute("ignore") === "true") return [];
    const contentType = Array.from(content.getElementsByTagName("Parameter")).find(
      (p) => p.getAttribute("name") === "contentType",
    );
    return [
      { path: base + zipEntry, contentType: contentType?.getAttribute("value") || undefined },
    ];
  });
  const paths = new Set(listed.map((c) => c.path));
  const files = unzip(zip, (name) => paths.has(name), limits);
  return listed.flatMap(({ path, contentType }) => {
    const data = files[path];
    return data ? [{ path, contentType, data }] : [];
  });
};
