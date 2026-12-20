// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import type { TakItem } from "./cot.ts";
import { type Corridor, encodeCorridor } from "./protocol/corridor-card.ts";
import { createTakStore } from "./store.ts";

const item = (uid: string, time: number, stale = time + 1000): TakItem => ({
  uid,
  type: "a-f-G",
  time,
  stale,
  geometry: { type: "Point", coordinates: [25, 60] },
  event: {} as TakItem["event"],
});

const snapshot = (store: ReturnType<typeof createTakStore>) => {
  store.flush();
  return store.getSnapshot();
};

test("the newest version wins, whatever the arrival order", () => {
  const store = createTakStore();
  store.apply({ kind: "upsert", item: item("a", 200) });
  store.apply({ kind: "upsert", item: item("a", 100) });
  expect(snapshot(store).map((i) => i.time)).toEqual([200]);
});

test("a delete stops an older replayed copy coming back", () => {
  const store = createTakStore();
  store.apply({ kind: "upsert", item: item("a", 100) });
  store.apply({ kind: "delete", uid: "a", time: 150 });
  store.apply({ kind: "upsert", item: item("a", 120) });
  expect(snapshot(store)).toEqual([]);
  store.apply({ kind: "upsert", item: item("a", 200) });
  expect(snapshot(store)).toHaveLength(1);
});

test("a disconnect marks the user offline until they report again", () => {
  const store = createTakStore();
  store.apply({ kind: "upsert", item: item("a", 100) });
  store.apply({ kind: "offline", uid: "a", time: 150 });
  expect(snapshot(store)[0]?.offline).toBe(true);
  store.apply({ kind: "upsert", item: item("a", 200) });
  expect(snapshot(store)[0]?.offline).toBeUndefined();
});

test("stale items go after the grace period", () => {
  const store = createTakStore({ staleGraceMs: 1000 });
  store.apply({ kind: "upsert", item: item("a", 100, 500) });
  store.sweep(1400);
  expect(snapshot(store)).toHaveLength(1);
  store.sweep(1600);
  expect(snapshot(store)).toEqual([]);
});

test("over the cap, the oldest item goes", () => {
  const store = createTakStore({ maxItems: 2 });
  for (const [uid, time] of [
    ["a", 100],
    ["b", 300],
    ["c", 200],
  ] as const) {
    store.apply({ kind: "upsert", item: item(uid, time) });
  }
  expect(
    snapshot(store)
      .map((i) => i.uid)
      .sort(),
  ).toEqual(["b", "c"]);
});

test("listeners hear one notification per batch, not per change", () => {
  const store = createTakStore();
  let calls = 0;
  store.subscribe(() => calls++);
  store.apply({ kind: "upsert", item: item("a", 100) });
  store.apply({ kind: "upsert", item: item("b", 100) });
  store.flush();
  expect(calls).toBe(1);
  expect(store.getSnapshot()).toBe(store.getSnapshot());
});

test("an item that moves leaves a track, which goes with the item", () => {
  const store = createTakStore();
  const moved = (time: number, lon: number): TakItem => ({
    ...item("a", time),
    geometry: { type: "Point", coordinates: [lon, 60] },
  });
  store.apply({ kind: "upsert", item: item("b", 100) });
  store.apply({ kind: "upsert", item: item("b", 200) });
  store.apply({ kind: "upsert", item: moved(100, 25) });
  store.apply({ kind: "upsert", item: moved(200, 25.01) });
  store.flush();
  expect(
    store
      .getTracks()
      .get("a")
      ?.map((p) => p.position[0]),
  ).toEqual([25, 25.01]);
  expect(store.getTracks().has("b")).toBe(false);
  store.apply({ kind: "delete", uid: "a", time: 300 });
  store.flush();
  expect(store.getTracks().has("a")).toBe(false);
});

test("the last track ageing out clears it from the snapshot", () => {
  const store = createTakStore();
  const at = (time: number, lon: number): TakItem => ({
    ...item("a", time, time + 365 * 86_400_000),
    geometry: { type: "Point", coordinates: [lon, 60] },
  });
  store.apply({ kind: "upsert", item: at(1_000, 25) });
  store.apply({ kind: "upsert", item: at(2_000, 25.01) });
  store.flush();
  expect(store.getTracks().has("a")).toBe(true);
  store.sweep(2_000 + 3 * 3_600_000);
  store.flush();
  expect(store.getTracks().has("a")).toBe(false);
});

test("a delete for an item never seen is still saved, so the archive can't bring it back", () => {
  const store = createTakStore();
  store.apply({ kind: "delete", uid: "gone", time: 150 });
  expect(store.takeDirty()).toEqual(["gone"]);
  expect(store.recordOf("gone")).toEqual({ uid: "gone", tombstone: 150 });
  expect(store.takeDirty()).toEqual([]);
});

test("a restored picture keeps its deletes and counts as already saved", () => {
  const saved = createTakStore();
  saved.apply({ kind: "upsert", item: item("a", 100) });
  saved.apply({ kind: "delete", uid: "b", time: 150 });
  const records = saved.takeDirty().flatMap((uid) => saved.recordOf(uid) ?? []);

  const store = createTakStore();
  store.restore(records, 200);
  expect(store.takeDirty()).toEqual([]);
  expect(snapshot(store).map((i) => i.uid)).toEqual(["a"]);
  store.apply({ kind: "upsert", item: item("b", 120) });
  expect(snapshot(store).map((i) => i.uid)).toEqual(["a"]);
});

test("restoring an older cached item does not resurrect a live delete or drop its track cleanup", () => {
  const store = createTakStore();
  const track = [{ position: [24.94, 60.17] as [number, number], time: 90 }];
  store.apply({ kind: "delete", uid: "a", time: 130 });
  store.restore([{ uid: "a", item: item("a", 100), track }], 140);
  expect(store.get("a")).toBeUndefined();
  store.flush();
  expect(store.getTracks().has("a")).toBe(false);
});

test("restoring a newer tombstone removes an older live item and its track", () => {
  const store = createTakStore();
  store.apply({
    kind: "upsert",
    item: { ...item("a", 100), geometry: { type: "Point", coordinates: [24.94, 60.17] } },
  });
  store.apply({
    kind: "upsert",
    item: { ...item("a", 110), geometry: { type: "Point", coordinates: [24.95, 60.17] } },
  });
  store.restore([{ uid: "a", tombstone: 130 }], 140);
  expect(store.get("a")).toBeUndefined();
  store.flush();
  expect(store.getTracks().has("a")).toBe(false);
});

test("restoring respects disconnect marks already in memory or in the saved picture", () => {
  const store = createTakStore();
  store.apply({ kind: "offline", uid: "a", time: 150 });
  store.restore([{ uid: "a", item: item("a", 100) }], 160);
  expect(store.get("a")?.offline).toBe(true);

  store.apply({ kind: "upsert", item: item("b", 100) });
  store.restore([{ uid: "b", disconnect: 150 }], 160);
  expect(store.get("b")?.offline).toBe(true);
});

test("removing an expired item marks it for deletion from the saved picture", () => {
  const store = createTakStore({ staleGraceMs: 0 });
  store.apply({ kind: "upsert", item: item("a", 100, 200) });
  store.takeDirty();
  store.sweep(300);
  expect(store.takeDirty()).toEqual(["a"]);
  expect(store.recordOf("a")).toBeUndefined();
});

test("over the mark cap, the oldest deletes and disconnects go, and that is saved", () => {
  const store = createTakStore({ maxMarks: 10 });
  for (let time = 1; time <= 11; time++) {
    store.apply({ kind: "delete", uid: `gone${time}`, time });
    store.apply({ kind: "offline", uid: `left${time}`, time });
  }
  const kept = (prefix: string) =>
    Array.from({ length: 11 }, (_, i) => `${prefix}${i + 1}`).filter((uid) => store.recordOf(uid));
  expect(kept("gone")).not.toContain("gone1");
  expect(kept("gone")).toContain("gone11");
  expect(kept("gone").length).toBeLessThanOrEqual(10);
  expect(kept("left")).not.toContain("left1");
  expect(kept("left").length).toBeLessThanOrEqual(10);
  expect(store.takeDirty()).toContain("gone1");
});

test("a restored picture over the mark cap drops its oldest marks", () => {
  const store = createTakStore({ maxMarks: 1 });
  store.restore(
    [
      { uid: "old", tombstone: 100 },
      { uid: "new", tombstone: 200 },
    ],
    300,
  );
  expect(store.deletedAt("old")).toBeUndefined();
  expect(store.deletedAt("new")).toBe(200);
});

test("a restored picture over the item cap drops its oldest items, and saves that", () => {
  const store = createTakStore({ maxItems: 1 });
  store.restore(
    [
      { uid: "old", item: item("old", 100) },
      { uid: "new", item: item("new", 200) },
    ],
    300,
  );
  expect(snapshot(store).map((i) => i.uid)).toEqual(["new"]);
  expect(store.takeDirty()).toEqual(["old"]);
});

test("a sweep that expires nothing keeps each trail's array, so the map needn't redraw it", () => {
  const store = createTakStore();
  const now = Date.now();
  const at = (time: number, lon: number): TakItem => ({
    ...item("a", time, now + 60_000),
    geometry: { type: "Point", coordinates: [lon, 60] },
  });
  store.apply({ kind: "upsert", item: at(now - 2000, 25) });
  store.apply({ kind: "upsert", item: at(now - 1000, 25.01) });
  store.flush();
  const before = store.getTracks().get("a");
  store.sweep(now);
  store.flush();
  expect(store.getTracks().get("a")).toBe(before);
});

describe("an area held twice", () => {
  const UID = "uavops.cor.0123456789abcdef0123456789abcdef";
  const card = (mod: number, extra: Partial<Corridor> = {}): Corridor => ({
    unit: "k-j1",
    t0: 1000,
    t1: 5000,
    by: "HQ-1",
    mod,
    type: "air",
    ...extra,
  });
  /** The detail a phone sends: the name, a note of its own, and the area data when it has any. */
  const detail = (corridor: Corridor | undefined, name: string) =>
    `<contact callsign="${name}"/><remarks>${name} remarks</remarks>${
      corridor
        ? `<__uavops ${Object.entries(encodeCorridor(corridor))
            .map(([key, value]) => `${key}="${value}"`)
            .join(" ")}/>`
        : ""
    }`;
  const area = (time: number, corridor?: Corridor, corner = 22, name = "K1"): TakItem => ({
    ...item(UID, time),
    type: "u-d-f",
    callsign: name,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [corner, 60],
          [23, 60],
          [23, 61],
          [corner, 60],
        ],
      ],
    },
    corridor,
    event: { detail: detail(corridor, name) } as TakItem["event"],
  });
  const held = (store: ReturnType<typeof createTakStore>) => snapshot(store)[0] as TakItem;
  const corner = (i: TakItem) => (i.geometry.coordinates as number[][][])[0]?.[0]?.[0];

  test("a newer copy with a lower mod keeps the held area data and takes the corners, as phones do", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000, { t1: 1500 }), 22, "K1") });
    store.apply({ kind: "upsert", item: area(200, card(900), 22.5, "K1 moved") });
    expect(held(store)).toMatchObject({
      time: 200,
      callsign: "K1 moved",
      corridor: { mod: 1000, t1: 1500 },
    });
    expect(corner(held(store))).toBe(22.5);
    // What a re-issue sends: the held area data, with the event's own shape and notes.
    const sent = held(store).event.detail;
    expect(sent).toContain('mod="1000"');
    expect(sent).toContain('t1="1500"');
    expect(sent).not.toContain('mod="900"');
    expect(sent).toContain("K1 moved remarks");
  });

  test("a newer copy that can't be read keeps the held area data and takes the corners too", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000)) });
    store.apply({ kind: "upsert", item: area(200, undefined, 22.5) });
    expect(held(store)).toMatchObject({ time: 200, corridor: { mod: 1000 } });
    expect(corner(held(store))).toBe(22.5);
    expect(held(store).event.detail).toContain('mod="1000"');
  });

  test("an event that is no closed drawing leaves the held one whole", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000)) });
    store.apply({
      kind: "upsert",
      item: { ...area(200, undefined), geometry: { type: "Point", coordinates: [22, 60] } },
    });
    expect(held(store)).toMatchObject({ time: 100, corridor: { mod: 1000 } });
  });

  test("a later mod replaces it", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000)) });
    store.apply({ kind: "upsert", item: area(200, card(1001)) });
    expect(held(store)).toMatchObject({ time: 200, corridor: { mod: 1001 } });
  });

  test("on one mod the greater canonical text wins, the other way round loses", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000, { by: "HQ-1" })) });
    store.apply({ kind: "upsert", item: area(200, card(1000, { by: "AAA" })) });
    expect(held(store).corridor?.by).toBe("HQ-1");
    store.apply({ kind: "upsert", item: area(300, card(1000, { by: "TOC2" })) });
    expect(held(store)).toMatchObject({ time: 300, corridor: { by: "TOC2" } });
  });

  test("the same card in a newer event replaces it: a corner may have moved", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000), 22) });
    store.apply({ kind: "upsert", item: area(200, card(1000), 22.5) });
    expect(held(store).time).toBe(200);
    expect(held(store).geometry).toMatchObject({ type: "Polygon" });
    expect(corner(held(store))).toBe(22.5);
  });

  test("the same card in an older event leaves the held one", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(200, card(1000), 22) });
    store.apply({ kind: "upsert", item: area(100, card(1000), 22.5) });
    expect(held(store).time).toBe(200);
    expect(corner(held(store))).toBe(22);
  });

  test("a held copy with no card gives way to any newer one", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, undefined) });
    store.apply({ kind: "upsert", item: area(200, card(5)) });
    expect(held(store).corridor?.mod).toBe(5);
    store.apply({ kind: "upsert", item: area(300, undefined, 22.5) });
    expect(held(store)).toMatchObject({ time: 300, corridor: { mod: 5 } });
    expect(corner(held(store))).toBe(22.5);
  });

  test("a higher mod replaces it though its event is older: phones order by the area data alone", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(200, card(1000)) });
    store.apply({ kind: "upsert", item: area(100, card(2000, { t1: 4000 })) });
    expect(held(store)).toMatchObject({ time: 100, corridor: { mod: 2000, t1: 4000 } });
  });

  test("an older event with a lower mod changes nothing", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(200, card(1000)) });
    store.apply({ kind: "upsert", item: area(100, card(900), 22.5) });
    expect(held(store)).toMatchObject({ time: 200, corridor: { mod: 1000 } });
    expect(corner(held(store))).toBe(22);
  });

  test("a delete newer than a higher mod's event still wins", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(200, card(1000)) });
    store.apply({ kind: "delete", uid: UID, time: 300 });
    store.apply({ kind: "upsert", item: area(250, card(2000)) });
    expect(snapshot(store)).toEqual([]);
  });

  test("a saved picture put back settles by the same rules", () => {
    const store = createTakStore();
    store.apply({ kind: "upsert", item: area(100, card(1000)) });
    store.restore([{ uid: UID, item: area(200, card(900), 22.5) }], 250);
    expect(held(store)).toMatchObject({ time: 200, corridor: { mod: 1000 } });
    expect(corner(held(store))).toBe(22.5);
    store.restore([{ uid: UID, item: area(300, card(1100)) }], 350);
    expect(held(store)).toMatchObject({ time: 300, corridor: { mod: 1100 } });
    store.restore([{ uid: UID, item: area(50, card(1200)) }], 350);
    expect(held(store)).toMatchObject({ time: 50, corridor: { mod: 1200 } });
  });
});
