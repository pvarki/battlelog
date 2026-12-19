// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import {
  insertCheckpoint,
  moveCheckpoint,
  renameCheckpoint,
  reverseRoute,
  routeOf,
  routeToGpx,
  routeToKml,
  setRouteAttr,
} from "./route.ts";

const routeItem = (detail: string): TakItem => {
  const change = toChange({
    uid: "r",
    type: "b-m-r",
    how: "h-e",
    time: 1_000,
    start: 1_000,
    stale: 2_000,
    lat: 0,
    lon: 0,
    hae: 0,
    ce: 9999999,
    le: 9999999,
    detail,
  } satisfies CotEvent);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

const link = (uid: string, name: string, point: string) =>
  `<link uid="${uid}" callsign="${name}" type="${name ? "b-m-p-w" : "b-m-p-c"}" point="${point}" remarks="" relation="c"/>`;

const DETAIL =
  link("a", "SP", "60,22") +
  link("x", "", "60,22.01") +
  link("b", "CP1", "60.01,22.01") +
  link("c", "VDO", "60.02,22.01") +
  '<link_attr method="Walking" direction="Exfil" prefix="CP"/><contact callsign="Reitti"/>';

const edited = (change: (detail: Element) => void, detail = DETAIL) => {
  const doc = new DOMParser().parseFromString(`<detail>${detail}</detail>`, "application/xml");
  change(doc.documentElement);
  return routeItem(
    Array.from(doc.documentElement.childNodes)
      .map((n) => new XMLSerializer().serializeToString(n))
      .join(""),
  );
};

const names = (item: TakItem) => routeOf(item)?.checkpoints.map((c) => c.name);

test("a route lists its named checkpoints with legs along the line and a running total", () => {
  const route = routeOf(routeItem(DETAIL));
  expect(route).toMatchObject({
    method: "Walking",
    direction: "Exfil",
    length: expect.any(Number),
  });
  expect(route?.points).toHaveLength(4);
  const [sp, cp1, vdo] = route?.checkpoints ?? [];
  expect(sp).toMatchObject({ name: "SP", leg: 0, total: 0, bearing: undefined });
  // SP→CP1 runs through the control point: 0.01° of longitude, then 0.01° of latitude.
  expect(cp1?.leg).toBeCloseTo(557 + 1113, -1);
  expect(cp1?.bearing).toBeCloseTo(26.5, 0);
  expect(vdo?.total).toBeCloseTo((cp1?.total ?? 0) + 1113, -1);
  expect(route?.length).toBeCloseTo(vdo?.total ?? 0);
});

test("a route without link_attr reads as ATAK's defaults; other items aren't routes", () => {
  expect(routeOf(routeItem(link("a", "SP", "60,22") + link("b", "", "61,22")))).toMatchObject({
    method: "Driving",
    direction: "Infil",
  });
  expect(routeOf({ ...routeItem(DETAIL), type: "u-d-f" })).toBeUndefined();
});

test("method and direction are written to link_attr, created when missing", () => {
  expect(routeOf(edited((d) => setRouteAttr(d, "method", "Flying")))?.method).toBe("Flying");
  const bare = link("a", "SP", "60,22") + link("b", "VDO", "61,22");
  expect(routeOf(edited((d) => setRouteAttr(d, "direction", "Exfil"), bare))?.direction).toBe(
    "Exfil",
  );
});

test("rename, move and reverse keep control points where the line needs them", () => {
  expect(names(edited((d) => renameCheckpoint(d, "b", "Oja")))).toEqual(["SP", "Oja", "VDO"]);
  const moved = edited((d) => moveCheckpoint(d, "b", 1));
  expect(names(moved)).toEqual(["SP", "VDO", "CP1"]);
  expect(routeOf(moved)?.points[1]).toEqual([22.01, 60]);
  expect(names(edited((d) => moveCheckpoint(d, "a", -1)))).toEqual(["SP", "CP1", "VDO"]);
  const reversed = routeOf(edited(reverseRoute));
  expect(reversed?.checkpoints.map((c) => c.name)).toEqual(["VDO", "CP1", "SP"]);
  expect(reversed?.points[2]).toEqual([22.01, 60]);
});

test("an inserted checkpoint sits halfway along the next segment with the next free number", () => {
  const route = routeOf(edited((d) => insertCheckpoint(d, "b")));
  expect(route?.checkpoints.map((c) => c.name)).toEqual(["SP", "CP1", "CP2", "VDO"]);
  const [lon, lat] = route?.checkpoints[2]?.position ?? [];
  expect(lon).toBeCloseTo(22.01);
  expect(lat).toBeCloseTo(60.015);
  expect(names(edited((d) => insertCheckpoint(d, "c")))).toEqual(["SP", "CP1", "VDO"]);
});

test("GPX carries every point as rtept and checkpoints as wpt; KML a line and a placemark each", () => {
  const item = routeItem(DETAIL);
  const route = routeOf(item);
  if (!route) throw new Error("expected route");
  const gpx = routeToGpx("Reitti <1>", route);
  expect(gpx.match(/<rtept /g)).toHaveLength(4);
  expect(gpx.match(/<wpt /g)).toHaveLength(3);
  expect(gpx).toContain("<name>Reitti &lt;1&gt;</name>");
  expect(gpx).toContain('<wpt lat="60.01" lon="22.01"><name>CP1</name>');
  const kml = routeToKml(item, "Reitti", route);
  expect(kml.match(/<Placemark>/g)).toHaveLength(4);
  expect(kml).toContain("<LineString>");
  expect(kml).toContain("<name>VDO</name>");
});
