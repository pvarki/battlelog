// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import {
  geojsonToEvents,
  gpxToEvents,
  itemsToCsv,
  itemsToGpx,
  itemsToKml,
  kmlToEvents,
} from "./overlay-files.ts";

const sender = { uid: "BattleLog-Eversti", callsign: "Eversti" };

const itemOf = (event: CotEvent): TakItem => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected a map item");
  return change.item;
};

const KML = `<?xml version="1.0"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Style id="red"><LineStyle><color>ff0000ff</color><width>4</width></LineStyle><PolyStyle><color>800000ff</color></PolyStyle></Style>
  <StyleMap id="redMap"><Pair><key>normal</key><styleUrl>#red</styleUrl></Pair><Pair><key>highlight</key><styleUrl>#x</styleUrl></Pair></StyleMap>
  <Folder>
    <Placemark><name>OP Kallio</name><description>&lt;b&gt;Tähystys&lt;/b&gt; &amp;amp; valvonta</description>
      <Style><IconStyle><color>ff00ff00</color></IconStyle></Style>
      <Point><coordinates>22.25,60.45,12</coordinates></Point></Placemark>
    <Placemark><name>Etulinja</name><styleUrl>#redMap</styleUrl>
      <LineString><coordinates>22.1,60.4 22.2,60.5
        22.3,60.4</coordinates></LineString></Placemark>
    <Placemark><name>Alue</name><styleUrl>#red</styleUrl>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>22,60 22.1,60 22.1,60.1 22,60</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
    <Placemark><name>Broken</name><Point><coordinates>999,60</coordinates></Point></Placemark>
  </Folder>
</Document></kml>`;

test("KML placemarks become ATAK markers, lines and closed shapes with their names, remarks and colours", () => {
  const [marker, line, area, ...rest] = kmlToEvents(KML, sender).map(itemOf);
  expect(rest).toEqual([]);
  expect(marker).toMatchObject({
    type: "b-m-p-s-m",
    callsign: "OP Kallio",
    remarks: "Tähystys & valvonta",
    geometry: { type: "Point", coordinates: [22.25, 60.45] },
    stroke: { color: "#00ff00" },
  });
  expect(line).toMatchObject({
    type: "u-d-f",
    callsign: "Etulinja",
    geometry: {
      type: "LineString",
      coordinates: [
        [22.1, 60.4],
        [22.2, 60.5],
        [22.3, 60.4],
      ],
    },
    stroke: { color: "#ff0000", opacity: 1 },
    strokeWidth: 4,
  });
  expect(area).toMatchObject({
    type: "u-d-f",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [22, 60],
          [22.1, 60],
          [22.1, 60.1],
          [22, 60],
        ],
      ],
    },
    fill: { color: "#ff0000", opacity: 0.5 },
  });
});

test("GPX waypoints, tracks and routes become markers, lines and an ATAK route", () => {
  const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
    <wpt lat="60.1" lon="24.9"><name>Kokoontuminen</name><desc>Klo 06</desc></wpt>
    <trk><name>Partio</name><trkseg><trkpt lat="60.1" lon="24.9"/><trkpt lat="60.2" lon="25.0"/></trkseg></trk>
    <rte><name>Reitti</name><rtept lat="60.1" lon="24.9"><name>Lähtö</name></rtept><rtept lat="60.3" lon="25.1"/></rte>
  </gpx>`;
  const [wpt, trk, rte] = gpxToEvents(gpx, sender).map(itemOf);
  expect(wpt).toMatchObject({ type: "b-m-p-s-m", callsign: "Kokoontuminen", remarks: "Klo 06" });
  expect(trk).toMatchObject({
    type: "u-d-f",
    callsign: "Partio",
    geometry: { type: "LineString" },
  });
  expect(rte).toMatchObject({
    type: "b-m-r",
    callsign: "Reitti",
    geometry: {
      type: "LineString",
      coordinates: [
        [24.9, 60.1],
        [25.1, 60.3],
      ],
    },
    waypoints: [
      { name: "Lähtö", position: [24.9, 60.1] },
      { name: "VDO", position: [25.1, 60.3] },
    ],
  });
});

test("exported KML imports back as the same drawings", () => {
  const items = kmlToEvents(KML, sender).map(itemOf);
  const back = kmlToEvents(itemsToKml("Export", items), sender).map(itemOf);
  const essentials = ({ type, callsign, remarks, geometry, stroke, fill }: TakItem) => ({
    type,
    callsign,
    remarks,
    geometry,
    stroke,
    fill,
  });
  expect(back.map(essentials)).toEqual(items.map(essentials));
});

test("a circle exports as a closed ring around its centre", () => {
  const circle = itemOf({
    ...kmlToEvents(KML, sender)[0],
    type: "u-d-c-c",
    detail:
      '<contact callsign="Ympyrä"/><shape><ellipse major="1000" minor="1000" angle="360"/></shape>',
  } as CotEvent);
  const [area] = kmlToEvents(itemsToKml("c", [circle]), sender).map(itemOf);
  const ring = area?.geometry.coordinates[0] as [number, number][];
  expect(ring.length).toBeGreaterThan(32);
  expect(Math.max(...ring.map(([, lat]) => lat))).toBeCloseTo(60.45 + 1000 / 111_195, 4);
});

test("a file that isn't XML is refused", () => {
  expect(() => kmlToEvents("<kml", sender)).toThrow();
});

const GEOJSON = JSON.stringify({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { title: "OP", description: "Klo 06", "marker-color": "#f00" },
      geometry: {
        type: "MultiPoint",
        coordinates: [
          [22.25, 60.45],
          [999, 60],
        ],
      },
    },
    {
      type: "Feature",
      properties: { NAME: "Alue", stroke: "00ff00", "stroke-width": 5, "fill-opacity": 0.25 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [22, 60],
            [22.1, 60],
            [22.1, 60.1],
            [22, 60],
          ],
          [
            [22.02, 60.02],
            [22.05, 60.02],
            [22.05, 60.05],
            [22.02, 60.02],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: null,
      geometry: {
        type: "GeometryCollection",
        geometries: [
          {
            type: "MultiLineString",
            coordinates: [
              [
                [22.1, 60.4],
                [22.2, 60.5],
              ],
            ],
          },
        ],
      },
    },
  ],
});

test("GeoJSON features become markers, closed shapes and lines with their names and simplestyle", () => {
  const [marker, area, line, ...rest] = geojsonToEvents(GEOJSON, sender).map(itemOf);
  expect(rest).toEqual([]);
  expect(marker).toMatchObject({
    type: "b-m-p-s-m",
    callsign: "OP",
    remarks: "Klo 06",
    geometry: { type: "Point", coordinates: [22.25, 60.45] },
    stroke: { color: "#ff0000" },
  });
  expect(area).toMatchObject({
    type: "u-d-f",
    callsign: "Alue",
    stroke: { color: "#00ff00" },
    strokeWidth: 5,
    fill: { opacity: 0.25 },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [22, 60],
          [22.1, 60],
          [22.1, 60.1],
          [22, 60],
        ],
      ],
    },
  });
  expect(line).toMatchObject({ type: "u-d-f", geometry: { type: "LineString" } });
});

test("a bare GeoJSON geometry in ETRS-TM35FIN is reprojected, and another CRS is refused", () => {
  const crs = (name: string) => ({ type: "name", properties: { name } });
  const point = { type: "Point", coordinates: [385000, 6672000] };
  const [marker] = geojsonToEvents(
    { ...point, crs: crs("urn:ogc:def:crs:EPSG::3067") },
    sender,
  ).map(itemOf);
  const [lon, lat] = (marker as TakItem).geometry.coordinates as number[];
  expect(lon).toBeCloseTo(24.927458, 6);
  expect(lat).toBeCloseTo(60.168666, 6);
  expect(() => geojsonToEvents({ ...point, crs: crs("EPSG:2393") }, sender)).toThrow(
    /Unsupported coordinate system/,
  );
  expect(() => geojsonToEvents("{", sender)).toThrow(/Not a readable file/);
  expect(() => geojsonToEvents("[]", sender)).toThrow(/Not a GeoJSON file/);
});

test("GPX export writes markers as waypoints, routes as routes and shapes as tracks, as ATAK does", () => {
  const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
    <trk><name>Partio</name><trkseg><trkpt lat="60.1" lon="24.9"/><trkpt lat="60.2" lon="25.0"/></trkseg></trk>
    <rte><name>Reitti</name><rtept lat="60.1" lon="24.9"><name>Lähtö</name></rtept><rtept lat="60.3" lon="25.1"/></rte>
    <wpt lat="60.1" lon="24.9"><name>Kokoontuminen &amp; huolto</name><desc>Klo 06</desc></wpt>
  </gpx>`;
  const items = gpxToEvents(gpx, sender).map(itemOf);
  const out = itemsToGpx("Vienti", items);
  expect(out.indexOf("<wpt")).toBeLessThan(out.indexOf("<rte"));
  expect(out.indexOf("<rte")).toBeLessThan(out.indexOf("<trk"));
  expect(out).toContain("<name>Kokoontuminen &amp; huolto</name><desc>Klo 06</desc>");
  const back = gpxToEvents(out, sender).map(itemOf);
  expect(new Set(back.map(({ type, callsign }) => `${type} ${callsign}`))).toEqual(
    new Set(["b-m-p-s-m Kokoontuminen & huolto", "b-m-r Reitti", "u-d-f Partio"]),
  );
});

test("GPX export writes a closed shape's ring as a track", () => {
  const area = kmlToEvents(KML, sender).map(itemOf)[2] as TakItem;
  expect(itemsToGpx("a", [area])).toContain(
    '<trkseg><trkpt lat="60" lon="22"></trkpt><trkpt lat="60" lon="22.1"></trkpt>',
  );
});

test("CSV export has a row per placed item, quoted and safe to open in a spreadsheet", () => {
  const [marker, line] = kmlToEvents(KML, sender).map(itemOf) as [TakItem, TakItem];
  const rows = itemsToCsv([
    { ...marker, callsign: "=HYPERLINK(1)", remarks: 'Sanoi "ok", sitten\nlähti' },
    { ...line, geometry: { type: "LineString", coordinates: [[-0.5, -12.25]] }, hae: 12.4 },
  ]).split("\r\n");
  expect(rows[0]).toBe("Name,Type,Latitude,Longitude,Height (m HAE),Remarks,UID");
  expect(rows[1]).toMatch(
    /^'=HYPERLINK\(1\),.*,60\.450000,22\.250000,,"Sanoi ""ok"", sitten\nlähti",/,
  );
  expect(rows[2]).toMatch(/^Etulinja,.*,-12\.250000,-0\.500000,12,/);
});
