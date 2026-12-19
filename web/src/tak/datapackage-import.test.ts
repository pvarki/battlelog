// @vitest-environment happy-dom
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { mergeSources, readDataPackage } from "./datapackage-import.ts";
import { blockedAsHttp, type CustomSource } from "./map/custom-sources.ts";

const mapSource = (name: string, path: string) =>
  strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<customMapSource>
    <name>${name}</name>
    <tileType>jpg</tileType>
    <url>http://maps.example.test:9090/map/${path}/{$z}/{$x}/{$y}.jpg</url>
    <minZoom>2</minZoom>
    <maxZoom>19</maxZoom>
    <serverParts></serverParts>
</customMapSource>`);

const terrain = strToU8(
  JSON.stringify({
    schema: "2.1.0",
    title: "Terrain",
    content: "terrain",
    url: "http://maps.example.test:9090/map/terrain/{$z}/{$x}/{$y}.png",
  }),
);

// The same shape as PVARKI's map package: map sources, terrain and a .pref, none typed by the manifest.
const PREF = strToU8(`<?xml version='1.0' standalone='yes'?>
<preferences>
<preference version="1" name="com.atakmap.app.civ_preferences">
<entry key="MobileLayerSelectionAdapter.selected" class="class java.lang.String">Aerial</entry>
<entry key="eud_api_sync_mapsources" class="class java.lang.Boolean">false</entry>
<entry key="vns_routing_server_import_password" class="class java.lang.String">secret</entry>
</preference>
</preferences>`);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const ICONSET = zipSync({
  "iconset.xml": strToU8(`<iconset version="1" name="Delta" uid="delta-uid"/>`),
  "Yleiset/car_red.png": PNG,
});
const COT = strToU8(
  `<event version="2.0" uid="m1" type="a-f-G" how="h-g-i-g-o" time="2026-01-01T00:00:00Z" start="2026-01-01T00:00:00Z" stale="2027-01-01T00:00:00Z"><point lat="60" lon="25" hae="0" ce="9999999" le="9999999"/><detail><contact callsign="M1"/></detail></event>`,
);

const pkg = (entries: Record<string, Uint8Array>, typed: Record<string, string> = {}) =>
  zipSync({
    ...entries,
    "MANIFEST/manifest.xml": strToU8(
      `<MissionPackageManifest version="2"><Contents>${Object.keys(entries)
        .map(
          (path) =>
            `<Content zipEntry="${path}" ignore="false">${typed[path] ? `<Parameter name="contentType" value="${typed[path]}"/>` : ""}</Content>`,
        )
        .join("")}</Contents></MissionPackageManifest>`,
    ),
  });

let ids = 0;
const newId = () => `custom:${++ids}`;

test("a map package's sources, terrain and preferences go where ATAK puts them", () => {
  const result = readDataPackage(
    pkg({
      "maps/aerial.xml": mapSource("Aerial", "aerial"),
      "maps/osm.xml": mapSource("OSM", "osm"),
      "maps/terrain-high.json": terrain,
      "maps/Kartta.pref": PREF,
    }),
    newId,
  );
  expect(result.sources.map((s) => [s.label, s.tiles, s.minzoom])).toEqual([
    ["Aerial", ["http://maps.example.test:9090/map/aerial/{z}/{x}/{y}.jpg"], 2],
    ["OSM", ["http://maps.example.test:9090/map/osm/{z}/{x}/{y}.jpg"], 2],
  ]);
  expect(result.basemap).toBe("Aerial");
  expect(result.dems).toMatchObject([
    {
      label: "Terrain",
      encoding: "unknown",
      url: "http://maps.example.test:9090/map/terrain/{$z}/{$x}/{$y}.png",
    },
  ]);
  expect(result.skipped).toEqual([
    { path: "Kartta.pref", why: "2 settings not used: only the map is taken" },
  ]);
  expect(JSON.stringify(result)).not.toContain("secret");
});

test("icon sets and CoT are taken, and the manifest's content type decides over the content", () => {
  const result = readDataPackage(
    pkg(
      {
        "abc/Delta.zip": ICONSET,
        "items/m1.cot": COT,
        "x/untyped.xml": COT,
        "y/typed.xml": mapSource("Typed", "typed"),
        "z/readme.txt": strToU8("hello"),
        "z/broken.zip": zipSync({ "a.txt": strToU8("a") }),
      },
      { "y/typed.xml": "KML" },
    ),
    newId,
  );
  expect(result.iconsets.map((s) => [s.uid, s.icons.length])).toEqual([["delta-uid", 1]]);
  expect(result.events.map((e) => e.uid)).toEqual(["m1", "m1"]);
  expect(result.sources).toEqual([]);
  expect(result.skipped).toEqual([
    { path: "typed.xml", why: "KML isn't imported here" },
    { path: "readme.txt", why: "Not a kind BattleLog imports" },
    { path: "broken.zip", why: "No iconset.xml: not an ATAK icon set" },
  ]);
});

test("a tile source in another projection is listed as skipped, not drawn in the wrong place", () => {
  const geographic = strToU8(`<customMapSource><name>Geo</name>
    <url>http://maps.example.test/{$z}/{$x}/{$y}.png</url><srid>4326</srid></customMapSource>`);
  const result = readDataPackage(pkg({ "maps/geo.xml": geographic }), newId);
  expect(result.sources).toEqual([]);
  expect(result.skipped).toEqual([
    { path: "geo.xml", why: "Only Web Mercator tile sources work here, not EPSG:4326." },
  ]);
});

test("a zip without a manifest isn't a data package", () => {
  expect(() => readDataPackage(zipSync({ "a.xml": mapSource("A", "a") }))).toThrow(
    "not a data package",
  );
});

test("re-importing a source of the same name replaces it and keeps its id", () => {
  const old: CustomSource = {
    id: "custom:old",
    label: "OSM",
    tiles: ["https://old/{z}/{x}/{y}.png"],
    minzoom: 0,
    maxzoom: 19,
    scheme: "xyz",
  };
  const other = { ...old, id: "custom:other", label: "Other" };
  const fresh = { ...old, id: "custom:new", tiles: ["http://new/{z}/{x}/{y}.png"] };
  const { list, added } = mergeSources([old, other], [fresh]);
  expect(list).toEqual([other, { ...fresh, id: "custom:old" }]);
  expect(added.map((s) => s.id)).toEqual(["custom:old"]);
});

test("http tiles are blocked only on an https page", () => {
  expect(blockedAsHttp(["http://a/{z}/{x}/{y}.png"], "https:")).toBe(true);
  expect(blockedAsHttp(["http://a/{z}/{x}/{y}.png"], "http:")).toBe(false);
  expect(blockedAsHttp(["https://a/{z}/{x}/{y}.png"], "https:")).toBe(false);
});
