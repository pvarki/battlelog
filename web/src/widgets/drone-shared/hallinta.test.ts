import { expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import { drone, team } from "./fixtures.ts";
import {
  changeMembers,
  cleanMembers,
  manualToggle,
  markDeleted,
  setTeamState,
  setUnit,
  toggleManual,
} from "./hallinta.ts";
import { teamUnit } from "./model.ts";

const hold = { eventId: "task-1", label: "Silta", claim: "c" };
const withData = (e: EventResponse, data: Record<string, unknown>) => ({
  ...e,
  data: { ...(e.data as object), ...data },
});
const stamp = { by: "HQ-1", at: "2026-12-20T18:00:00.000Z" };

test("only a free or unavailable team, held by no task, toggles ei käytettävissä", () => {
  expect(manualToggle(team("Alfa", "vapaa", []))).toBe("ei käytettävissä");
  expect(manualToggle(team("Alfa", "ei käytettävissä", []))).toBe("vapaa");
  // An older team rested by hand reads as ei käytettävissä.
  expect(manualToggle(team("Alfa", "lepo", []))).toBe("vapaa");
  expect(manualToggle(team("Alfa", "tehtävällä", []))).toBeUndefined();
  expect(manualToggle(team("Alfa", "lennossa", []))).toBeUndefined();
  expect(manualToggle(withData(team("Alfa", "vapaa", []), { tehtava: hold }))).toBe(undefined);
});

test("the toggle is planned on the team as it is now, and refused once a task holds it", () => {
  const alfa = team("Alfa", "lepo", ["A-1"]);
  expect(toggleManual("vapaa")(alfa)).toEqual({
    data: { nimi: "Alfa", tila: "vapaa", jasenet: ["A-1"] },
  });
  expect(toggleManual("ei käytettävissä")(team("Alfa", "vapaa", []))).toEqual({
    data: { nimi: "Alfa", tila: "ei käytettävissä", jasenet: [] },
  });
  expect(
    toggleManual("ei käytettävissä")(withData(team("Alfa", "vapaa", []), { tehtava: hold })),
  ).toEqual({ error: "Alfa: tehtävällä (Silta)" });
  // Someone else already made it unavailable: the list was stale.
  expect(toggleManual("ei käytettävissä")(team("Alfa", "lepo", []))).toEqual({
    error: "Alfa: tila on nyt Ei käytettävissä",
  });
});

test("TOC sets any state, held or not, only from the state it saw", () => {
  const held = withData(team("Alfa", "tehtävällä", ["A-1"]), { tehtava: hold, kalusto: { d: 2 } });
  expect(setTeamState("tehtävällä", "vapaa")(held)).toEqual({
    data: { nimi: "Alfa", tila: "vapaa", jasenet: ["A-1"], tehtava: hold, kalusto: { d: 2 } },
  });
  expect(setTeamState("tehtävällä", "ei käytettävissä")(held)).toMatchObject({
    data: { tila: "ei käytettävissä", tehtava: hold },
  });
  expect(setTeamState("vapaa", "tehtävällä")(team("Alfa", "vapaa", []))).toMatchObject({
    data: { tila: "tehtävällä" },
  });
  // Older values are read as the new states.
  expect(setTeamState("tehtävällä", "vapaa")(team("Alfa", "lennossa", []))).toMatchObject({
    data: { tila: "vapaa" },
  });
  expect(setTeamState("ei käytettävissä", "vapaa")(team("Alfa", "lepo", []))).toMatchObject({
    data: { tila: "vapaa" },
  });
  // Changed since TOC saw it: refused, never overwritten.
  expect(setTeamState("vapaa", "ei käytettävissä")(held)).toEqual({
    error: "Alfa: tila on nyt Tehtävällä",
  });
  expect(
    setTeamState("vapaa", "tehtävällä")(withData(team("Alfa", "vapaa", []), { poistettu: stamp })),
  ).toEqual({ error: "Alfa on poistettu" });
});

test("delete marks the record poistettu and keeps its data; a held team is refused", () => {
  const dr = drone("DR-01", "vapaa");
  expect(markDeleted(stamp)(dr)).toEqual({
    data: { tunnus: "DR-01", tila: "vapaa", poistettu: stamp },
  });
  // An older drone record's hold is ignored: drones are types now.
  expect(markDeleted(stamp)(withData(dr, { tehtava: hold }))).toMatchObject({
    data: { poistettu: stamp },
  });
  const alfa = team("Alfa", "vapaa", ["A-1"]);
  expect(markDeleted(stamp)(alfa)).toEqual({
    data: { nimi: "Alfa", tila: "vapaa", jasenet: ["A-1"], poistettu: stamp },
  });
  expect(markDeleted(stamp)(withData(alfa, { tila: "tehtävällä", tehtava: hold }))).toEqual({
    error: "Alfa: tehtävällä (Silta)",
  });
  expect(markDeleted(stamp)(withData(alfa, { poistettu: stamp }))).toEqual({
    error: "Alfa on jo poistettu",
  });
});

test("member callsigns are added once and removed case-insensitively", () => {
  expect(cleanMembers([" A-1 ", "", "a-1", "B-2"])).toEqual(["A-1", "B-2"]);
  const alfa = team("Alfa", "vapaa", ["A-1"]);
  expect(changeMembers({ add: " A-2 " })(alfa)).toEqual({
    data: { nimi: "Alfa", tila: "vapaa", jasenet: ["A-1", "A-2"] },
  });
  expect(changeMembers({ add: "a-1" })(alfa)).toMatchObject({ data: { jasenet: ["A-1"] } });
  expect(changeMembers({ remove: "a-1" })(alfa)).toMatchObject({ data: { jasenet: [] } });
});

test("a team's ORBAT unit is set, replaced and cleared on the team as it is now, its stock untouched", () => {
  const alfa = withData(team("Alfa", "tehtävällä", ["A-1"]), { kalusto: { d1: 2 }, tehtava: hold });
  const set = setUnit({ id: "k-j1-r2", path: "1K/1J/2R" })(alfa);
  if ("error" in set) throw new Error(set.error);
  expect(set.data).toMatchObject({ kalusto: { d1: 2 }, tehtava: hold, jasenet: ["A-1"] });
  expect(teamUnit(set)).toEqual({ id: "k-j1-r2", path: "1K/1J/2R" });
  const moved = setUnit({ id: "k-j2", path: "1K/2J" })(withData(alfa, set.data));
  if ("error" in moved) throw new Error(moved.error);
  expect(teamUnit(moved)).toEqual({ id: "k-j2", path: "1K/2J" });
  const cleared = setUnit(undefined)(withData(alfa, moved.data));
  if ("error" in cleared) throw new Error(cleared.error);
  expect("yksikko" in cleared.data).toBe(false);
  expect(teamUnit(cleared)).toBeUndefined();
  expect(cleared.data).toMatchObject({ kalusto: { d1: 2 } });
});

test("a team's unit that is no ORBAT id reads as none", () => {
  for (const yksikko of [{ id: "has space", path: "x" }, { id: "k" }, "k", null])
    expect(teamUnit(withData(team("Alfa", "vapaa", []), { yksikko }))).toBeUndefined();
});
