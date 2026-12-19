import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import type { Corridor } from "../protocol/corridor-card.ts";
import { corridorRows } from "./list.ts";

// Built from local clock times, so the notes read the same in any zone the tests run in.
const at = (day: number, hour: number, minute = 0) =>
  Math.floor(new Date(2026, 11, day, hour, minute).getTime() / 1000);
const NOW = at(17, 12, 7);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

let next = 0;
const corridor = (name: string, over: Partial<Corridor> = {}, uid = `c${next++}`): TakItem => ({
  uid,
  type: "u-d-f",
  callsign: name,
  time: 0,
  stale: 1,
  geometry: { type: "Polygon", coordinates: [] },
  event: {} as TakItem["event"],
  corridor: {
    unit: "k-j1",
    t0: at(17, 6),
    t1: at(18, 2, 5),
    by: "HQ",
    mod: 1,
    type: "air",
    ...over,
  },
});

const daily = (periods: [number, number][]) => ({ daily: { periods, zone } });
const names = (rows: { item: TakItem }[]) => rows.map((r) => r.item.callsign);
const notes = (rows: { note: string }[]) => rows.map((r) => r.note);

test("rows land in their group, each the newest change first", () => {
  const rows = corridorRows(
    [
      corridor("Tunnel A", { t1: at(18, 2, 5), type: "under", mod: 3 }),
      corridor("K1", { t1: at(17, 22), mod: 7 }),
      corridor("K2", { ...daily([[18 * 60, 22 * 60]]), mod: 2 }),
      corridor("K3", { ...daily([[13 * 60, 14 * 60]]), mod: 6 }),
      corridor("Supply", { t0: at(18, 6), t1: at(18, 20), mod: 4 }),
      corridor("Soon", { t0: at(17, 13), t1: at(17, 20), mod: 5 }),
      corridor("Old K3", { t0: at(17, 6), t1: at(17, 10), mod: 8 }),
      corridor("Older", { t0: at(16, 6), t1: at(16, 9), mod: 9 }),
      { ...corridor("Plain"), corridor: undefined },
    ],
    NOW,
  );
  expect(names(rows.open)).toEqual(["K1", "Tunnel A"]);
  expect(names(rows.closed)).toEqual(["K3", "K2"]);
  expect(names(rows.upcoming)).toEqual(["Soon", "Supply"]);
  expect(names(rows.ended)).toEqual(["Older", "Old K3"]);
  expect(rows.open.map((r) => r.state)).toEqual(["open", "open"]);
});

test("one change at the same moment is listed by name", () => {
  const rows = corridorRows([corridor("B"), corridor("A"), corridor("C", { mod: 2 })], NOW);
  expect(names(rows.open)).toEqual(["C", "A", "B"]);
});

test("a state line says what the phones say, with the date only when the time isn't today", () => {
  const rows = corridorRows(
    [
      corridor("Daily", daily([[11 * 60, 14 * 60]])),
      corridor("Shut", daily([[18 * 60, 22 * 60]])),
      corridor("Shut tomorrow", { ...daily([[6 * 60, 10 * 60]]), t1: at(18, 20) }),
      corridor("Over", { ...daily([[6 * 60, 10 * 60]]), t1: at(17, 20) }),
      corridor("Soon", { t0: at(17, 13), t1: at(17, 20) }),
      corridor("Tomorrow", { t0: at(18, 6), t1: at(18, 20) }),
      corridor("Ended today", { t1: at(17, 10) }),
      corridor("Ended before", { t0: at(16, 6), t1: at(16, 9) }),
    ],
    NOW,
  );
  const noteOf = (name: string) =>
    Object.values(rows)
      .flat()
      .find((r) => r.item.callsign === name)?.note;
  expect(noteOf("Daily")).toBe("Open until 1400");
  expect(noteOf("Shut")).toBe("Closed, opens 1800");
  expect(noteOf("Shut tomorrow")).toBe("Closed, opens 18.12. 0600");
  expect(noteOf("Over")).toBe("Closed, does not open again");
  expect(noteOf("Soon")).toBe("17.12. 1300 to 2000");
  expect(noteOf("Tomorrow")).toBe("18.12. 0600 to 2000");
  expect(noteOf("Ended today")).toBe("Ended 1000");
  expect(noteOf("Ended before")).toBe("Ended 16.12. 0900");
});

test("a corridor open with no daily hours says its window, from its date when it began on another", () => {
  const rows = corridorRows(
    [
      corridor("Today", { t0: at(17, 6), t1: at(17, 22) }),
      corridor("Overnight", { t0: at(17, 6), t1: at(18, 2, 5) }),
      corridor("Since", { t0: at(16, 22), t1: at(17, 22) }),
    ],
    NOW,
  );
  const noteOf = (name: string) => rows.open.find((r) => r.item.callsign === name)?.note;
  expect(noteOf("Today")).toBe("0600 to 2200");
  expect(noteOf("Overnight")).toBe("17.12. 0600 to 18.12. 0205");
  expect(noteOf("Since")).toBe("16.12. 2200 to 17.12. 2200");
});

test("a daily corridor open now says until it closes, not until its validity ends", () => {
  const rows = corridorRows([corridor("K1", daily([[11 * 60, 14 * 60]]))], NOW);
  expect(notes(rows.open)).toEqual(["Open until 1400"]);
});

test("a day's hours that run past midnight say the date they close on", () => {
  const rows = corridorRows(
    [corridor("K1", { ...daily([[22 * 60, 120]]), t0: at(17, 6), t1: at(19, 6) })],
    at(17, 23),
  );
  expect(notes(rows.open)).toEqual(["Open until 18.12. 0200"]);
});

test("times say the zone they are in when the corridor's daily hours use another", () => {
  const other = zone === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo";
  const elsewhere = { daily: { periods: [[0, 1439]] as [number, number][], zone: other } };
  const rows = corridorRows(
    [corridor("Here", { t1: at(17, 22) }), corridor("There", { ...elsewhere, t1: at(17, 22) })],
    NOW,
  );
  const all = [...rows.open, ...rows.closed];
  const noteOf = (name: string) => all.find((r) => r.item.callsign === name)?.note;
  expect(noteOf("Here")).toBe("0600 to 2200");
  // Where it closes depends on the zone it is kept in, so only the words and the zone are fixed.
  expect(noteOf("There")).toMatch(
    new RegExp(`^Open until (\\d\\d\\.\\d\\d\\. )?\\d{4} \\(${zone}\\)$`),
  );
});

test("ended corridors leave the list 7 days after they ended", () => {
  const rows = corridorRows(
    [
      corridor("Week", { t0: at(10, 11), t1: at(10, 12, 8) }),
      corridor("Gone", { t0: at(10, 6), t1: at(10, 12, 6) }),
    ],
    NOW,
  );
  expect(names(rows.ended)).toEqual(["Week"]);
});

test("the same corridor from the live picture and a feed is listed once, the later change winning", () => {
  const live = corridor("Live copy", { mod: 5 }, "same");
  const feed = corridor("Feed copy", { mod: 9 }, "same");
  expect(names(corridorRows([live, feed], NOW).open)).toEqual(["Feed copy"]);
  expect(names(corridorRows([feed, live], NOW).open)).toEqual(["Feed copy"]);
});

test("one change at the same moment goes by the area data, as the selected item does", () => {
  const low = corridor("Low", { mod: 5, by: "AAA" }, "same");
  const high = corridor("High", { mod: 5, by: "TOC2" }, "same");
  expect(names(corridorRows([low, high], NOW).open)).toEqual(["High"]);
  expect(names(corridorRows([high, low], NOW).open)).toEqual(["High"]);
  // The same area data twice: the copy listed first, which is the live one.
  const [live, feed] = [corridor("Live", { mod: 5 }, "tie"), corridor("Feed", { mod: 5 }, "tie")];
  expect(names(corridorRows([live, feed], NOW).open)).toEqual(["Live"]);
});

test("filters keep only the chosen type and unit", () => {
  const items = [
    corridor("K1"),
    corridor("Road", { type: "road" }),
    corridor("Other unit", { unit: "k-j2" }),
  ];
  expect(names(corridorRows(items, NOW, { type: "road" }).open)).toEqual(["Road"]);
  expect(names(corridorRows(items, NOW, { unit: "k-j2" }).open)).toEqual(["Other unit"]);
  expect(names(corridorRows(items, NOW, { type: "air", unit: "k-j1" }).open)).toEqual(["K1"]);
});
