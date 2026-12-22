import { expect, test } from "vitest";
import { drone, task, team } from "./fixtures.ts";
import {
  corridorLabel,
  corridorReference,
  freeOnly,
  isDeleted,
  missionTasks,
  ownTeam,
  pickerOptions,
  TEAM_STATES,
  teamState,
} from "./model.ts";

test("pickers list only free drones and teams, keeping the current pick shown", () => {
  const drones = [
    drone("DR-02", "tehtävällä"),
    drone("DR-01", "vapaa"),
    drone("DR-04", "huolto"),
    drone("DR-03", "Vapaa"),
  ];
  expect(freeOnly(drones).map((d) => d.header)).toEqual(["DR-01", "DR-03"]);
  expect(pickerOptions(drones).map((o) => o.label)).toEqual(["DR-01", "DR-03"]);
  const taken = drones[0]!;
  expect(
    pickerOptions(drones, { eventId: taken.eventId, label: "DR-02" }).map((o) => o.label),
  ).toEqual(["DR-02", "DR-01", "DR-03"]);
  const teams = [
    team("Alfa", "lennossa", []),
    team("Bravo", "vapaa", []),
    team("Delta", "lepo", []),
    team("Echo", "ei käytettävissä", []),
    team("Foxtrot", "tehtävällä", []),
  ];
  expect(pickerOptions(teams).map((o) => o.label)).toEqual(["Bravo"]);
});

test("a team's state reads its three states and the older ones", () => {
  const state = (tila: unknown) => teamState({ data: { tila } });
  expect(TEAM_STATES).toEqual(["vapaa", "tehtävällä", "ei käytettävissä"]);
  expect(state("vapaa")).toBe("vapaa");
  expect(state(" Vapaa ")).toBe("vapaa");
  expect(state("tehtävällä")).toBe("tehtävällä");
  expect(state("ei käytettävissä")).toBe("ei käytettävissä");
  // Older values: flying was a team state; lepo was the hand-set pause.
  expect(state("lennossa")).toBe("tehtävällä");
  expect(state("Lepo")).toBe("ei käytettävissä");
  // Unknown or none: not available, so no task takes it.
  for (const tila of ["huolto", "", undefined, 3]) expect(state(tila)).toBe("ei käytettävissä");
  expect(teamState({ data: null })).toBe("ei käytettävissä");
});

test("the signed-in callsign finds its own team only", () => {
  const teams = [team("Alfa", "vapaa", ["ALFA-1", "alfa-2"]), team("Bravo", "vapaa", ["Bravo-1"])];
  expect(ownTeam(teams, "bravo-1")?.header).toBe("Bravo");
  expect(ownTeam(teams, " ALFA-2 ")?.header).toBe("Alfa");
  expect(ownTeam(teams, "Charlie-1")).toBeUndefined();
  expect(ownTeam(teams, null)).toBeUndefined();
  expect(ownTeam(teams, "")).toBeUndefined();
  expect(
    ownTeam([team("Bad", "vapaa", "ALFA-1" as unknown as string[])], "ALFA-1"),
  ).toBeUndefined();
});

test("the mission is the team's active task: the selected one, else the soonest", () => {
  const bravo = team("Bravo", "tehtävällä", ["B-1"]);
  const ref = { eventId: bravo.eventId, label: "Bravo" };
  const other = { eventId: "x", label: "Alfa" };
  // Ordered by Alkaa (data.alkaa), not by when HQ sent them (eventTime).
  const sent = { eventTime: "2026-12-20T16:00:00Z" };
  const late = task({ tila: "Kohdistettu", tiimi: ref, alkaa: "2026-12-20T20:00:00Z" }, sent);
  const soon = task(
    { tila: "Valmis lähtöön", tiimi: ref, alkaa: "2026-12-20T19:00:00Z" },
    { eventTime: "2026-12-20T17:00:00Z" },
  );
  const done = task({ tila: "Raportoitu", tiimi: ref }, { eventTime: "2026-12-20T18:00:00Z" });
  const alfa = task({ tila: "Kohdistettu", tiimi: other }, { eventTime: "2026-12-20T17:00:00Z" });
  const tasks = [late, soon, done, alfa];
  expect(missionTasks(tasks, bravo.eventId)).toEqual({ current: soon, next: late });
  expect(missionTasks(tasks, bravo.eventId, late.eventId)).toEqual({ current: late, next: soon });
  // Another team's or a finished task can't be selected into view.
  expect(missionTasks(tasks, bravo.eventId, alfa.eventId).current).toBe(soon);
  expect(missionTasks(tasks, bravo.eventId, done.eventId).current).toBe(soon);
  expect(missionTasks([done, alfa], bravo.eventId)).toEqual({});
});

test("the team's tasks sort by Alkaa whether stored as ISO or typed, garbage by send time", () => {
  const bravo = team("Bravo", "tehtävällä", ["B-1"]);
  const ref = { eventId: bravo.eventId, label: "Bravo" };
  const sent = { eventTime: new Date(2026, 11, 20, 13, 0).toISOString() };
  const typed = task({ tila: "Kohdistettu", tiimi: ref, alkaa: "14:30" }, sent);
  const iso = task(
    { tila: "Kohdistettu", tiimi: ref, alkaa: new Date(2026, 11, 20, 14, 0).toISOString() },
    sent,
  );
  // Unreadable: ordered as if it started when sent (13:00).
  const garbage = task({ tila: "Kohdistettu", tiimi: ref, alkaa: "aamulla" }, sent);
  expect(missionTasks([typed, iso, garbage], bravo.eventId)).toEqual({
    current: garbage,
    next: iso,
  });
  expect(missionTasks([typed, iso], bravo.eventId)).toEqual({ current: iso, next: typed });
});

test("a task's corridor is a typed slot by event id, or a TAK corridor by its uid", () => {
  const uid = "uavops.cor.0123456789abcdef0123456789abcdef";
  expect(corridorReference({ eventId: "k1", label: "K1 · 60 m" })).toEqual({
    eventId: "k1",
    label: "K1 · 60 m",
  });
  expect(corridorReference({ uid, label: "Pohjoinen", extra: 1 })).toEqual({
    uid,
    label: "Pohjoinen",
  });
  for (const bad of [
    undefined,
    "K1",
    { uid: "ANDROID-x", label: "x" },
    { uid },
    { eventId: 1, label: "x" },
  ])
    expect(corridorReference(bad)).toBeUndefined();
});

test("a record is deleted by a stamp, or by Kalustolista's Poistettu set to Kyllä", () => {
  const withMark = (poistettu: unknown) => ({ data: { nimi: "X", poistettu } });
  expect(isDeleted({ data: { nimi: "X" } })).toBe(false);
  expect(isDeleted(withMark({ by: "HQ-1", at: "2026-12-20T16:00:00.000Z" }))).toBe(true);
  expect(isDeleted(withMark("Kyllä"))).toBe(true);
  expect(isDeleted(withMark(" kyllä "))).toBe(true);
  expect(isDeleted(withMark(true))).toBe(true);
  // The Forms store Ei; the table may store either choice, or a cleared cell.
  expect(isDeleted(withMark("Ei"))).toBe(false);
  expect(isDeleted(withMark(false))).toBe(false);
  expect(isDeleted(withMark(null))).toBe(false);
  expect(isDeleted(withMark(""))).toBe(false);
});

test("a corridor slot is named from Käytävä and Korkeus, an older one by its header", () => {
  const slot = (header: string, data: Record<string, unknown>) => ({ header, data });
  // Made with the Käytävät Form: the header is the fixed "Käytävä".
  expect(corridorLabel(slot("Käytävä", { kaytava: " K9 ", korkeus: 75 }))).toBe("K9 · 75 m");
  expect(corridorLabel(slot("Käytävä", { kaytava: "K9", korkeus: 72.5 }))).toBe("K9 · 72,5 m");
  // Made by the removed Käytävät widget or the older Korkeuspaikka form: text heights too.
  expect(corridorLabel(slot("K1 · 60 m", { kaytava: "K1", korkeus: 60 }))).toBe("K1 · 60 m");
  expect(corridorLabel(slot("K2 · 80 m", { kaytava: "K2", korkeus: "80" }))).toBe("K2 · 80 m");
  expect(corridorLabel(slot("K2 · 80,5 m", { kaytava: "K2", korkeus: "80.5" }))).toBe(
    "K2 · 80,5 m",
  );
  // Without both, or with a height that isn't a plain number, the header stays.
  expect(corridorLabel(slot("K3 · 90 m", {}))).toBe("K3 · 90 m");
  expect(corridorLabel(slot("K3 · 90 m", { kaytava: "K3" }))).toBe("K3 · 90 m");
  expect(corridorLabel(slot("K3 · 90 m", { kaytava: "K3", korkeus: "90 m" }))).toBe("K3 · 90 m");
  expect(corridorLabel(slot("K3", { kaytava: "", korkeus: 90 }))).toBe("K3");
  expect(corridorLabel(slot("K3", { kaytava: "K3", korkeus: Number.NaN }))).toBe("K3");
});

test("a corridor slot is deleted by Poistettu Kyllä, or the older { by, at } stamp", () => {
  const slot = (poistettu?: unknown) => ({
    data: {
      kaytava: "K9",
      korkeus: 75,
      tila: "Vapaa",
      ...(poistettu === undefined ? {} : { poistettu }),
    },
  });
  expect(isDeleted(slot())).toBe(false);
  expect(isDeleted(slot("Ei"))).toBe(false);
  expect(isDeleted(slot("Kyllä"))).toBe(true);
  expect(isDeleted(slot({ by: "HQ-1", at: "2026-12-20T16:00:00.000Z" }))).toBe(true);
});
