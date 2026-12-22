import { expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import { drone, droneType, fuze, row, task, team } from "./fixtures.ts";
import {
  badDroneName,
  heldAmounts,
  planAllocation,
  setStock,
  shownDrones,
  shownSupplies,
  stockLines,
  taskDrones,
  taskKit,
  taskSupplies,
  teamStock,
} from "./stock.ts";

const mavic = row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } });
const fpv = row({ type: "form-drone", header: "FPV 7", data: { malli: "FPV 7" } });
const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
const rpg = row({ type: "form-drone-munition", header: "RPG · S1", data: { ammustyyppi: "RPG" } });
const resources = [mavic, fpv, km10, rpg];
const ref = (e: EventResponse) => ({ eventId: e.eventId, label: e.header });
const withStock = (e: EventResponse, kalusto: unknown) => ({
  ...e,
  data: { ...(e.data as object), kalusto },
});
const alfa = withStock(team("Alfa", "vapaa", []), {
  [mavic.eventId]: 3,
  [km10.eventId]: 4,
  [rpg.eventId]: 10,
  // Not a count, or a resource since deleted: ignored.
  junk: 0,
  gone: 2,
});
const took = (status: string, kit: { r: EventResponse; n: number }[], tiimi = ref(alfa)) =>
  task({
    tila: status,
    tiimi,
    kalusto: kit.map(({ r, n }) => ({ ...ref(r), tyyppi: r.type, maara: n })),
  });

test("a team's stock keeps whole counts ≥ 1 only", () => {
  expect([...teamStock(alfa)]).toEqual([
    [mavic.eventId, 3],
    [km10.eventId, 4],
    [rpg.eventId, 10],
    ["gone", 2],
  ]);
  expect(teamStock(team("Bravo", "vapaa", [])).size).toBe(0);
  expect(teamStock(withStock(alfa, [1, 2])).size).toBe(0);
});

test("free = stock minus what the team's unfinished tasks took", () => {
  const tasks = [
    took("Kohdistettu", [{ r: mavic, n: 1 }]),
    took("Lennossa", [
      { r: mavic, n: 1 },
      { r: rpg, n: 4 },
    ]),
    // Finished, or another team's: back in stock or not ours.
    took("Raportoitu", [{ r: mavic, n: 1 }]),
    took("Peruttu", [{ r: mavic, n: 1 }]),
    took("Kohdistettu", [{ r: mavic, n: 1 }], { eventId: "x", label: "Bravo" }),
  ];
  const held = heldAmounts(tasks, alfa.eventId);
  expect([...held]).toEqual([
    [mavic.eventId, 2],
    [rpg.eventId, 4],
  ]);
  // The task being assigned is left out of what is held.
  expect(heldAmounts(tasks, alfa.eventId, tasks[0]!.eventId).get(mavic.eventId)).toBe(1);
  expect(stockLines(alfa, resources, held)).toEqual([
    { eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", count: 3, free: 1 },
    { eventId: km10.eventId, label: "10 km", tyyppi: "form-drone-spool", count: 4, free: 4 },
    { eventId: rpg.eventId, label: "RPG · S1", tyyppi: "form-drone-munition", count: 10, free: 6 },
  ]);
});

test("amounts are taken up to the free stock; more is refused per line", () => {
  const lines = stockLines(alfa, resources, new Map([[mavic.eventId, 2]]));
  expect(
    planAllocation(lines, { [mavic.eventId]: 1, [km10.eventId]: "", [rpg.eventId]: 0 }),
  ).toEqual({
    kalusto: [{ eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 }],
    errors: {},
  });
  expect(planAllocation(lines, { [mavic.eventId]: 2, [km10.eventId]: "1.5" })).toEqual({
    kalusto: [],
    errors: { [mavic.eventId]: "Vain 1 vapaana", [km10.eventId]: "Kokonaisluku" },
  });
});

test("setting a count writes the team's stock; zero removes it; below what tasks hold is refused", () => {
  const bravo = withStock(team("Bravo", "vapaa", ["B-1"]), { [mavic.eventId]: 2 });
  expect(setStock(ref(km10), 5, 0)(bravo)).toEqual({
    data: {
      nimi: "Bravo",
      tila: "vapaa",
      jasenet: ["B-1"],
      kalusto: { [mavic.eventId]: 2, [km10.eventId]: 5 },
    },
  });
  expect(setStock(ref(mavic), 0, 0)(bravo)).toMatchObject({ data: { kalusto: {} } });
  expect(setStock(ref(mavic), 1, 2)(bravo)).toEqual({ error: "Mavic 3T: tehtävillä 2 kpl" });
  expect(setStock(ref(mavic), -1, 0)(bravo)).toEqual({ error: "Kokonaisluku ≥ 0" });
  // While a task holds the team, as its current version says, no count goes down; up is fine.
  const held = {
    ...bravo,
    data: {
      ...(bravo.data as object),
      tila: "tehtävällä",
      tehtava: { eventId: "t", label: "Silta" },
    },
  };
  expect(setStock(ref(mavic), 1, 0)(held)).toEqual({
    error: "Bravo on tehtävällä (Silta): määrää ei voi pienentää",
  });
  expect(setStock(ref(mavic), 0, 0)(held)).toHaveProperty("error");
  expect(setStock(ref(mavic), 4, 0)(held)).toMatchObject({
    data: { kalusto: { [mavic.eventId]: 4 } },
  });
  expect(setStock(ref(km10), 2, 0)(held)).toMatchObject({
    data: { kalusto: { [km10.eventId]: 2 } },
  });
});

test("a task's kit reads as text; an older task shows its one drone", () => {
  const t = took("Kohdistettu", [
    { r: mavic, n: 2 },
    { r: km10, n: 1 },
    { r: rpg, n: 3 },
  ]);
  expect(taskKit(t)).toHaveLength(3);
  expect(taskDrones(t)).toBe("2 × Mavic 3T");
  expect(taskSupplies(t)).toBe("1 × 10 km, 3 × RPG · S1");
  const older = task({ drone: ref(drone("DR-01", "vapaa")) });
  expect(taskDrones(older)).toBe("DR-01");
  expect(taskSupplies(older)).toBe("");
});

test("until the team picks its gear, the views say Tiimi valitsee", () => {
  for (const tila of ["Pyyntö", "Kohdistettu"]) {
    const t = took(tila, []);
    expect([shownDrones(t), shownSupplies(t)]).toEqual(["Tiimi valitsee", "Tiimi valitsee"]);
  }
  // Picked (or an older task's amounts from Kohdistus): shown as they are.
  const picked = took("Kohdistettu", [{ r: mavic, n: 2 }]);
  expect([shownDrones(picked), shownSupplies(picked)]).toEqual(["2 × Mavic 3T", ""]);
  expect(shownDrones(task({ tila: "Kohdistettu", drone: ref(drone("DR-01", "vapaa")) }))).toBe(
    "DR-01",
  );
  // Cancelled before picking: nothing was taken.
  expect(shownDrones(took("Peruttu", []))).toBe("");
  // Ready, flying or reported with nothing picked: the team flew without gear.
  for (const tila of ["Valmis lähtöön", "Lennossa", "Raportoitu"]) {
    const t = took(tila, []);
    expect([shownDrones(t), shownSupplies(t)]).toEqual(["", ""]);
  }
});

test("fuzes are a fourth kind; new and older drone types and munitions stock alike", () => {
  // A drone type from the Droonit Form is named by its header; one with a Malli by that.
  const uusi = droneType("FPV 7", { linkki: "Radio" });
  const otsikko = row({
    type: "form-drone",
    header: "DR-01",
    data: { tunnus: "DR-01", tila: "vapaa" },
  });
  const panos = row({ type: "form-drone-munition", header: "PG-7", data: { nimi: "PG-7" } });
  const s1 = fuze("S1");
  const all = [mavic, uusi, otsikko, km10, rpg, panos, s1];
  const charlie = withStock(team("Charlie", "vapaa", []), {
    [s1.eventId]: 6,
    [panos.eventId]: 2,
    [rpg.eventId]: 1,
    [uusi.eventId]: 1,
    [otsikko.eventId]: 1,
    [mavic.eventId]: 1,
  });
  const tasks = [took("Lennossa", [{ r: s1, n: 2 }], ref(charlie))];
  const lines = stockLines(charlie, all, heldAmounts(tasks, charlie.eventId));
  expect(lines.map((l) => [l.label, l.tyyppi, l.free])).toEqual([
    ["DR-01", "form-drone", 1],
    ["FPV 7", "form-drone", 1],
    ["Mavic 3T", "form-drone", 1],
    ["PG-7", "form-drone-munition", 2],
    ["RPG · S1", "form-drone-munition", 1],
    ["S1", "form-drone-fuze", 4],
  ]);
  const { kalusto, errors } = planAllocation(lines, { [s1.eventId]: 3, [panos.eventId]: 1 });
  expect(errors).toEqual({});
  expect(kalusto).toEqual([
    { eventId: panos.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 1 },
    { eventId: s1.eventId, label: "S1", tyyppi: "form-drone-fuze", maara: 3 },
  ]);
  const t = task({ tila: "Valmis lähtöön", tiimi: ref(charlie), kalusto });
  expect(taskKit(t)).toHaveLength(2);
  expect(taskSupplies(t)).toBe("1 × PG-7, 3 × S1");
  expect(planAllocation(lines, { [s1.eventId]: 5 }).errors).toEqual({
    [s1.eventId]: "Vain 4 vapaana",
  });
});

test("only the form-drone types count: stock and allocations of the older types are left out", () => {
  // A drone type and a munition registered before the Kalusto Forms, still in the team's stock.
  const oldDrone = row({ type: "drone", header: "Vanha", data: { nimi: "Vanha" } });
  const oldMunition = row({ type: "drone-munition", header: "PG-7", data: { nimi: "PG-7" } });
  const bravo = withStock(team("Bravo", "vapaa", []), {
    [mavic.eventId]: 1,
    [oldDrone.eventId]: 2,
    [oldMunition.eventId]: 5,
  });
  // The views read only the new types, so the older records never reach stockLines.
  expect(stockLines(bravo, [...resources, oldDrone, oldMunition]).map((l) => l.label)).toEqual([
    "Mavic 3T",
  ]);
  const older = task({
    tila: "Lennossa",
    tiimi: ref(bravo),
    kalusto: [
      { ...ref(oldDrone), tyyppi: "drone", maara: 1 },
      { ...ref(mavic), tyyppi: "form-drone", maara: 1 },
    ],
  });
  expect(taskKit(older).map((a) => a.label)).toEqual(["Mavic 3T"]);
  expect([...heldAmounts([older], bravo.eventId)]).toEqual([[mavic.eventId, 1]]);
  expect(taskDrones(older)).toBe("1 × Mavic 3T");
});

test("only a drone type's name is checked against the UAVOps plugin's rule", () => {
  expect(badDroneName({ tyyppi: "form-drone", label: "Mavic 3T" })).toBe(false);
  expect(badDroneName({ tyyppi: "form-drone", label: "ABCDEFGHIJ" })).toBe(false);
  // Too long, a dash, a double space, other letters.
  expect(badDroneName({ tyyppi: "form-drone", label: "ABCDEFGHIJK" })).toBe(true);
  expect(badDroneName({ tyyppi: "form-drone", label: "Mavic-3T" })).toBe(true);
  expect(badDroneName({ tyyppi: "form-drone", label: "Mavic  3T" })).toBe(true);
  expect(badDroneName({ tyyppi: "form-drone", label: "Hävittäjä" })).toBe(true);
  // A munition, fuze or spool keeps any name.
  expect(badDroneName({ tyyppi: "form-drone-munition", label: "PG-7 · S1" })).toBe(false);
  expect(badDroneName({ tyyppi: "form-drone-spool", label: "2,5 km" })).toBe(false);
});
