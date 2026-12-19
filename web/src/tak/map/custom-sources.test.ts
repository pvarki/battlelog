// @vitest-environment happy-dom
import { describe, expect, it, test } from "vitest";
import { isCustomSource, MapSourceError, parseAtakMapSource, tileUrls } from "./custom-sources.ts";

describe("tileUrls", () => {
  it("reads ATAK placeholders and expands server parts", () => {
    expect(tileUrls("https://{$serverpart}.tile.example/{$z}/{$x}/{$y}.png", ["a", "b"])).toEqual({
      tiles: ["https://a.tile.example/{z}/{x}/{y}.png", "https://b.tile.example/{z}/{x}/{y}.png"],
      scheme: "xyz",
    });
  });

  it("turns {-y} into a TMS source and {$q} into a quadkey", () => {
    expect(tileUrls("https://t.example/{z}/{x}/{-y}.jpg").scheme).toBe("tms");
    expect(tileUrls("https://t.example/q/{$q}.jpg").tiles).toEqual([
      "https://t.example/q/{quadkey}.jpg",
    ]);
  });

  it("rejects addresses without tile placeholders or a web scheme", () => {
    expect(() => tileUrls("https://t.example/map.png")).toThrow(MapSourceError);
    expect(() => tileUrls("file:///{z}/{x}/{y}.png")).toThrow(MapSourceError);
  });
});

describe("parseAtakMapSource", () => {
  it("reads a customMapSource", () => {
    const xml = `<?xml version="1.0"?>
      <customMapSource>
        <name>Google Hybrid</name><minZoom>2</minZoom><maxZoom>20</maxZoom>
        <tileType>png</tileType><tileUpdate>False</tileUpdate>
        <url>https://mt1.example/vt/lyrs=y&amp;x={$x}&amp;y={$y}&amp;z={$z}</url>
        <backgroundColor>#000000</backgroundColor>
      </customMapSource>`;
    expect(parseAtakMapSource(xml, "id")).toEqual({
      id: "id",
      label: "Google Hybrid",
      tiles: ["https://mt1.example/vt/lyrs=y&x={x}&y={y}&z={z}"],
      minzoom: 2,
      maxzoom: 20,
      scheme: "xyz",
    });
  });

  it("reads a Web Mercator WMS source and refuses other projections", () => {
    const wms = (crs: string) => `<customWmsMapSource>
        <name>Kiinteistöt</name><url>https://wms.example/ows</url>
        <layers>kiinteistot</layers><coordinateSystem>${crs}</coordinateSystem>
      </customWmsMapSource>`;
    const [tile] = parseAtakMapSource(wms("EPSG:3857"), "id").tiles;
    expect(tile).toMatch(
      /^https:\/\/wms\.example\/ows\?SERVICE=WMS&.*LAYERS=kiinteistot.*&BBOX=\{bbox-epsg-3857\}$/,
    );
    expect(() => parseAtakMapSource(wms("EPSG:3067"), "id")).toThrow(/Web Mercator/);
  });

  it("reads ATAK's lowercase coordinatesystem as the tile grid", () => {
    const tiles = (crs: string) => `<customMapSource>
        <name>Kartta</name><url>https://t.example/{$z}/{$x}/{$y}.png</url>
        <minZoom>0</minZoom><maxZoom>16</maxZoom><coordinatesystem>${crs}</coordinatesystem>
      </customMapSource>`;
    expect(() => parseAtakMapSource(tiles("EPSG:4326"), "id")).toThrow(/not EPSG:4326/);
    expect(parseAtakMapSource(tiles("EPSG:3857"), "id").tiles).toEqual([
      "https://t.example/{z}/{x}/{y}.png",
    ]);
  });

  it("refuses tile sources whose srid isn't Web Mercator", () => {
    const xyz = (srid: string) => `<customMapSource>
        <name>Ortho</name><url>https://t.example/{$z}/{$x}/{$y}.png</url>${srid}
      </customMapSource>`;
    for (const ok of ["", "<srid>3857</srid>", "<srid>900913</srid>", "<srid>EPSG:102100</srid>"])
      expect(parseAtakMapSource(xyz(ok), "id").tiles).toHaveLength(1);
    expect(() => parseAtakMapSource(xyz("<srid>4326</srid>"), "id")).toThrow(
      "Only Web Mercator tile sources work here, not EPSG:4326.",
    );
    expect(() => parseAtakMapSource(xyz("<srid>EPSG:3067</srid>"), "id")).toThrow(/EPSG:3067/);
  });

  it("names the WMS projection CRS on 1.3.0 and SRS before it", () => {
    const wms = (version: string) => `<customWmsMapSource>
        <url>https://wms.example/ows</url><layers>l</layers>${version}
      </customWmsMapSource>`;
    const query = (xml: string) =>
      new URL(parseAtakMapSource(xml, "id").tiles[0] ?? "").searchParams;
    const v13 = query(wms("<version>1.3.0</version>"));
    expect([v13.get("CRS"), v13.has("SRS")]).toEqual(["EPSG:3857", false]);
    const v11 = query(wms(""));
    expect([v11.get("VERSION"), v11.get("SRS"), v11.has("CRS")]).toEqual([
      "1.1.1",
      "EPSG:3857",
      false,
    ]);
  });

  it("rejects files that aren't map sources", () => {
    expect(() => parseAtakMapSource("<kml/>", "id")).toThrow(MapSourceError);
  });
});

test("a malformed stored source is skipped rather than breaking the map", () => {
  const good = {
    id: "a",
    label: "A",
    tiles: ["https://t/{z}/{x}/{y}.png"],
    minzoom: 0,
    maxzoom: 18,
    scheme: "xyz",
  };
  expect([null, {}, { ...good, tiles: [] }, good].filter(isCustomSource)).toEqual([good]);
});
