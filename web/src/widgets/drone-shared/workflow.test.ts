import { expect, test } from "vitest";
import { TASK_STATUSES, type TaskStatus } from "./model.ts";
import {
  type Action,
  actionErrors,
  type ActionKind,
  canDo,
  planResourceChange,
  type ResourceChange,
  stockShortage,
  transition,
} from "./workflow.ts";

const now = new Date("2026-12-20T17:45:00.000Z");
const ctx = { by: "TOC-1", now };
const DR = { eventId: "d1", label: "DR-01" };
const KIT = [
  { eventId: "d1", label: "Mavic 3T", tyyppi: "form-drone" as const, maara: 2 },
  { eventId: "s1", label: "10 km", tyyppi: "form-drone-spool" as const, maara: 1 },
];
const BRAVO = { eventId: "t1", label: "Bravo" };
const K2 = { eventId: "k2", label: "K2 · 60 m" };
const SELF = { eventId: "task-1", label: "Tiedustelu B" };
const OTHER = { eventId: "task-2", label: "Valvonta" };
const start = [{ tila: "Pyyntö", by: "HQ-1", at: "2026-12-20T17:00:00.000Z" }];
const task = (data: Record<string, unknown>) => ({
  eventId: SELF.eventId,
  header: SELF.label,
  data,
});
const change = (
  r: { eventId: string; label: string },
  kind: ResourceChange["kind"],
  tila: ResourceChange["tila"],
): ResourceChange => ({ ...r, kind, tila, task: SELF });

const assign: Action = {
  kind: "assign",
  tiimi: BRAVO,
  kaytava: K2,
  ohjaustaajuus: " DH34 ",
  videotaajuus: "5.8 GHz",
  huomio: "",
};
const ACTIONS: Record<ActionKind, Action> = {
  assign,
  cancel: { kind: "cancel", reason: "Sää" },
  ready: { kind: "ready", kalusto: KIT, ohjaustaajuus: "", videotaajuus: "" },
  launch: { kind: "launch" },
  report: { kind: "report", tulos: "Onnistunut", havainnot: "Ei liikettä" },
};

const assigned = { tila: "Kohdistettu", drone: DR, tiimi: BRAVO, historia: start };

test("status moves only forward, one step per button", () => {
  const allowed = (s: TaskStatus) =>
    (Object.keys(ACTIONS) as ActionKind[]).filter((k) => canDo(s, k));
  expect(Object.fromEntries(TASK_STATUSES.map((s) => [s, allowed(s)]))).toEqual({
    Pyyntö: ["assign", "cancel"],
    Kohdistettu: ["cancel", "ready"],
    "Valmis lähtöön": ["cancel", "launch"],
    Lennossa: ["report"],
    Raportoitu: [],
    Peruttu: [],
  });
  expect(canDo(undefined, "assign")).toBe(false);
  expect(transition(task({ tila: "Lennossa" }), assign, ctx)).toEqual({
    error: "Ei sallittu tilassa Lennossa",
  });
});

test("Kohdista claims only the team for this task, takes no gear, and records who and when", () => {
  const result = transition(
    task({ tila: "Pyyntö", kohde: "35V LG", historia: start }),
    assign,
    ctx,
  );
  expect(result).toEqual({
    status: "Kohdistettu",
    data: {
      tila: "Kohdistettu",
      kohde: "35V LG",
      tiimi: BRAVO,
      kaytava: K2,
      ohjaustaajuus: "DH34",
      videotaajuus: "5.8 GHz",
      historia: [...start, { tila: "Kohdistettu", by: "TOC-1", at: now.toISOString() }],
    },
    resources: [change(BRAVO, "claim", "tehtävällä")],
  });
  expect(transition(task({ tila: "Pyyntö" }), { ...assign, tiimi: undefined }, ctx)).toEqual({
    error: "Täytä pakolliset kentät",
  });
  // The team alone is enough: it picks the gear later.
  expect(actionErrors(assign)).toEqual({});
});

test("Kohdista with a corridor drawn on TAK saves its uid and label, and claims only the team", () => {
  const drawn = { uid: "uavops.cor.0123456789abcdef0123456789abcdef", label: "Pohjoinen · 60 m" };
  const result = transition(
    task({ tila: "Pyyntö", kaytava: K2, historia: start }),
    { ...assign, kaytava: drawn },
    ctx,
  );
  if ("error" in result) throw new Error(result.error);
  expect(result.data.kaytava).toEqual(drawn);
  expect(result.resources).toEqual([change(BRAVO, "claim", "tehtävällä")]);
  // Cancelling and reporting release the team only; a TAK corridor has no BattleLog state.
  const held = { ...assigned, kaytava: drawn };
  for (const action of [ACTIONS.cancel, ACTIONS.report]) {
    const later = transition(
      task({ ...held, tila: action.kind === "report" ? "Lennossa" : "Kohdistettu" }),
      action,
      ctx,
    );
    if ("error" in later) throw new Error(later.error);
    expect(later.resources).toEqual([change(BRAVO, "release", "vapaa")]);
    expect(later.data.kaytava).toEqual(drawn);
  }
  // No corridor clears the one stored.
  const none = transition(
    task({ tila: "Pyyntö", kaytava: drawn }),
    { ...assign, kaytava: undefined },
    ctx,
  );
  expect(none).not.toHaveProperty("data.kaytava");
});

test("Valmis lähtöön saves the team's amounts, checked against its stock", () => {
  // An older task's single drone pick gives way to the amounts.
  const withSkip = [...KIT, { ...KIT[1]!, eventId: "s2", maara: 0 }];
  const result = transition(
    task(assigned),
    { kind: "ready", kalusto: withSkip, ohjaustaajuus: "", videotaajuus: "" },
    ctx,
  );
  expect(result).toEqual({
    status: "Valmis lähtöön",
    data: {
      tila: "Valmis lähtöön",
      tiimi: BRAVO,
      kalusto: KIT,
      historia: [...start, { tila: "Valmis lähtöön", by: "TOC-1", at: now.toISOString() }],
    },
    resources: [],
    stock: { team: BRAVO, kalusto: KIT },
  });
  expect(actionErrors(ACTIONS.ready)).toEqual({});
  // The team's stock as it is now must cover the amounts.
  expect(stockShortage({ data: { kalusto: { d1: 2, s1: 1 } } }, "Bravo", KIT)).toBeUndefined();
  expect(stockShortage({ data: { kalusto: { d1: 1 } } }, "Bravo", KIT)).toBe(
    "Bravo: kalustoa ei ole enää tarpeeksi (Mavic 3T 1 / 2, 10 km 0 / 1)",
  );
});

test("Valmis lähtöön needs no drones: a team may fly with nothing from its stock", () => {
  for (const kalusto of [[], KIT.slice(1)]) {
    const a = { kind: "ready" as const, kalusto, ohjaustaajuus: "", videotaajuus: "" };
    expect(actionErrors(a)).toEqual({});
    expect(transition(task(assigned), a, ctx)).toMatchObject({
      status: "Valmis lähtöön",
      data: { tila: "Valmis lähtöön", kalusto },
      stock: { team: BRAVO, kalusto },
    });
  }
});

test("Valmis lähtöön saves the team's frequencies; an empty one clears TOC's", () => {
  const withFreq = { ...assigned, ohjaustaajuus: "DH34", videotaajuus: "5.8 GHz" };
  const ready = (ohjaustaajuus: string, videotaajuus: string) =>
    transition(task(withFreq), { kind: "ready", kalusto: [], ohjaustaajuus, videotaajuus }, ctx);
  // Kept as TOC set them.
  expect(ready("DH34", "5.8 GHz")).toMatchObject({
    data: { ohjaustaajuus: "DH34", videotaajuus: "5.8 GHz" },
  });
  // Changed by the team, trimmed.
  expect(ready(" 2.4 GHz ", " 5.7 GHz ")).toMatchObject({
    data: { ohjaustaajuus: "2.4 GHz", videotaajuus: "5.7 GHz" },
  });
  // Emptied: the key goes.
  const cleared = ready(" ", "5.8 GHz");
  expect("data" in cleared && cleared.data).not.toHaveProperty("ohjaustaajuus");
  expect(cleared).toMatchObject({ data: { videotaajuus: "5.8 GHz" } });
});

test("Peru needs a reason and releases the team, not the drone type", () => {
  expect(transition(task(assigned), { kind: "cancel", reason: "  " }, ctx)).toHaveProperty("error");
  const result = transition(task(assigned), { kind: "cancel", reason: " Sää " }, ctx);
  expect(result).toMatchObject({
    status: "Peruttu",
    data: { tila: "Peruttu", peruutus_syy: "Sää" },
    resources: [change(BRAVO, "release", "vapaa")],
  });
  // A request cancelled before assignment has nothing to release.
  expect(transition(task({ tila: "Pyyntö" }), ACTIONS.cancel, ctx)).toMatchObject({
    resources: [],
  });
});

test("Lähtö and the report set the status, times and resource states", () => {
  // Take-off changes no team: it stays tehtävällä while the task is Lennossa.
  expect(
    transition(task({ ...assigned, tila: "Valmis lähtöön" }), ACTIONS.launch, ctx),
  ).toMatchObject({
    status: "Lennossa",
    data: { tila: "Lennossa", alkoi: now.toISOString() },
    resources: [],
  });

  const flying = task({ ...assigned, tila: "Lennossa", alkoi: "2026-12-20T17:30:00.000Z" });
  expect(transition(flying, { kind: "report", tulos: "", havainnot: "x" }, ctx)).toHaveProperty(
    "error",
  );
  expect(
    transition(flying, { kind: "report", tulos: "Onnistunut", havainnot: " " }, ctx),
  ).toHaveProperty("error");
  expect(transition(flying, ACTIONS.report, ctx)).toMatchObject({
    status: "Raportoitu",
    data: {
      tila: "Raportoitu",
      alkoi: "2026-12-20T17:30:00.000Z",
      paattyi: now.toISOString(),
      tulos: "Onnistunut",
      havainnot: "Ei liikettä",
      historia: [...start, { tila: "Raportoitu", by: "TOC-1", at: now.toISOString() }],
    },
    resources: [change(BRAVO, "release", "vapaa")],
  });
});

test("a claim takes only a free team, and stamps the task and the press's token", () => {
  const claim = { ...change(BRAVO, "claim", "tehtävällä"), claim: "a" };
  expect(planResourceChange({ data: { nimi: "Bravo", tila: "vapaa" } }, claim)).toEqual({
    kind: "write",
    data: { nimi: "Bravo", tila: "tehtävällä", tehtava: { ...SELF, claim: "a" } },
  });
  for (const tila of ["tehtävällä", "lennossa", "ei käytettävissä", "lepo", "", "outo"]) {
    expect(planResourceChange({ data: { tila, tehtava: OTHER } }, claim)).toEqual({
      kind: "taken",
    });
  }
  // TOC set a held team Vapaa in Resurssit: a new task takes it over from the old one.
  expect(
    planResourceChange({ data: { nimi: "Bravo", tila: "vapaa", tehtava: OTHER } }, claim),
  ).toEqual({
    kind: "write",
    data: { nimi: "Bravo", tila: "tehtävällä", tehtava: { ...SELF, claim: "a" } },
  });
  // Deleted in Tiimit since TOC's list was read: still vapaa, but not to be taken.
  const deleted = { nimi: "Bravo", tila: "vapaa", poistettu: { by: "HQ-1", at: "x" } };
  expect(planResourceChange({ data: deleted }, claim)).toEqual({ kind: "taken" });
  // This press's claim already landed: a retry does nothing.
  const mine = { tila: "tehtävällä", tehtava: { ...SELF, claim: "a" } };
  expect(planResourceChange({ data: mine }, claim)).toEqual({ kind: "skip" });
  // Another press on the same task holds it: taken, not ours.
  const theirs = { tila: "tehtävällä", tehtava: { ...SELF, claim: "b" } };
  expect(planResourceChange({ data: theirs }, claim)).toEqual({ kind: "taken" });
  // A rollback frees only its own press's claim.
  const rollback = { ...change(BRAVO, "release", "vapaa"), claim: "a" };
  expect(planResourceChange({ data: theirs }, rollback)).toEqual({ kind: "skip" });
  expect(planResourceChange({ data: mine }, rollback)).toEqual({
    kind: "write",
    data: { tila: "vapaa" },
  });
});

test("release changes only a team this task holds, and frees it only from tehtävällä", () => {
  const release = change(BRAVO, "release", "vapaa");
  for (const tila of ["tehtävällä", "lennossa"]) {
    expect(planResourceChange({ data: { nimi: "Bravo", tila, tehtava: SELF } }, release)).toEqual({
      kind: "write",
      data: { nimi: "Bravo", tila: "vapaa" },
    });
  }
  // Held by another task, or by none: left alone.
  expect(planResourceChange({ data: { tila: "lennossa", tehtava: OTHER } }, release)).toEqual({
    kind: "skip",
  });
  expect(planResourceChange({ data: { tila: "lepo" } }, release)).toEqual({ kind: "skip" });
  // Ours but made ei käytettävissä by hand (or an older lepo): the hold goes, the state stays.
  for (const tila of ["ei käytettävissä", "lepo"])
    expect(planResourceChange({ data: { tila, tehtava: SELF } }, release)).toEqual({
      kind: "write",
      data: { tila },
    });
  // Already freed by TOC while the task held it: stays vapaa, the hold goes.
  expect(planResourceChange({ data: { tila: "vapaa", tehtava: SELF } }, release)).toEqual({
    kind: "write",
    data: { tila: "vapaa" },
  });
});

const REPORT = { kind: "report" as const, tulos: "Onnistunut", havainnot: "Ei liikettä" };

test("the report and the cancel store the losses and take them off the team; none adds nothing", () => {
  const flying = task({ ...assigned, tila: "Lennossa", kalusto: KIT });
  const lost = [{ ...KIT[0]!, maara: 1 }];
  const reported = transition(
    flying,
    { ...REPORT, menetetty: [...lost, { ...KIT[1]!, maara: 0 }] },
    ctx,
  );
  expect(reported).toMatchObject({
    status: "Raportoitu",
    data: { menetetty: lost },
    resources: [change(BRAVO, "release", "vapaa")],
    loss: { team: BRAVO, menetetty: lost },
  });
  const none = transition(flying, { ...REPORT, menetetty: [] }, ctx);
  expect(none).not.toHaveProperty("loss");
  expect(none).not.toHaveProperty("data.menetetty");

  const ready = task({ ...assigned, tila: "Valmis lähtöön", kalusto: KIT });
  expect(transition(ready, { kind: "cancel", reason: "Sää", menetetty: lost }, ctx)).toMatchObject({
    status: "Peruttu",
    data: { peruutus_syy: "Sää", menetetty: lost },
    loss: { team: BRAVO, menetetty: lost },
  });
  // More than the task took is refused.
  expect(transition(flying, { ...REPORT, menetetty: [{ ...KIT[1]!, maara: 2 }] }, ctx)).toEqual({
    error: "Menetetty ei vastaa tehtävän kalustoa (10 km)",
  });
});
