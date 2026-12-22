// The zone is fixed: the clock words read the machine's local time.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import type { Held, Read } from "../drone-desk/board/read.ts";
import type { DeskSetup } from "../drone-desk/board/setup.ts";
import type { OdmainMark } from "../drone-desk/wire/odmain.ts";
import type { UavopsMission } from "../drone-desk/wire/uavops.ts";
import { row, team } from "./fixtures.ts";
import { dataOf, isDeleted } from "./model.ts";
import {
  archivePass,
  archiveSteps,
  type ArchiveStore,
  contextOf,
  type CopyContext,
  copyOf,
  DUPLICATE,
  latestMissions,
  type NewCopy,
  REOPENED,
} from "./uavops-archive.ts";
import { copiedUid, isUavopsCopy, oneCopyEach } from "./uavops-copy.ts";

const NOW = Date.parse("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;
const HOUR = 3600;

const mission = (n: number, over: Partial<UavopsMission> = {}): UavopsMission => ({
  k: "mis",
  uid: `uavops.${n.toString(16).padStart(32, "0")}`,
  points: [],
  number: n,
  kind: "strike",
  state: "done",
  start: NOW_S - 2 * HOUR,
  end: NOW_S - HOUR,
  modified: NOW_S - 600,
  priority: "high",
  ...over,
});

const MARK: OdmainMark = {
  k: "obs",
  uid: "mark-1",
  name: "Bunkkeri",
  point: { lat: 60.1699, lon: 24.9384 },
};

const SETUP: DeskSetup = {
  kind: "ready",
  path: (id) => ({ "1j-2": "2R/1J" })[id],
  isAtOrUnder: (a, b) => a === b,
  quotas: false,
};

const held = <T>(item: T): Held<T> => ({ item, time: NOW, type: "b-m-r" });
const readOf = (missions: UavopsMission[], marks: OdmainMark[] = [MARK]): Read => ({
  requests: [],
  answers: [],
  marks: marks.map(held),
  missions: missions.map(held),
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: new Map(),
});

const bravo = (() => {
  const t = team("Bravo", "vapaa", ["b-1"]);
  return { ...t, data: { ...dataOf(t), yksikko: { id: "1j-2", path: "2R/1J" } } };
})();
const ctxOf = (missions: UavopsMission[], teams = [bravo]): CopyContext =>
  contextOf(readOf(missions), SETUP, teams);

describe("the copy of an ended mission", () => {
  test("Done is Raportoitu with the result, the comment and the finds, and every mapped fact", () => {
    const m = mission(7, {
      team: "1j-2",
      target: "mark-1",
      result: "dest",
      source: "rep",
      comment: "Kaksi ajoneuvoa",
      finds: 2,
      requester: "FOO 2",
      requestId: "r1",
      changedBy: "B-2",
    });
    const copy = copyOf(m, ctxOf([m]), NOW);
    expect(copy).toEqual({
      header: "Bunkkeri",
      type: "form-flight-task",
      eventTime: new Date(m.start * 1000).toISOString(),
      locationPoint: { lat: 60.1699, lng: 24.9384 },
      inputSource: "UAVOps",
      data: {
        tila: "Raportoitu",
        alkaa: new Date(m.start * 1000).toISOString(),
        paattyy: new Date(m.end * 1000).toISOString(),
        tehtavatyyppi: "Vaikuttaminen",
        prioriteetti: "kiireellinen",
        kohde: "35VLG 85611 72118",
        tiimi: { eventId: bravo.eventId, label: "Bravo" },
        paattyi: new Date(m.modified * 1000).toISOString(),
        tulos: "Tuhottu",
        havainnot: "Kaksi ajoneuvoa\nMerkintöjä: 2",
        historia: [
          { tila: "Raportoitu", by: "B-2", at: new Date(m.modified * 1000).toISOString() },
        ],
        lahde: "UAVOps",
        tak: {
          uid: m.uid,
          cotType: "b-m-r",
          observedAt: new Date(m.modified * 1000).toISOString(),
        },
        uavops: {
          numero: 7,
          tila: "done",
          mod: m.modified,
          kopioitu: new Date(NOW).toISOString(),
          by: "B-2",
          tilaaja: "FOO 2",
          yksikko: { id: "1j-2", path: "2R/1J" },
          pyynto: "r1",
          tulos: "dest",
          lahde: "rep",
        },
      },
    });
    expect(isUavopsCopy({ type: copy.type, data: copy.data })).toBe(true);
  });

  test("Aborted is Peruttu with the reason; Cancelled is Peruttu; neither has a result", () => {
    const aborted = copyOf(mission(1, { state: "abort", reason: "wx" }), ctxOf([]), NOW);
    expect(aborted.data).toMatchObject({ tila: "Peruttu", peruutus_syy: "Keskeytetty: sää" });
    expect(aborted.data).not.toHaveProperty("tulos");
    expect(aborted.data.uavops).toMatchObject({ tila: "abort", syy: "wx" });
    const cancelled = copyOf(mission(2, { state: "cancel", priority: "low" }), ctxOf([]), NOW);
    expect(cancelled.data).toMatchObject({
      tila: "Peruttu",
      peruutus_syy: "Peruttu UAVOpsissa",
      prioriteetti: "normaali",
    });
  });

  test("Done with no result is Valmis; with no mark it is named by kind and number and has no target", () => {
    const copy = copyOf(mission(3, { kind: "recon" }), ctxOf([]), NOW);
    expect(copy.header).toBe("Tiedustelu 3");
    expect(copy.data).toMatchObject({ tulos: "Valmis", tehtavatyyppi: "Tiedustelu" });
    expect(copy).not.toHaveProperty("locationPoint");
    expect(copy.data).not.toHaveProperty("kohde");
    expect(copy.data).not.toHaveProperty("havainnot");
    // The last writer is unknown: UAVOps stands in.
    expect(copy.data.historia).toEqual([expect.objectContaining({ by: "UAVOps" })]);
  });

  test("the BattleLog team is named only when exactly one team has the mission's unit", () => {
    const m = mission(4, { team: "1j-2" });
    const twin = { ...bravo, eventId: "other", header: "Bravo 2" };
    expect(copyOf(m, ctxOf([m], [bravo, twin]), NOW).data).not.toHaveProperty("tiimi");
    expect(copyOf(m, ctxOf([m], []), NOW).data).not.toHaveProperty("tiimi");
    // The unit's path is kept either way.
    expect(copyOf(m, ctxOf([m], []), NOW).data.uavops).toMatchObject({
      yksikko: { id: "1j-2", path: "2R/1J" },
    });
  });
});

/** BattleLog's events API in memory: latest versions, `baseId` checked as the server checks it. */
const server = () => {
  const versions: EventResponse[] = [];
  let seq = 0;
  const id = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, "0")}`;
  const latest = (): EventResponse[] => {
    const byEvent = new Map<string, EventResponse>();
    for (const v of versions) byEvent.set(v.eventId, v);
    return [...byEvent.values()];
  };
  const writes: string[] = [];
  const storeFor = (
    me: string,
    hooks: { beforeRead?: () => Promise<void> } = {},
  ): ArchiveStore => ({
    copies: async () => latest().filter((e) => dataOf(e).lahde === "UAVOps"),
    linkedTo: async (uid) => {
      await hooks.beforeRead?.();
      return latest().filter((e) => copiedUid(e) === uid);
    },
    create: async (copy: NewCopy) => {
      const eventId = id();
      writes.push(`${me} create`);
      versions.push(
        row({
          id: eventId,
          eventId,
          createdBy: me,
          header: copy.header,
          type: copy.type,
          eventTime: copy.eventTime,
          inputSource: copy.inputSource,
          data: copy.data,
        }),
      );
      return true;
    },
    patch: async (eventId, baseId, patch) => {
      const head = latest().find((e) => e.eventId === eventId);
      if (!head) return "failed";
      if (head.id !== baseId) return "conflict";
      writes.push(`${me} patch`);
      versions.push({ ...head, ...patch, id: id(), updatedBy: me } as EventResponse);
      return "ok";
    },
  });
  return { latest, writes, storeFor, versions };
};

const live = (events: EventResponse[]) => events.filter((e) => !isDeleted(e));
const clock = (at: number) => () => at;

describe("the archive's passes", () => {
  const done = mission(1, { result: "hit" });
  const flying = mission(2, { state: "exe" });
  const ctx = ctxOf([done, flying]);

  test("a pass makes exactly one copy of each ended mission, and none of one still flying", async () => {
    const s = server();
    expect(await archivePass(s.storeFor("TOC-1"), [done, flying], ctx, "TOC-1", clock(NOW))).toBe(
      true,
    );
    expect(s.latest().map(copiedUid)).toEqual([done.uid]);
    expect(s.latest()[0]).toMatchObject({ createdBy: "TOC-1", header: "Vaikuttaminen 1" });
  });

  test("running again does nothing", async () => {
    const s = server();
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW));
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW + 60_000));
    await archivePass(s.storeFor("HQ-1"), [done], ctx, "HQ-1", clock(NOW + 90_000));
    expect(s.writes).toEqual(["TOC-1 create"]);
  });

  test("a copy the pass's list missed is still found by its uid: no second copy", async () => {
    const s = server();
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW));
    const missing = { ...s.storeFor("HQ-1"), copies: async () => [] };
    expect(await archivePass(missing, [done], ctx, "HQ-1", clock(NOW + 1))).toBe(true);
    expect(s.writes).toEqual(["TOC-1 create"]);
  });

  test("two browsers racing both make a copy; the newer one deletes its own, the oldest stays", async () => {
    const s = server();
    // Both read "no copy" before either writes.
    let waiting: (() => void)[] = [];
    const gate = () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length === 2) {
          waiting.forEach((r) => r());
          waiting = [];
        }
      });
    // Each browser's first read of the mission's records waits for the other's.
    const firstRead = () => {
      let read = false;
      return async () => {
        if (read) return;
        read = true;
        await gate();
      };
    };
    const a = s.storeFor("TOC-1", { beforeRead: firstRead() });
    const b = s.storeFor("HQ-1", { beforeRead: firstRead() });
    const passes = Promise.all([
      archivePass(a, [done], ctx, "TOC-1", clock(NOW)),
      archivePass(b, [done], ctx, "HQ-1", clock(NOW + 5)),
    ]);
    expect(await passes).toEqual([true, true]);
    expect(s.writes.filter((w) => w.endsWith("create"))).toEqual(["TOC-1 create", "HQ-1 create"]);
    const left = live(s.latest());
    expect(left).toHaveLength(1);
    expect(left[0]?.createdBy).toBe("TOC-1");
    const gone = s.latest().find(isDeleted);
    expect(gone?.createdBy).toBe("HQ-1");
    expect(dataOf(gone!).poistettu).toMatchObject({ by: "HQ-1", syy: DUPLICATE });
  });

  test("another browser's newer duplicate is left for it to delete; readers show only the oldest", () => {
    const older = row({ ...copyRow(done, "TOC-1", NOW) });
    const newer = row({ ...copyRow(done, "HQ-1", NOW + 5) });
    expect(archiveSteps(done, [older, newer], ctx, "TOC-1", NOW)).toEqual([]);
    expect(archiveSteps(done, [older, newer], ctx, "HQ-1", NOW)).toEqual([
      expect.objectContaining({ kind: "delete", eventId: newer.eventId }),
    ]);
    const other = row({ type: "form-flight-task", data: { tila: "Raportoitu" } });
    expect(oneCopyEach([newer, other, older])).toEqual([other, older]);
    // The same age: the lower event id is the older, in every browser.
    const twin = row({ ...copyRow(done, "HQ-1", NOW) });
    expect(oneCopyEach([twin, older])).toEqual([older]);
  });

  test("a newer version of the ended mission makes a new version of the same copy", async () => {
    const s = server();
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW));
    const [copy] = s.latest();
    const changed = {
      ...done,
      state: "abort" as const,
      reason: "eq" as const,
      modified: done.modified + 60,
    };
    await archivePass(s.storeFor("HQ-1"), [changed], ctx, "HQ-1", clock(NOW + 60_000));
    const [after] = s.latest();
    expect(s.latest()).toHaveLength(1);
    expect(after?.eventId).toBe(copy?.eventId);
    expect(after?.data).toMatchObject({
      tila: "Peruttu",
      peruutus_syy: "Keskeytetty: kalusto",
      uavops: { tila: "abort", kopioitu: new Date(NOW).toISOString() },
    });
    // Done's result does not outlive the change; the history keeps both endings.
    expect(after?.data).not.toHaveProperty("tulos");
    expect(
      (after?.data as { historia: unknown[] }).historia.map((h) => (h as { tila: string }).tila),
    ).toEqual(["Raportoitu", "Peruttu"]);
  });

  test("a reopened mission deletes its copy while it flies; ending again brings the same copy back", async () => {
    const s = server();
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW));
    const back = { ...done, state: "exe" as const, modified: done.modified + 60 };
    await archivePass(s.storeFor("TOC-1"), [back], ctx, "TOC-1", clock(NOW + 1));
    expect(live(s.latest())).toEqual([]);
    expect(dataOf(s.latest()[0]!).poistettu).toMatchObject({ syy: REOPENED });
    const again = { ...done, modified: done.modified + 120 };
    await archivePass(s.storeFor("HQ-1"), [again], ctx, "HQ-1", clock(NOW + 2));
    expect(s.latest()).toHaveLength(1);
    expect(live(s.latest())).toHaveLength(1);
    expect(s.writes).toEqual(["TOC-1 create", "TOC-1 patch", "HQ-1 patch"]);
  });

  test("a 409 is read again and planned once more", async () => {
    const s = server();
    await archivePass(s.storeFor("TOC-1"), [done], ctx, "TOC-1", clock(NOW));
    const changed = { ...done, result: "miss" as const, modified: done.modified + 60 };
    const store = s.storeFor("HQ-1");
    let raced = false;
    const racing: ArchiveStore = {
      ...store,
      patch: async (eventId, baseId, patch) => {
        if (!raced) {
          raced = true;
          // Someone else saves a version first (an acknowledgement, say).
          await s
            .storeFor("X")
            .patch(eventId, baseId, { data: { ...dataOf(s.latest()[0]!), x: 1 } });
        }
        return store.patch(eventId, baseId, patch);
      },
    };
    expect(await archivePass(racing, [changed], ctx, "HQ-1", clock(NOW + 1))).toBe(true);
    expect(s.latest()[0]?.data).toMatchObject({ tulos: "Ohi", x: 1 });
  });

  test("a read that does not yet show the copy just made makes no second one", async () => {
    const s = server();
    const lagging = { ...s.storeFor("TOC-1"), linkedTo: async () => [] };
    await archivePass(lagging, [done], ctx, "TOC-1", clock(NOW));
    expect(s.writes).toEqual(["TOC-1 create"]);
  });

  test("a failed write says so, for the next reading to try again", async () => {
    const s = server();
    const failing = { ...s.storeFor("TOC-1"), create: async () => false };
    expect(await archivePass(failing, [done], ctx, "TOC-1", clock(NOW))).toBe(false);
  });
});

/** A copy as `who`'s browser made it at `at`. */
const copyRow = (m: UavopsMission, who: string, at: number): Partial<EventResponse> => {
  const copy = copyOf(m, ctxOf([m]), at);
  return { type: copy.type, header: copy.header, createdBy: who, data: copy.data };
};

test("latestMissions keeps each mission's newest copy, and none ahead of the clock", () => {
  const a = mission(1, { modified: NOW_S - 60 });
  const a2 = { ...a, state: "abort" as const, modified: NOW_S - 30 };
  const ahead = mission(2, { modified: NOW_S + 2 * HOUR });
  expect(latestMissions(readOf([a2, a, ahead]), NOW)).toEqual([a2]);
});
