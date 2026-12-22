import { beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { drone, row, task, team } from "./fixtures.ts";
import {
  applyResourceChanges,
  CONFLICT,
  lossNotRestored,
  lossUnsure,
  READ_ONLY,
  runAction,
  UNSURE,
} from "./run.ts";

/** A versioned event store behind the mocked API: a PATCH from an old version is a 409. */
const store = vi.hoisted(() => ({
  heads: new Map<string, EventResponse>(),
  patches: [] as { eventId: string; json: { data: unknown; baseId?: string } }[],
  /** Event ids whose PATCHes fail with this status. */
  fail: new Map<string, number>(),
  /** Event ids whose next PATCH only fails with this status. */
  failOnce: new Map<string, number>(),
  /** Event ids whose PATCH lands but whose response is lost (the call throws). */
  lose: new Set<string>(),
  /** Runs once just before a PATCH of this event lands: another operator acting in between. */
  before: new Map<string, () => void>(),
  /** Event ids whose GET throws (the connection is down). */
  unreadable: new Set<string>(),
  /** Event ids read, in order. */
  reads: [] as string[],
}));

vi.mock("../../api.ts", () => {
  const response = (status: number, body: unknown) => ({
    ok: status < 300,
    status,
    json: async () => body,
  });
  return {
    api: {
      events: {
        ":eventId": {
          $get: async ({ param }: { param: { eventId: string } }) => {
            store.reads.push(param.eventId);
            if (store.unreadable.has(param.eventId)) throw new Error("offline");
            const head = store.heads.get(param.eventId);
            return head ? response(200, head) : response(404, { error: "not found" });
          },
          $patch: async ({
            param,
            json,
          }: {
            param: { eventId: string };
            json: { data: unknown; baseId?: string };
          }) => {
            store.patches.push({ eventId: param.eventId, json });
            store.before.get(param.eventId)?.();
            store.before.delete(param.eventId);
            const failure = store.fail.get(param.eventId) ?? store.failOnce.get(param.eventId);
            store.failOnce.delete(param.eventId);
            if (failure) return response(failure, { error: "nope" });
            const head = store.heads.get(param.eventId);
            if (!head) return response(404, { error: "not found" });
            if (json.baseId && json.baseId !== head.id) return response(409, { error: "stale" });
            const next = { ...head, id: crypto.randomUUID(), data: json.data };
            store.heads.set(param.eventId, next);
            if (store.lose.delete(param.eventId)) throw new Error("connection lost");
            return response(200, next);
          },
        },
      },
    },
  };
});

const put = <T extends EventResponse>(e: T): T => {
  store.heads.set(e.eventId, e);
  return e;
};
const ctx = { by: "TOC-1", now: new Date("2026-12-20T17:45:00.000Z") };
const ref = (e: EventResponse) => ({ eventId: e.eventId, label: e.header });

beforeEach(() => {
  store.heads.clear();
  store.patches.length = 0;
  store.fail.clear();
  store.failOnce.clear();
  store.before.clear();
  store.lose.clear();
  store.unreadable.clear();
  store.reads.length = 0;
});

const freeBravo = { nimi: "Bravo", tila: "vapaa", jasenet: ["B-1"] };
const setup = () => {
  // A drone type: picked by the task, never claimed.
  const dr = put(row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } }));
  const bravo = put({
    ...team("Bravo", "vapaa", ["B-1"]),
    data: { ...freeBravo, kalusto: { [dr.eventId]: 3 } },
  });
  const t = put(task({ tila: "Pyyntö", kohde: "35VLG 85432 72291" }));
  const assign = {
    kind: "assign" as const,
    tiimi: ref(bravo),
    kaytava: undefined,
    ohjaustaajuus: "DH34",
    videotaajuus: "V12",
    huomio: "",
  };
  return { dr, bravo, t, assign };
};
const data = (e: EventResponse) => store.heads.get(e.eventId)?.data;

test("Kohdista claims the team against its version before saving the task", async () => {
  const { dr, bravo, t, assign } = setup();
  expect(await runAction(t, assign, ctx)).toEqual({ kind: "done" });
  const hold = { ...ref(t), claim: expect.any(String) };
  expect(store.patches).toEqual([
    {
      eventId: bravo.eventId,
      json: {
        baseId: bravo.id,
        data: { ...(bravo.data as object), tila: "tehtävällä", tehtava: hold },
      },
    },
    {
      eventId: t.eventId,
      json: {
        baseId: t.id,
        data: expect.objectContaining({
          tila: "Kohdistettu",
          tiimi: ref(bravo),
        }),
      },
    },
  ]);
  // The drone type is not written to.
  expect(data(dr)).toEqual({ malli: "Mavic 3T" });
});

test("a team already taken refuses before anything is saved, without reading the task", async () => {
  const { bravo, t, assign } = setup();
  put({
    ...bravo,
    id: crypto.randomUUID(),
    data: { tila: "tehtävällä", tehtava: { eventId: "x" } },
  });
  store.unreadable.add(t.eventId);
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: "Bravo ei ole enää vapaa",
    failed: [],
  });
  expect(store.patches).toEqual([]);
  expect(store.reads).not.toContain(t.eventId);
  expect(data(t)).toMatchObject({ tila: "Pyyntö" });
});

/** The task assigned to Bravo, and the team holding it, for Valmis lähtöön. */
const assigned = () => {
  const { dr, bravo, t } = setup();
  const held = { ...(bravo.data as object), tila: "tehtävällä", tehtava: ref(t) };
  put({ ...bravo, id: crypto.randomUUID(), data: held });
  const task = put({
    ...t,
    id: crypto.randomUUID(),
    data: { tila: "Kohdistettu", tiimi: ref(bravo) },
  });
  const ready = {
    kind: "ready" as const,
    kalusto: [{ ...ref(dr), tyyppi: "form-drone" as const, maara: 2 }],
    ohjaustaajuus: "",
    videotaajuus: "",
  };
  return { dr, bravo, t: task, ready, held };
};

test("Valmis lähtöön saves the team's amounts with the status, in one task version", async () => {
  const { bravo, t, ready } = assigned();
  expect(await runAction(t, ready, ctx)).toEqual({ kind: "done" });
  expect(store.reads).toContain(bravo.eventId);
  expect(store.patches).toEqual([
    {
      eventId: t.eventId,
      json: {
        baseId: t.id,
        data: expect.objectContaining({ tila: "Valmis lähtöön", kalusto: ready.kalusto }),
      },
    },
  ]);
});

test("Valmis lähtöön is refused when the team's stock shrank since the list was read", async () => {
  const { dr, bravo, t, ready, held } = assigned();
  // The Mavic count went down to 1 after the team typed 2.
  put({ ...bravo, id: crypto.randomUUID(), data: { ...held, kalusto: { [dr.eventId]: 1 } } });
  expect(await runAction(t, ready, ctx)).toEqual({
    kind: "refused",
    message: "Bravo: kalustoa ei ole enää tarpeeksi (Mavic 3T 1 / 2)",
    failed: [],
  });
  expect(store.patches).toEqual([]);
  expect(data(t)).toMatchObject({ tila: "Kohdistettu" });
  expect(data(t)).not.toHaveProperty("kalusto");
});

test("Valmis lähtöön is refused when the team can't be read", async () => {
  const { bravo, t, ready } = assigned();
  store.unreadable.add(bravo.eventId);
  expect(await runAction(t, ready, ctx)).toMatchObject({ kind: "refused", failed: [] });
  expect(store.patches).toEqual([]);
});

test("a team deleted since the list was read is refused", async () => {
  const { bravo, t, assign } = setup();
  put({
    ...bravo,
    id: crypto.randomUUID(),
    data: { ...(bravo.data as object), poistettu: { by: "HQ-1", at: "x" } },
  });
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: "Bravo ei ole enää vapaa",
    failed: [],
  });
  expect(store.patches).toEqual([]);
});

test("two operators race for one team: the loser is refused and the task stays", async () => {
  const { bravo, t, assign } = setup();
  // The team reads free, then another task takes it just before our PATCH lands.
  store.before.set(bravo.eventId, () =>
    put({
      ...bravo,
      id: crypto.randomUUID(),
      data: { nimi: "Bravo", tila: "tehtävällä", tehtava: { eventId: "other", label: "Valvonta" } },
    }),
  );
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: "Bravo ei ole enää vapaa",
    failed: [],
  });
  expect(data(t)).toMatchObject({ tila: "Pyyntö" });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { eventId: "other" } });
});

test("a task changed elsewhere (409) is refused and the claim is rolled back", async () => {
  const { bravo, t, assign } = setup();
  put({ ...t, id: crypto.randomUUID() }); // someone else saved a newer version
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: CONFLICT,
    failed: [],
  });
  expect(data(bravo)).toEqual(bravo.data);
});

test("a failed task save rolls back; a rollback that fails is offered for a retry", async () => {
  const { bravo, t, assign } = setup();
  store.fail.set(t.eventId, 500);
  // While the task save fails, so does the team's rollback, once.
  store.before.set(t.eventId, () => store.failOnce.set(bravo.eventId, 500));
  const result = await runAction(t, assign, ctx);
  expect(result).toEqual({
    kind: "refused",
    message: "Tallennus epäonnistui",
    failed: [
      { ...ref(bravo), kind: "release", tila: "vapaa", task: ref(t), claim: expect.any(String) },
    ],
  });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä" });
  expect(await applyResourceChanges(result.kind === "refused" ? result.failed : [])).toEqual([]);
  expect(data(bravo)).toEqual(bravo.data);
});

test("take-off leaves the team tehtävällä: only the task changes", async () => {
  const bravo = put(team("Bravo", "tehtävällä", ["B-1"]));
  const t = put(task({ tila: "Valmis lähtöön" }));
  put({ ...bravo, data: { ...(bravo.data as object), tehtava: ref(t) } });
  const t2 = put({ ...t, data: { tila: "Valmis lähtöön", tiimi: ref(bravo) } });
  // The team's record can't be written, and need not be.
  store.fail.set(bravo.eventId, 500);
  expect(await runAction(t2, { kind: "launch" }, ctx)).toEqual({ kind: "done" });
  store.fail.clear();
  expect(data(t)).toMatchObject({ tila: "Lennossa", alkoi: ctx.now.toISOString() });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: ref(t) });
});

test("the report frees the team this task holds, and leaves unavailable teams and older drones alone", async () => {
  const t = put(task({ tila: "Lennossa" }));
  // An older drone record the task claimed: drones are types now, so it is left as it is.
  const dr = put({
    ...drone("DR-01", "tehtävällä"),
    data: { tila: "tehtävällä", tehtava: ref(t) },
  });
  const bravo = put({
    ...team("Bravo", "lennossa", []),
    data: { tila: "lennossa", tehtava: ref(t) },
  });
  const t2 = put({ ...t, data: { tila: "Lennossa", drone: ref(dr), tiimi: ref(bravo) } });
  expect(
    await runAction(t2, { kind: "report", tulos: "Onnistunut", havainnot: "OK" }, ctx),
  ).toEqual({ kind: "done" });
  expect(data(t)).toMatchObject({ tila: "Raportoitu", paattyi: ctx.now.toISOString() });
  expect(data(bravo)).toEqual({ tila: "vapaa" });
  expect(data(dr)).toEqual({ tila: "tehtävällä", tehtava: ref(t) });

  // Held by another task: left alone. Made ei käytettävissä by hand (here an
  // older lepo): the hold goes, the state stays.
  const alfa = put({ ...team("Alfa", "lepo", []), data: { tila: "lepo" } });
  const charlie = put({
    ...team("Charlie", "lennossa", []),
    data: { tila: "lennossa", tehtava: { eventId: "other", label: "X" } },
  });
  const t3 = put(task({ tila: "Kohdistettu", tiimi: ref(alfa) }));
  const t4 = put(task({ tila: "Kohdistettu", tiimi: ref(charlie) }));
  put({ ...alfa, data: { tila: "lepo", tehtava: ref(t3) } });
  expect(await runAction(t3, { kind: "cancel", reason: "Sää" }, ctx)).toEqual({ kind: "done" });
  expect(await runAction(t4, { kind: "cancel", reason: "Sää" }, ctx)).toEqual({ kind: "done" });
  expect(data(alfa)).toEqual({ tila: "lepo" });
  expect(data(charlie)).toEqual({ tila: "lennossa", tehtava: { eventId: "other", label: "X" } });

  const delta = put(team("Delta", "ei käytettävissä", []));
  const t5 = put(task({ tila: "Kohdistettu", tiimi: ref(delta) }));
  put({ ...delta, data: { tila: "ei käytettävissä", tehtava: ref(t5) } });
  expect(await runAction(t5, { kind: "cancel", reason: "Sää" }, ctx)).toEqual({ kind: "done" });
  expect(data(delta)).toEqual({ tila: "ei käytettävissä" });
});

test("a team TOC freed while task A held it is taken over by task B; A's report leaves it", async () => {
  const bravo = put(team("Bravo", "vapaa", ["B-1"]));
  const a = put(task({ tila: "Lennossa", tiimi: ref(bravo) }));
  // Task A held Bravo, then TOC set it Vapaa in Resurssit: the hold stays.
  put({ ...bravo, data: { ...freeBravo, tehtava: ref(a) } });
  const b = put({ ...task({ tila: "Pyyntö" }), header: "Valvonta" });
  const assign = {
    kind: "assign" as const,
    tiimi: ref(bravo),
    kaytava: undefined,
    ohjaustaajuus: "",
    videotaajuus: "",
    huomio: "",
  };
  expect(await runAction(b, assign, ctx)).toEqual({ kind: "done" });
  const heldByB = { tila: "tehtävällä", tehtava: { ...ref(b), claim: expect.any(String) } };
  expect(data(bravo)).toMatchObject(heldByB);
  // A ends: Bravo is no longer A's, so its release is skipped.
  expect(await runAction(a, { kind: "report", tulos: "Onnistunut", havainnot: "OK" }, ctx)).toEqual(
    { kind: "done" },
  );
  expect(data(a)).toMatchObject({ tila: "Raportoitu" });
  expect(data(bravo)).toMatchObject(heldByB);
});

test("a resource 409 re-reads the record once and keeps its other data", async () => {
  const t = put(task({ tila: "Lennossa" }));
  const bravo = put({
    ...team("Bravo", "lennossa", ["B-1"]),
    data: { nimi: "Bravo", tila: "lennossa", jasenet: ["B-1"], tehtava: ref(t) },
  });
  store.failOnce.set(bravo.eventId, 409);
  expect(
    await applyResourceChanges([{ ...ref(bravo), kind: "release", tila: "vapaa", task: ref(t) }]),
  ).toEqual([]);
  expect(store.patches).toHaveLength(2);
  expect(data(bravo)).toEqual({ nimi: "Bravo", tila: "vapaa", jasenet: ["B-1"] });
});

test("two presses on the same task: the second can't take the team the first claimed", async () => {
  const { bravo, t, assign } = setup();
  // A's claim lands; B's press on the same task, with the same team, comes next.
  let other: Promise<unknown> | undefined;
  store.before.set(t.eventId, () => {
    other = runAction(t, assign, ctx);
  });
  expect(await runAction(t, assign, ctx)).toEqual({ kind: "done" });
  expect(await other).toEqual({ kind: "refused", message: "Bravo ei ole enää vapaa", failed: [] });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { eventId: t.eventId } });
});

test("another save of the task that references the team lands first: the claim stays", async () => {
  const { bravo, t, assign } = setup();
  // Between our claim and our task save, the same task is saved elsewhere with our picks.
  store.before.set(t.eventId, () =>
    put({
      ...t,
      id: crypto.randomUUID(),
      data: { tila: "Kohdistettu", tiimi: ref(bravo) },
    }),
  );
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: CONFLICT,
    failed: [],
  });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { eventId: t.eventId } });
});

test("the task save lands but its response is lost: the claim stays", async () => {
  const { bravo, t, assign } = setup();
  store.lose.add(t.eventId);
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: "Tallennus epäonnistui",
    failed: [],
  });
  expect(data(t)).toMatchObject({ tila: "Kohdistettu", tiimi: ref(bravo) });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { eventId: t.eventId } });
});

test("when the task can't be read after a failed save, nothing is released yet", async () => {
  const { bravo, t, assign } = setup();
  store.lose.add(t.eventId);
  store.before.set(t.eventId, () => store.heads.delete(t.eventId));
  const result = await runAction(t, assign, ctx);
  expect(result).toMatchObject({ kind: "refused", message: UNSURE });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä" });
  // The retry still can't read the task: the rollback stays pending.
  const pending = result.kind === "refused" ? result.failed : [];
  expect(pending).toHaveLength(1);
  expect(await applyResourceChanges(pending)).toEqual(pending);
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä" });
});

test("a claim whose response is lost is rolled back", async () => {
  const { bravo, t, assign } = setup();
  store.lose.add(bravo.eventId);
  expect(await runAction(t, assign, ctx)).toEqual({
    kind: "refused",
    message: "Bravo: tallennus epäonnistui",
    failed: [],
  });
  expect(data(bravo)).toEqual(bravo.data);
  expect(data(t)).toMatchObject({ tila: "Pyyntö" });
});

test("save state unknown: the retry reads the task and frees the team only if unreferenced", async () => {
  const { bravo, t, assign } = setup();
  store.fail.set(t.eventId, 500);
  store.unreadable.add(t.eventId);
  const result = await runAction(t, assign, ctx);
  const hold = { task: ref(t), claim: expect.any(String), unlessReferenced: true };
  expect(result).toEqual({
    kind: "refused",
    message: UNSURE,
    failed: [{ ...ref(bravo), kind: "release", tila: "vapaa", ...hold }],
  });
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä" });
  const pending = result.kind === "refused" ? result.failed : [];

  // Readable again, and another save of the task now references the team: it stays.
  store.unreadable.clear();
  const saved = put({
    ...t,
    id: crypto.randomUUID(),
    data: { tila: "Kohdistettu", tiimi: ref(bravo) },
  });
  expect(await applyResourceChanges(pending)).toEqual([]);
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { eventId: t.eventId } });

  // The task as it is now doesn't reference it: the rollback frees it.
  put({ ...saved, id: crypto.randomUUID(), data: { tila: "Pyyntö" } });
  expect(await applyResourceChanges(pending)).toEqual([]);
  expect(data(bravo)).toEqual(bravo.data);
});

test("a rollback frees only what its own press stamped", async () => {
  const { bravo, t } = setup();
  put({ ...bravo, data: { tila: "tehtävällä", tehtava: { ...ref(t), claim: "theirs" } } });
  const rollback = {
    ...ref(bravo),
    kind: "release" as const,
    tila: "vapaa" as const,
    task: ref(t),
    claim: "mine",
  };
  expect(await applyResourceChanges([rollback])).toEqual([]);
  expect(data(bravo)).toMatchObject({ tila: "tehtävällä", tehtava: { claim: "theirs" } });
});

test("a UAVOps mission's record takes no action: TAK owns it", async () => {
  const copy = put(
    task({
      tila: "Peruttu",
      lahde: "UAVOps",
      tak: { uid: "uavops.1", cotType: "b-m-r", observedAt: "2026-12-20T16:00:00.000Z" },
    }),
  );
  expect(await runAction(copy, { kind: "cancel", reason: "x" }, ctx)).toEqual({
    kind: "refused",
    message: READ_ONLY,
    failed: [],
  });
  expect(store.patches).toEqual([]);
});

/** Bravo flying task with 2 Mavic and 3 PG-7 from a stock of 3 and 5. */
const flyingWithGear = () => {
  const dr = put(row({ type: "form-drone", header: "Mavic 3T", data: {} }));
  const pg = put(row({ type: "form-drone-munition", header: "PG-7", data: {} }));
  const t = put(task({ tila: "Lennossa" }));
  const bravo = put({
    ...team("Bravo", "tehtävällä", ["B-1"]),
    data: {
      ...freeBravo,
      tila: "tehtävällä",
      tehtava: ref(t),
      kalusto: { [dr.eventId]: 3, [pg.eventId]: 5 },
    },
  });
  const kit = [
    { eventId: dr.eventId, label: "Mavic 3T", tyyppi: "form-drone" as const, maara: 2 },
    { eventId: pg.eventId, label: "PG-7", tyyppi: "form-drone-munition" as const, maara: 3 },
  ];
  const flying = put({ ...t, data: { tila: "Lennossa", tiimi: ref(bravo), kalusto: kit } });
  const lost = [
    { ...kit[0]!, maara: 1 },
    { ...kit[1]!, maara: 3 },
  ];
  const report = { kind: "report" as const, tulos: "Onnistunut", havainnot: "OK", menetetty: lost };
  return { dr, pg, bravo, t: flying, kit, lost, report };
};

test("a report's losses come off the team's stock before the task is saved; a count at 0 leaves it", async () => {
  const { dr, bravo, t, lost, report } = flyingWithGear();
  expect(await runAction(t, report, ctx)).toEqual({ kind: "done" });
  expect(store.patches.map((p) => p.eventId)).toEqual([bravo.eventId, t.eventId, bravo.eventId]);
  expect(data(t)).toMatchObject({ tila: "Raportoitu", menetetty: lost });
  // 3 − 1 Mavic, 5 − 3 PG-7; then the release frees the team.
  expect(data(bravo)).toEqual({
    ...freeBravo,
    kalusto: { [dr.eventId]: 2, [lost[1]!.eventId]: 2 },
  });

  // All of an item lost: it leaves the stock.
  const again = flyingWithGear();
  const all = [{ ...again.kit[1]!, maara: 3 }];
  put({
    ...again.bravo,
    id: crypto.randomUUID(),
    data: { ...(again.bravo.data as object), kalusto: { [again.pg.eventId]: 3 } },
  });
  expect(await runAction(again.t, { ...again.report, menetetty: all }, ctx)).toEqual({
    kind: "done",
  });
  expect((data(again.bravo) as { kalusto: unknown }).kalusto).toEqual({});
});

test("a cancel's losses come off the stock too; none lost writes nothing to the stock", async () => {
  const { dr, bravo, t, kit } = flyingWithGear();
  const ready = put({ ...t, data: { ...(t.data as object), tila: "Valmis lähtöön" } });
  const cancel = {
    kind: "cancel" as const,
    reason: "Kaatui",
    menetetty: [{ ...kit[0]!, maara: 1 }],
  };
  expect(await runAction(ready, cancel, ctx)).toEqual({ kind: "done" });
  expect(data(ready)).toMatchObject({ tila: "Peruttu", menetetty: cancel.menetetty });
  expect((data(bravo) as { kalusto: Record<string, number> }).kalusto[dr.eventId]).toBe(2);

  const other = flyingWithGear();
  expect(
    await runAction(
      other.t,
      { kind: "report", tulos: "Onnistunut", havainnot: "OK", menetetty: [] },
      ctx,
    ),
  ).toEqual({ kind: "done" });
  expect(store.patches.filter((p) => p.eventId === other.t.eventId)).toHaveLength(1);
  expect(data(other.t)).not.toHaveProperty("menetetty");
  expect((data(other.bravo) as { kalusto: unknown }).kalusto).toEqual(
    (other.bravo.data as { kalusto: unknown }).kalusto,
  );
});

test("a stock changed between the read and the decrement refuses the report, saving nothing", async () => {
  const { dr, bravo, t, report } = flyingWithGear();
  // Tiimit added a Mavic just before the decrement landed: its count is no longer what was read.
  store.before.set(bravo.eventId, () =>
    put({
      ...bravo,
      id: crypto.randomUUID(),
      data: {
        ...(bravo.data as object),
        kalusto: { ...(bravo.data as { kalusto: object }).kalusto, [dr.eventId]: 4 },
      },
    }),
  );
  expect(await runAction(t, report, ctx)).toEqual({
    kind: "refused",
    message: "Bravo: kalusto muuttui toisaalla. Tarkista tiimin kalusto ja raportoi uudelleen.",
    failed: [],
  });
  expect(data(t)).toMatchObject({ tila: "Lennossa" });
  expect((data(bravo) as { kalusto: Record<string, number> }).kalusto[dr.eventId]).toBe(4);
});

test("losses beyond the team's stock, or not from the task's gear, are refused before anything is saved", async () => {
  const { dr, bravo, t, kit, report } = flyingWithGear();
  put({
    ...bravo,
    id: crypto.randomUUID(),
    data: { ...(bravo.data as object), kalusto: { [dr.eventId]: 3 } },
  });
  expect(await runAction(t, report, ctx)).toEqual({
    kind: "refused",
    message: "Bravo: kalustoa ei ole näin paljon (PG-7 0 / 3)",
    failed: [],
  });
  expect(await runAction(t, { ...report, menetetty: [{ ...kit[0]!, maara: 3 }] }, ctx)).toEqual({
    kind: "refused",
    message: "Menetetty ei vastaa tehtävän kalustoa (Mavic 3T)",
    failed: [],
  });
  expect(store.patches).toEqual([]);
});

test("a task changed elsewhere (409) after the decrement puts the losses back", async () => {
  const { bravo, t, report } = flyingWithGear();
  const before = data(bravo);
  put({ ...t, id: crypto.randomUUID() });
  expect(await runAction(t, report, ctx)).toEqual({
    kind: "refused",
    message: CONFLICT,
    failed: [],
  });
  expect(data(bravo)).toEqual(before);
  expect(data(t)).toMatchObject({ tila: "Lennossa" });
});

test("a failed task save puts the losses back unless the save landed", async () => {
  const { bravo, t, report } = flyingWithGear();
  const before = data(bravo);
  store.fail.set(t.eventId, 500);
  expect(await runAction(t, report, ctx)).toMatchObject({ kind: "refused" });
  expect(data(bravo)).toEqual(before);
  store.fail.clear();

  // The save landed but its response was lost: the losses stay off.
  store.lose.add(t.eventId);
  expect(await runAction(t, report, ctx)).toMatchObject({ kind: "refused" });
  expect(data(t)).toMatchObject({ tila: "Raportoitu" });
  expect((data(bravo) as { kalusto: Record<string, number> }).kalusto).not.toEqual(
    (before as { kalusto: unknown }).kalusto,
  );
});

test("when the task can't be read, or the losses can't be put back, the message says to check the stock", async () => {
  const { t, report } = flyingWithGear();
  store.fail.set(t.eventId, 500);
  store.unreadable.add(t.eventId);
  expect(await runAction(t, report, ctx)).toEqual({
    kind: "refused",
    message: lossUnsure("Bravo"),
    failed: [],
  });
  store.unreadable.clear();

  const other = flyingWithGear();
  store.fail.set(other.t.eventId, 500);
  // The rollback of the decrement fails too.
  store.before.set(other.t.eventId, () => store.fail.set(other.bravo.eventId, 500));
  expect(await runAction(other.t, other.report, ctx)).toEqual({
    kind: "refused",
    message: `Tallennus epäonnistui ${lossNotRestored("Bravo", "1 × Mavic 3T, 3 × PG-7")}`,
    failed: [],
  });
});
