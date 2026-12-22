// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { newCorridorEvent } from "../../tak/corridors/events.ts";
import { type TakItem, toChange } from "../../tak/cot.ts";
import { NO_SETUP } from "../drone-desk/board/setup.ts";
import { row } from "../drone-shared/fixtures.ts";
import { corridorPicker, takCorridors } from "./corridors.ts";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const nowS = NOW / 1000;
const square: [number, number][] = [
  [22, 60],
  [23, 60],
  [23, 61],
  [22, 61],
];
let n = 0;
const drawn = (
  name: string,
  over: { type?: "air" | "road"; t0?: number; t1?: number; hgt?: number } = {},
): TakItem => {
  n++;
  const change = toChange(
    newCorridorEvent(
      { name, type: "air", unit: "k", t0: nowS - 600, t1: nowS + 3600, ...over },
      square,
      { uid: "me", callsign: "HQ" },
      "1K",
      NOW,
      `uavops.cor.${n.toString(16).padStart(32, "0")}`,
    ),
  );
  if (change?.kind !== "upsert" || !change.item.corridor) throw new Error("expected a corridor");
  return change.item;
};

const k1 = row({ type: "form-corridor-slot", header: "K1 · 60 m", data: { tila: "Vapaa" } });
const k2 = row({ type: "form-corridor-slot", header: "K2 · 80 m", data: { tila: "Varattu" } });

test("TAK offers air corridors open now or upcoming, with BattleLog's height in the label", () => {
  const open = drawn("Pohjoinen", { hgt: 60 });
  const upcoming = drawn("Etelä", { t0: nowS + 600, t1: nowS + 7200 });
  const ended = drawn("Vanha", { t0: nowS - 7200, t1: nowS - 60 });
  const road = drawn("Tie", { type: "road" });
  const alsoOpen = drawn("Aamu");
  expect(takCorridors([open, upcoming, ended, road, alsoOpen], NO_SETUP, NOW)).toEqual([
    { uid: alsoOpen.uid, label: "Aamu", upcoming: false },
    { uid: open.uid, label: "Pohjoinen · 60 m", upcoming: false },
    { uid: upcoming.uid, label: "Etelä", upcoming: true },
  ]);
});

test("open corridors come first, then upcoming ones marked (tuleva); the task stores the label without it", () => {
  const picker = corridorPicker(
    [],
    [
      { uid: "uavops.cor.a", label: "Pohjoinen", upcoming: false },
      { uid: "uavops.cor.b", label: "Alku · 60 m", upcoming: true },
    ],
    undefined,
  );
  expect(picker.data).toEqual([
    {
      group: "TAK",
      items: [
        { value: "tak:uavops.cor.a", label: "Pohjoinen" },
        { value: "tak:uavops.cor.b", label: "Alku · 60 m (tuleva)" },
      ],
    },
  ]);
  expect(picker.pick("tak:uavops.cor.b")).toEqual({ uid: "uavops.cor.b", label: "Alku · 60 m" });
  // Picked while upcoming, shown marked while it still is.
  const again = corridorPicker(
    [],
    [{ uid: "uavops.cor.b", label: "Alku · 60 m", upcoming: true }],
    { uid: "uavops.cor.b", label: "Alku · 60 m" },
  );
  expect(again.data[0]?.items).toEqual([
    { value: "tak:uavops.cor.b", label: "Alku · 60 m (tuleva)" },
  ]);
});

test("TAK offers none while the setup turns quotas and corridors off", () => {
  expect(takCorridors([drawn("K")], { ...NO_SETUP, kind: "ready", quotas: false }, NOW)).toEqual(
    [],
  );
});

test("one Select, two groups: TAK first, then the free typed slots", () => {
  const picker = corridorPicker(
    [k1, k2],
    [{ uid: "uavops.cor.a", label: "Pohjoinen · 60 m", upcoming: false }],
    undefined,
  );
  expect(picker.data).toEqual([
    { group: "TAK", items: [{ value: "tak:uavops.cor.a", label: "Pohjoinen · 60 m" }] },
    { group: "BattleLog", items: [{ value: `bl:${k1.eventId}`, label: "K1 · 60 m" }] },
  ]);
  expect(picker.value).toBeNull();
  expect(picker.pick("tak:uavops.cor.a")).toEqual({
    uid: "uavops.cor.a",
    label: "Pohjoinen · 60 m",
  });
  expect(picker.pick(`bl:${k1.eventId}`)).toEqual({ eventId: k1.eventId, label: "K1 · 60 m" });
  expect(picker.pick(null)).toBeUndefined();
});

test("without TAK only the BattleLog group shows", () => {
  expect(corridorPicker([k1], undefined, undefined).data).toEqual([
    { group: "BattleLog", items: [{ value: `bl:${k1.eventId}`, label: "K1 · 60 m" }] },
  ]);
  expect(corridorPicker([k2], undefined, undefined).data).toEqual([]);
});

test("a picked TAK corridor stays shown when no longer offered, or TAK isn't read: as stored, unmarked", () => {
  const picked = { uid: "uavops.cor.b", label: "Vanha · 40 m" };
  for (const tak of [[], undefined]) {
    const picker = corridorPicker([k1], tak, picked);
    expect(picker.data[0]).toEqual({
      group: "TAK",
      items: [{ value: "tak:uavops.cor.b", label: "Vanha · 40 m" }],
    });
    expect(picker.value).toBe("tak:uavops.cor.b");
  }
});

test("a picked typed slot stays shown though no longer free, as before", () => {
  const picker = corridorPicker([k1, k2], [], { eventId: k2.eventId, label: "K2 · 80 m" });
  expect(picker.data).toEqual([
    {
      group: "BattleLog",
      items: [
        { value: `bl:${k2.eventId}`, label: "K2 · 80 m" },
        { value: `bl:${k1.eventId}`, label: "K1 · 60 m" },
      ],
    },
  ]);
  expect(picker.value).toBe(`bl:${k2.eventId}`);
});

test("a slot made with the Käytävät Form is offered and stored by Käytävä and Korkeus, not its header", () => {
  const k9 = row({
    type: "form-corridor-slot",
    header: "Käytävä",
    data: { kaytava: "K9", korkeus: 75, tila: "Vapaa", poistettu: "Ei" },
  });
  const picker = corridorPicker([k9, k1], undefined, undefined);
  expect(picker.data).toEqual([
    {
      group: "BattleLog",
      items: [
        { value: `bl:${k1.eventId}`, label: "K1 · 60 m" },
        { value: `bl:${k9.eventId}`, label: "K9 · 75 m" },
      ],
    },
  ]);
  expect(picker.pick(`bl:${k9.eventId}`)).toEqual({ eventId: k9.eventId, label: "K9 · 75 m" });
});
