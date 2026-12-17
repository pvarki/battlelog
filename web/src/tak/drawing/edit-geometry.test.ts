// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import { distance } from "../geo.ts";
import { circleCentre, editGeometryEvent, editTarget } from "./edit-geometry.ts";

const base: Omit<CotEvent, "type" | "detail"> = {
  uid: "x",
  how: "h-e",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat: 60,
  lon: 22,
  hae: 12,
  ce: 9999999,
  le: 9999999,
};

const item = (type: string, detail: string, event: Partial<CotEvent> = {}): TakItem => {
  const change = toChange({ ...base, type, detail, ...event });
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

const routeDetail =
  '<link uid="a" callsign="SP" type="b-m-p-w" point="60,22,5" remarks="" relation="c"/>' +
  '<link uid="b" callsign="CP1" type="b-m-p-w" point="60.1,22.1" remarks="" relation="c"/>' +
  '<link uid="c" callsign="VDO" type="b-m-p-w" point="60.2,22.2" remarks="" relation="c"/>' +
  '<link_attr color="-1"/><contact callsign="Reitti"/><__routeinfo><__navcues/></__routeinfo>';

test("a moved marker keeps its detail and loses an altitude that was for the old spot", () => {
  const marker = item("a-h-G", '<contact callsign="V1"/><plugin x="1"/>');
  expect(editTarget(marker)?.tool).toBe("marker");
  const moved = editGeometryEvent(marker, { kind: "marker", position: [22.5, 60.5] }, 5_000);
  expect(moved).toMatchObject({ lat: 60.5, lon: 22.5, hae: 9999999, time: 5_000 });
  expect(moved.detail).toBe(marker.event.detail);
});

test("route checkpoints keep name and uid when moved; inserted points are control points", () => {
  const route = item("b-m-r", routeDetail, { lat: 0, lon: 0 });
  expect(editTarget(route)?.tool).toBe("route");
  const edited = editGeometryEvent(route, {
    kind: "route",
    points: [
      [22, 60],
      [22.05, 60.05],
      [22.15, 60.12],
      [22.2, 60.2],
    ],
  });
  expect(edited).toMatchObject({ lat: 0, lon: 0 });
  const links = edited.detail.match(/<link [^>]*>/g) ?? [];
  expect(links[0]).toBe(
    '<link uid="a" callsign="SP" type="b-m-p-w" point="60,22,5" remarks="" relation="c"/>',
  );
  expect(links[1]).toMatch(
    /callsign="" type="b-m-p-c" point="60.05,22.05" remarks="" relation="c"/,
  );
  expect(links[2]).toBe(
    '<link uid="b" callsign="CP1" type="b-m-p-w" point="60.12,22.15" remarks="" relation="c"/>',
  );
  expect(links[3]).toContain('uid="c"');
  expect(edited.detail).toContain('<link_attr color="-1"/><contact callsign="Reitti"/>');
});

test("removing a route point drops its link and nothing else", () => {
  const route = item("b-m-r", routeDetail);
  const edited = editGeometryEvent(route, {
    kind: "route",
    points: [
      [22, 60],
      [22.2, 60.2],
    ],
  });
  expect(edited.detail.match(/uid="(\w)"/g)).toEqual(['uid="a"', 'uid="c"']);
});

test("a reshaped polygon stays closed the ATAK way, centred on its corners", () => {
  const polygon = item(
    "u-d-f",
    '<link point="60,22"/><link point="60,23"/><link point="61,23"/><link point="60,22"/><strokeColor value="-1"/>',
  );
  expect(editTarget(polygon)?.tool).toBe("polygon");
  const edited = editGeometryEvent(polygon, {
    kind: "polygon",
    points: [
      [22, 60],
      [24, 60],
      [24, 62],
      [22, 62],
    ],
  });
  expect(edited.detail).toBe(
    '<link point="60,22"/><link point="60,24"/><link point="62,24"/><link point="62,22"/><link point="60,22"/><strokeColor value="-1"/>',
  );
  expect(edited).toMatchObject({ lat: 61, lon: 23 });
});

test("a circle's new size goes into its ellipse; an ellipse only moves", () => {
  const shape = (minor: number) =>
    item(
      "u-d-c-c",
      `<shape><ellipse major="100" minor="${minor}" angle="360"/></shape><contact callsign="C"/>`,
    );
  const drawn = { kind: "circle" as const, centre: [22.1, 60.1] as [number, number], radius: 250 };
  const circle = editGeometryEvent(shape(100), drawn);
  expect(circle.detail).toContain('<ellipse major="250" minor="250" angle="360"/>');
  expect(circle).toMatchObject({ lat: 60.1, lon: 22.1 });
  expect(editGeometryEvent(shape(50), drawn).detail).toContain('major="100" minor="50"');
  const target = editTarget(shape(100));
  expect(target?.tool).toBe("circle");
  expect(target?.geometry.type).toBe("Polygon");
});

test("TAK users' own positions and derived drawings can't be reshaped", () => {
  expect(
    editTarget(item("a-f-G-U-C", '<__group name="Cyan" role="Team Member"/>')),
  ).toBeUndefined();
  expect(editTarget(item("u-rb-a", '<range value="100"/><bearing value="90"/>'))).toBeUndefined();
});

test("saving a long line with one moved point stays fast and keeps every other link", () => {
  const links = Array.from(
    { length: 5_000 },
    (_, k) => `<link point="${60 + k / 10_000},${22 + k / 10_000}"/>`,
  ).join("");
  const line = item("u-d-f", `${links}<contact callsign="Pitkä"/>`);
  const points = (line.geometry.coordinates as [number, number][]).map((p, k): [number, number] =>
    k === 2_500 ? [p[0] + 0.01, p[1]] : p,
  );
  const started = performance.now();
  const saved = editGeometryEvent(line, { kind: "line", points }, 5_000);
  expect(performance.now() - started).toBeLessThan(1_000);
  expect(saved.detail.match(/<link /g)).toHaveLength(5_000);
});

test("a circle saved unchanged keeps its centre", () => {
  const circle = item(
    "u-d-c-c",
    '<shape><ellipse major="50000" minor="50000" angle="360"/></shape>',
    {
      lat: 65,
      lon: 25,
    },
  );
  const target = editTarget(circle);
  if (target?.geometry.type !== "Polygon") throw new Error("expected a ring");
  const [lon, lat] = circleCentre((target.geometry.coordinates[0] ?? []).slice(0, -1));
  expect(distance([lon, lat], [25, 65])).toBeLessThan(1);
});

const nowS = Math.floor(Date.now() / 1000);
const corridorDetail = `<link point="60,22"/><link point="60,23"/><link point="61,23"/><link point="60,22"/><__uavops v="2" k="cor" on="k-j1" t0="${nowS - 100}" t1="${nowS + 3600}" by="HQ-1" mod="${nowS - 50}" typ="road"/>`;
const corridorUid = "uavops.cor.0123456789abcdef0123456789abcdef";
const corridorAttr = (event: CotEvent, name: string) =>
  new DOMParser()
    .parseFromString(`<d>${event.detail}</d>`, "application/xml")
    .getElementsByTagName("__uavops")[0]
    ?.getAttribute(name);

test("moving or reshaping a corridor raises mod and keeps its validity", () => {
  const corridor = item("u-d-f", corridorDetail, { uid: corridorUid, time: Date.now() });
  const later = Date.now() + 5_000;
  const out = editGeometryEvent(
    corridor,
    {
      kind: "polygon",
      points: [
        [22, 60],
        [24, 60],
        [24, 62],
      ],
    },
    later,
  );
  expect(Number(corridorAttr(out, "mod"))).toBeGreaterThan(nowS - 50);
  for (const name of ["on", "t0", "t1", "typ"]) {
    expect(corridorAttr(out, name)).toBe(corridorAttr(corridor.event, name));
  }
});
