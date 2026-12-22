import { expect, test } from "vitest";
import { row, task, team } from "./fixtures.ts";
import {
  decrementStock,
  expectedCounts,
  lossDefaults,
  lossMismatch,
  lossText,
  planLoss,
  restoreStock,
  taskLosses,
} from "./loss.ts";
import { heldAmounts, stockLines } from "./stock.ts";

const dr = row({ type: "form-drone", header: "Mavic 3T", data: {} });
const km = row({ type: "form-drone-spool", header: "Kuitukela", data: { pituus_km: 10 } });
const pg = row({ type: "form-drone-munition", header: "PG-7", data: {} });
const fz = row({ type: "form-drone-fuze", header: "S2", data: {} });
const KIT = [
  { eventId: dr.eventId, label: "Mavic 3T", tyyppi: "form-drone" as const, maara: 2 },
  { eventId: km.eventId, label: "10 km", tyyppi: "form-drone-spool" as const, maara: 1 },
  { eventId: pg.eventId, label: "PG-7", tyyppi: "form-drone-munition" as const, maara: 3 },
  { eventId: fz.eventId, label: "S2", tyyppi: "form-drone-fuze" as const, maara: 3 },
];
const stocked = (kalusto: Record<string, number>) => {
  const t = team("Bravo", "tehtävällä", []);
  return { ...t, data: { ...(t.data as object), kalusto } };
};

test("after a flight consumables start used up and drones at none; a cancel starts all at none", () => {
  expect(lossDefaults(KIT, "report")).toEqual({
    [dr.eventId]: 0,
    [km.eventId]: 1,
    [pg.eventId]: 3,
    [fz.eventId]: 3,
  });
  expect(lossDefaults(KIT, "cancel")).toEqual({
    [dr.eventId]: 0,
    [km.eventId]: 0,
    [pg.eventId]: 0,
    [fz.eventId]: 0,
  });
  expect(lossDefaults([], "report")).toEqual({});
});

test("losses are whole numbers from 0 to the amount taken; only those above 0 are kept", () => {
  expect(planLoss(KIT, lossDefaults(KIT, "report"))).toEqual({
    menetetty: KIT.slice(1),
    errors: {},
  });
  expect(planLoss(KIT, { [dr.eventId]: 1, [km.eventId]: "", [pg.eventId]: "0" })).toEqual({
    menetetty: [{ ...KIT[0], maara: 1 }],
    errors: {},
  });
  expect(planLoss(KIT, { [dr.eventId]: 3, [pg.eventId]: "1.5", [fz.eventId]: -1 })).toEqual({
    menetetty: [],
    errors: {
      [dr.eventId]: "Enintään 2",
      [pg.eventId]: "Kokonaisluku",
      [fz.eventId]: "Kokonaisluku",
    },
  });
});

test("losses must be the task's own gear, of the same kind, at most what it took", () => {
  const t = task({ kalusto: KIT });
  expect(lossMismatch(t, [{ ...KIT[0]!, maara: 2 }])).toBeUndefined();
  expect(lossMismatch(t, [{ ...KIT[0]!, maara: 3 }])).toBe(
    "Menetetty ei vastaa tehtävän kalustoa (Mavic 3T)",
  );
  expect(lossMismatch(t, [{ ...KIT[0]!, tyyppi: "form-drone-fuze", maara: 1 }])).toBeDefined();
  expect(lossMismatch(t, [{ eventId: "x", label: "X", tyyppi: "form-drone", maara: 1 }])).toBe(
    "Menetetty ei vastaa tehtävän kalustoa (X)",
  );
  expect(lossMismatch(task({}), [{ ...KIT[0]!, maara: 1 }])).toBeDefined();
});

test("the decrement takes the losses off the count read, and a count at 0 leaves the stock", () => {
  const bravo = stocked({ [dr.eventId]: 3, [pg.eventId]: 3, other: 7 });
  const lost = [
    { ...KIT[0]!, maara: 1 },
    { ...KIT[2]!, maara: 3 },
  ];
  const expected = expectedCounts(bravo, lost);
  expect(expected).toEqual({ [dr.eventId]: 3, [pg.eventId]: 3 });
  expect(decrementStock(lost, expected)(bravo)).toEqual({
    data: { ...(bravo.data as object), kalusto: { [dr.eventId]: 2, other: 7 } },
  });
});

test("the decrement is refused when the count is no longer what was read, or too small", () => {
  const lost = [{ ...KIT[0]!, maara: 1 }];
  const read = stocked({ [dr.eventId]: 3 });
  const expected = expectedCounts(read, lost);
  // Changed either way meanwhile: added to, or set by hand.
  for (const n of [4, 2])
    expect(decrementStock(lost, expected)(stocked({ [dr.eventId]: n }))).toEqual({
      error: "Bravo: kalusto muuttui toisaalla. Tarkista tiimin kalusto ja raportoi uudelleen.",
    });
  // Gone from the stock since: read as 0, so 1 can't come off it.
  const none = stocked({});
  expect(decrementStock(lost, expectedCounts(none, lost))(none)).toEqual({
    error: "Bravo: kalustoa ei ole näin paljon (Mavic 3T 0 / 1)",
  });
});

test("the rollback puts the losses back, also an item that had left the stock", () => {
  const lost = [
    { ...KIT[0]!, maara: 1 },
    { ...KIT[2]!, maara: 3 },
  ];
  const after = stocked({ [dr.eventId]: 2 });
  expect(restoreStock(lost)(after)).toEqual({
    data: { ...(after.data as object), kalusto: { [dr.eventId]: 3, [pg.eventId]: 3 } },
  });
});

test("after the report the free stock is the lowered count: the task holds nothing", () => {
  const before = stocked({ [dr.eventId]: 3 });
  const lost = [{ ...KIT[0]!, maara: 1 }];
  const flying = task({
    tila: "Lennossa",
    tiimi: { eventId: before.eventId, label: "Bravo" },
    kalusto: [KIT[0]],
  });
  expect(stockLines(before, [dr], heldAmounts([flying], before.eventId))[0]).toMatchObject({
    count: 3,
    free: 1,
  });
  const plan = decrementStock(lost, expectedCounts(before, lost))(before);
  if ("error" in plan) throw new Error(plan.error);
  const after = { ...before, data: plan.data };
  const reported = {
    ...flying,
    data: { ...(flying.data as object), tila: "Raportoitu", menetetty: lost },
  };
  expect(stockLines(after, [dr], heldAmounts([reported], before.eventId))[0]).toMatchObject({
    count: 2,
    free: 2,
  });
});

test("a task's stored losses read and show like its gear; older or broken entries are left out", () => {
  const t = task({
    menetetty: [
      { ...KIT[0]!, maara: 1 },
      { ...KIT[2]!, maara: 3 },
      { eventId: "old", label: "Vanha", tyyppi: "drone", maara: 1 },
      "junk",
    ],
  });
  expect(taskLosses(t)).toEqual([
    { ...KIT[0], maara: 1 },
    { ...KIT[2], maara: 3 },
  ]);
  expect(lossText(t)).toBe("1 × Mavic 3T, 3 × PG-7");
  expect(lossText(task({}))).toBe("");
});
