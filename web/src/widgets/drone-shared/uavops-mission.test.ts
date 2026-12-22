// @vitest-environment happy-dom
// Fixtures come from the plugin's own sources and tests: UAVOps `TransitionsTest`, `UavopsDetailTest`, `FiresStatusTest`,
// `ReportTest`, `SortieTest`, `Planner.kt`, `MissionWriter.kt`, `values-fi/strings*.xml`, and the drone desk's fixture of
// `formats.md` 19.7. What is built is read back with the drone desk's readers, which check the items as the phones do.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test, vi } from "vitest";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { readOdmain } from "../drone-desk/wire/odmain.ts";
import { type MissionKind, readUavops, type UavopsMission } from "../drone-desk/wire/uavops.ts";
import {
  type Asker,
  distanceM,
  firesOf,
  firesSteps,
  freshMissionUid,
  legalAfter,
  newMissionEvent,
  nextNumber,
  planOf,
  readsAsMission,
  reportTiles,
  startPoint,
  stepEvent,
  stepWrites,
  takeWrites,
  type Taking,
  teamMay,
  teamNext,
  windowOf,
} from "./uavops-mission.ts";
import { answerUid, sendWrites } from "./uavops-write.ts";

const NOW = Date.parse("2026-10-28T04:22:00Z");
const NOW_S = NOW / 1000;
const SENDER = { uid: "BattleLog-KOIRA21", callsign: "KOIRA21-BL" };
const FEEDS = { uav: "UAV", fires: "FIRES" };
const UNIT = { id: "k-j1-r1", path: "2R/1J" };
const MARK = "ODMAIN.4f2a-11:x_y";
const TAKING: Taking = {
  id: "r.12_a",
  kind: "strike",
  priority: "high",
  requester: "KILO-4",
  target: MARK,
  markPoint: { lat: 60.1699, lon: 24.9384 },
};
const ASKER: Asker = {
  id: "r.12_a",
  point: { lat: 60.17, lon: 24.94 },
  markName: "Bunker",
  answers: [],
};
const UID = `uavops.${"a".repeat(32)}`;

const fresh = (
  kind: MissionKind = "strike",
  over: Partial<Parameters<typeof newMissionEvent>[0]> = {},
) =>
  newMissionEvent({
    request: { ...TAKING, kind },
    unit: UNIT,
    uid: UID,
    number: 7,
    start: NOW_S - 60,
    end: NOW_S + 3540,
    from: { lat: 60.165, lon: 24.93 },
    sender: SENDER,
    now: NOW,
    ...over,
  });

const mission = async (event: CotEvent): Promise<UavopsMission> => {
  const item = await readUavops(event);
  if (item?.k !== "mis") throw new Error("not a mission");
  return item;
};

describe("transitions (TransitionsTest, Actor.TEAM)", () => {
  test("the team accepts or aborts a planned mission, takes off or aborts an accepted one", () => {
    expect(teamNext("strike", "plan")).toEqual(["acc", "abort"]);
    expect(teamNext("strike", "acc")).toEqual(["exe", "abort"]);
  });

  test("any flight ends Landed, Lost or Aborted, a strike also Expended", () => {
    expect(teamNext("strike", "exe")).toEqual(["exp", "lnd", "lost", "abort"]);
    expect(teamNext("recon", "exe")).toEqual(["lnd", "lost", "abort"]);
    expect(teamNext("other", "exe")).toEqual(["lnd", "lost", "abort"]);
    expect(teamMay("recon", "exe", "exp")).toBe(false);
  });

  test("an ending is reported or taken back to flying; Done, Aborted and Cancelled are final", () => {
    for (const from of ["exp", "lnd", "lost"] as const)
      expect(teamNext("strike", from)).toEqual(["exe", "done"]);
    for (const from of ["done", "abort", "cancel"] as const)
      expect(teamNext("strike", from)).toEqual([]);
  });

  test("a report offers the plugin's tiles by kind (Report.tiles)", () => {
    expect(reportTiles("recon")).toEqual(["full", "part", "nil"]);
    expect(reportTiles("strike")).toEqual(["dest", "hit", "miss", "nil"]);
    expect(reportTiles("other")).toEqual(["dest", "hit", "miss", "nil"]);
  });
});

describe("a new mission (Planner.plan, MissionWriter.write)", () => {
  test("is an Accepted flying route that the phones' decoder takes", async () => {
    const event = fresh();
    expect(event).toMatchObject({
      uid: UID,
      type: "b-m-r",
      how: "h-e",
      time: NOW,
      stale: NOW + 86_400_000,
    });
    expect(await readsAsMission(event)).toEqual({
      k: "mis",
      uid: UID,
      name: "Strike 7",
      points: [
        { name: "Lähtö", lat: 60.165, lon: 24.93 },
        { name: "Maali", lat: 60.1699, lon: 24.9384 },
      ],
      note: undefined,
      number: 7,
      kind: "strike",
      state: "acc",
      start: NOW_S - 60,
      end: NOW_S + 3540,
      modified: NOW_S,
      priority: "high",
      team: "k-j1-r1",
      target: MARK,
      requestId: "r.12_a",
      requester: "KILO-4",
      changedBy: "KOIRA21-BL",
      altitude: undefined,
      drone: undefined,
      corridor: undefined,
      range: undefined,
      loiter: undefined,
      track: undefined,
      weather: undefined,
      result: undefined,
      source: undefined,
      observer: undefined,
      finds: undefined,
      comment: undefined,
      reason: undefined,
    });
    expect(event.detail).toContain(
      '<link_attr planningmethod="Infil" color="-5287202" method="Flying"',
    );
    expect(event.detail).toContain(
      "<remarks>280422ZOCT26\nAccepted, 2R/1J, 0621 to 0721\n</remarks>",
    );
    expect(event.detail).toContain(
      '<link uid="BattleLog-KOIRA21" relation="p-p" type="a-f-G-U-C" parent_callsign="KOIRA21-BL"',
    );
  });

  test("a recon comes back to Start, the target an unnamed point between", async () => {
    const event = fresh("recon");
    expect((await mission(event)).points.map((p) => p.name)).toEqual(["Lähtö", "Lähtö"]);
    expect(event.detail.match(/type="b-m-p-c"/g)).toHaveLength(1);
    expect(event.detail).toContain(`uid="${UID}.p2" callsign="Lähtö"`);
  });

  test("a request without an asker's callsign writes no req", async () => {
    const event = fresh("strike", { request: { ...TAKING, requester: undefined } });
    expect(event.detail).not.toContain("req=");
    expect((await mission(event)).requester).toBeUndefined();
  });

  test("its uid, number and window keep the decoder's limits", () => {
    expect(freshMissionUid("3B9D2F0E-8C7A-41D6-B5E4-F3A2C1D0E9F8")).toBe(
      "uavops.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f8",
    );
    expect(freshMissionUid()).toMatch(/^uavops\.[0-9a-f]{32}$/);
    expect(nextNumber(0)).toBe(1);
    expect(nextNumber(7)).toBe(8);
    expect(nextNumber(999)).toBe(999);
    // From the whole minute to a whole five minutes; never longer than a day.
    expect(windowOf(NOW_S + 17, 60)).toEqual({ start: NOW_S, end: NOW_S + 3780 });
    expect(windowOf(NOW_S, 5000)).toEqual({ start: NOW_S, end: NOW_S + 86_400 });
  });

  test("Start is 300 to 1000 m from the target, and none when no draw is clear of it", () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 50; i++) {
      const at = startPoint(TAKING.markPoint, random);
      expect(at).toBeDefined();
      const d = distanceM(at!, TAKING.markPoint);
      expect(d).toBeGreaterThanOrEqual(300);
      expect(d).toBeLessThanOrEqual(1000.001);
    }
    expect(startPoint(TAKING.markPoint, () => 0)).toBeUndefined();
    expect(planOf(TAKING, UNIT, 60, 3, NOW, () => 0)).toBe("Lähtöpistettä ei löytynyt.");
    expect(planOf(TAKING, UNIT, 60, 3, NOW, () => 0.5, "0".repeat(32))).toMatchObject({
      uid: `uavops.${"0".repeat(32)}`,
      number: 4,
      start: NOW_S,
      end: NOW_S + 3780,
    });
  });

  test("taking writes the mission, then the asker's Accepted with the plan (FiresStatus.mission(null, …))", async () => {
    const plan = planOf(TAKING, UNIT, 60, 6, NOW, () => 0.5);
    if (typeof plan === "string") throw new Error(plan);
    const writes = await takeWrites(plan, ASKER, SENDER, FEEDS, NOW);
    if (typeof writes === "string") throw new Error(writes);
    expect(writes.map((w) => w.feed)).toEqual(["UAV", "FIRES"]);
    expect((await mission(writes[0]!.event)).state).toBe("acc");
    const answer = readOdmain(writes[1]!.event);
    expect(answer).toMatchObject({
      k: "ans",
      uid: await answerUid("r.12_a", SENDER.uid),
      id: "r.12_a",
      state: "acc",
      line: "Suunniteltu: Isku 7, 0622 ja 0725 välillä",
      label: "Drones",
      name: "Drones: Bunker Accepted",
    });
  });

  test("taking after this device's Received still answers Accepted; after its Done nothing", async () => {
    const plan = planOf(TAKING, UNIT, 60, 0, NOW, () => 0.5);
    if (typeof plan === "string") throw new Error(plan);
    const own = await answerUid("r.12_a", SENDER.uid);
    const after = async (state: "rcv" | "don") => {
      const writes = await takeWrites(
        plan,
        { ...ASKER, answers: [{ uid: own, state }] },
        SENDER,
        FEEDS,
        NOW,
      );
      return typeof writes === "string" ? writes : writes.map((w) => w.feed);
    };
    expect(await after("rcv")).toEqual(["UAV", "FIRES"]);
    expect(await after("don")).toEqual(["UAV"]);
  });
});

// The drone desk's fixture of formats.md 19.7, with a band, an attribute version 1 does not know and a comment.
const HELD_MOD = NOW_S - 120;
const held = (st: string, extra = ""): CotEvent => ({
  uid: "uavops.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f8",
  type: "b-m-r",
  how: "h-e",
  time: NOW - 120_000,
  start: NOW - 120_000,
  stale: NOW + 3_600_000,
  lat: 0,
  lon: 0,
  hae: 9_999_999,
  ce: 9_999_999,
  le: 9_999_999,
  detail: [
    `<contact callsign="Strike 7 Executing"/>`,
    `<link type="b-m-p-w" relation="c" uid="u.p0" callsign="Start" point="60.150000,24.900000"/>`,
    `<link type="b-m-p-w" relation="c" uid="u.p2" callsign="Target" point="60.169900,24.938400"/>`,
    `<link_attr method="Flying" prefix="WP" color="-1" stroke="5"/>`,
    `<remarks>280641OCT26\nExecuting, 2R/1J, FPV7 fiber, 3 m, 0640 to 0740\nOma huomio</remarks>`,
    `<__uavops v="1" k="mis" n="7" kind="strike" st="${st}" pri="high" team="k-j1-r1" t0="${NOW_S - 600}" t1="${NOW_S + 3000}" eq="fpv7_fiber" band="5.8" cor="uavops.cor.${"b".repeat(32)}" rng="8.0" tgt="${MARK}" wx="go" lnk="r.12_a" req="KILO-4" by="KOIRA11" zz="kept" mod="${HELD_MOD}"${extra}/>`,
    `<__video uid="x.video" url="rtmps://mtx.example.org:1936/live/uas/KOIRA11"/>`,
    `<creator uid="ANDROID-9f8e7d6c5b4a" type="a-f-G-U-C" callsign="KOIRA11" time="2026-10-28T04:20:00Z"/>`,
    "<archive/>",
  ].join(""),
});

const attributes = (event: CotEvent): Record<string, string> => {
  const doc = new DOMParser().parseFromString(`<d>${event.detail}</d>`, "application/xml");
  const el = Array.from(doc.documentElement.children).find((e) => e.tagName === "__uavops")!;
  return Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value]));
};

describe("a step (Sortie, Report, MissionWriter.update)", () => {
  test("keeps every field the phone wrote and changes only st, mod and by", async () => {
    const before = held("exe");
    const next = stepEvent(before, await mission(before), { to: "lnd" }, SENDER, NOW);
    if (!next) throw new Error("refused");
    expect(attributes(next)).toEqual({
      ...attributes(before),
      st: "lnd",
      mod: String(NOW_S),
      by: "KOIRA21-BL",
    });
    expect(next).toMatchObject({ uid: before.uid, time: NOW, lat: 0, lon: 0 });
    expect(next.detail).toContain('<contact callsign="Strike 7 Landed"/>');
    expect(next.detail).toContain(
      "<remarks>280422ZOCT26\nLanded, 2R/1J, FPV7 fiber, 3 m, 0640 to 0740\n</remarks>",
    );
    for (const kept of [
      "<link_attr",
      'callsign="Start"',
      'callsign="Target"',
      "<creator",
      "<archive/>",
    ])
      expect(next.detail).toContain(kept);
    // Stamp.reuse: a peer's stream goes.
    expect(next.detail).not.toContain("__video");
    expect(await readsAsMission(next)).toMatchObject({
      state: "lnd",
      drone: "fpv7_fiber",
      weather: "go",
    });
  });

  test("its mod is now, or one past a held copy that is ahead", async () => {
    const ahead = {
      ...held("exe"),
      detail: held("exe").detail.replace(`mod="${HELD_MOD}"`, `mod="${NOW_S + 30}"`),
    };
    const next = stepEvent(ahead, await mission(ahead), { to: "lnd" }, SENDER, NOW);
    expect(attributes(next!).mod).toBe(String(NOW_S + 31));
  });

  test("Done carries the tile, Reported and the comment; with none the held comment goes", async () => {
    const landed = held("lnd", ' cmt="vanha"');
    const m = await mission(landed);
    const done = stepEvent(
      landed,
      m,
      { to: "done", result: "hit", comment: "  Osui  " },
      SENDER,
      NOW,
    );
    expect(attributes(done!)).toMatchObject({ st: "done", res: "hit", src: "rep", cmt: "Osui" });
    const bare = stepEvent(landed, m, { to: "done", result: "nil", comment: " " }, SENDER, NOW);
    expect(attributes(bare!)).not.toHaveProperty("cmt");
    expect(stepEvent(landed, m, { to: "done" }, SENDER, NOW)).toBeUndefined();
  });

  test("Back to flying drops the ending's result, source and observer", async () => {
    const lost = held("lost", ' res="amiss" src="obs" cby="RECON-2"');
    const back = stepEvent(lost, await mission(lost), { to: "exe" }, SENDER, NOW);
    const a = attributes(back!);
    expect(a.st).toBe("exe");
    for (const gone of ["res", "src", "cby"]) expect(a).not.toHaveProperty(gone);
    expect(back!.detail).toContain('<contact callsign="Strike 7 Executing"/>');
  });

  test("Abort carries its reason", async () => {
    const acc = held("acc");
    const aborted = stepEvent(acc, await mission(acc), { to: "abort", reason: "wx" }, SENDER, NOW);
    expect(attributes(aborted!)).toMatchObject({ st: "abort", reason: "wx" });
    expect(stepEvent(acc, await mission(acc), { to: "abort" }, SENDER, NOW)).toBeUndefined();
  });

  test("a step the plugin refuses the team is not written", async () => {
    const recon = {
      ...held("exe"),
      detail: held("exe").detail.replace('kind="strike"', 'kind="recon"'),
    };
    expect(stepEvent(recon, await mission(recon), { to: "exp" }, SENDER, NOW)).toBeUndefined();
    const done = held("done", ' res="hit" src="rep"');
    expect(stepEvent(done, await mission(done), { to: "exe" }, SENDER, NOW)).toBeUndefined();
    const acc = held("acc");
    expect(stepEvent(acc, await mission(acc), { to: "lnd" }, SENDER, NOW)).toBeUndefined();
    const writes = await stepWrites(
      acc,
      await mission(acc),
      { to: "done", result: "hit" },
      ASKER,
      SENDER,
      FEEDS,
      NOW,
    );
    expect(writes).toBe("UAVOps ei salli tätä vaihetta.");
  });
});

describe("the asker's answers (FiresStatus, FiresReporter)", () => {
  const told = (
    state: Parameters<typeof firesOf>[1]["state"],
    result?: "hit" | "dest" | "full",
  ) => ({
    kind: "strike" as const,
    number: 7,
    start: NOW_S,
    end: NOW_S + 3600,
    state,
    result,
  });

  test("a new mission tells Planned with its name and window; accepting a planned one tells nothing", () => {
    expect(firesOf(undefined, told("acc"))).toEqual({
      state: "acc",
      line: "Suunniteltu: Isku 7, 0622 ja 0722 välillä",
    });
    expect(firesOf("plan", told("acc"))).toBeUndefined();
    expect(firesOf("acc", told("acc"))).toBeUndefined();
  });

  test("the sortie's steps are Accepted steps in a Finnish phone's words", () => {
    expect(firesOf("acc", told("exe"))).toEqual({ state: "acc", line: "Noussut" });
    expect(firesOf("exe", told("lnd"))?.line).toBe("Laskeutunut");
    expect(firesOf("exe", told("exp"))?.line).toBe("Käytetty");
    expect(firesOf("exe", told("lost"))?.line).toBe("Menetetty");
    expect(firesOf("lnd", told("exe"))?.line).toBe("Noussut");
    expect(firesOf("acc", told("abort"))).toEqual({
      state: "acc",
      line: "Keskeytetty, avoinna taas",
    });
    expect(firesOf("plan", told("abort"))?.line).toBe("Keskeytetty, avoinna taas");
    expect(firesOf(undefined, told("abort"))).toBeUndefined();
  });

  test("Done says the result's word", () => {
    expect(firesOf("lnd", told("done", "hit"))).toEqual({ state: "don", line: "Osuma" });
    expect(firesOf("lnd", told("done", "dest"))?.line).toBe("Tuhottu");
    expect(firesOf("lnd", told("done", "full"))?.line).toBe("Tehty kokonaan");
    expect(firesOf("lnd", told("done"))?.line).toBe("Valmis");
  });

  test("only a legal next state goes (Sent.legal)", () => {
    const legal = {
      none: ["rcv", "acc", "rej"],
      rcv: ["acc", "rej"],
      acc: ["acc", "don"],
      rej: [],
      don: [],
    } as const;
    for (const [from, to] of Object.entries(legal))
      for (const s of ["rcv", "acc", "rej", "don"] as const)
        expect(legalAfter(from === "none" ? undefined : (from as "rcv"), s), `${from} ${s}`).toBe(
          (to as readonly string[]).includes(s),
        );
  });

  test("Done after nothing this device sent first sends the step of the state left", () => {
    expect(firesSteps("lnd", told("done", "hit"), undefined)).toEqual([
      { state: "acc", line: "Laskeutunut" },
      { state: "don", line: "Osuma" },
    ]);
    expect(firesSteps("lnd", told("done", "hit"), "acc")).toEqual([
      { state: "don", line: "Osuma" },
    ]);
    expect(firesSteps("lnd", told("done", "hit"), "rcv")).toEqual([]);
    expect(firesSteps("exe", told("lnd"), "don")).toEqual([]);
  });

  test("a step's writes: the mission, then its answers, the second after ODMain's gap", async () => {
    const landed = held("lnd");
    const writes = await stepWrites(
      landed,
      await mission(landed),
      { to: "done", result: "dest" },
      ASKER,
      SENDER,
      FEEDS,
      NOW,
    );
    if (typeof writes === "string") throw new Error(writes);
    expect(writes.map((w) => [w.feed, w.pauseMs])).toEqual([
      ["UAV", undefined],
      ["FIRES", undefined],
      ["FIRES", 1500],
    ]);
    expect(writes.slice(1).map((w) => readOdmain(w.event))).toMatchObject([
      { state: "acc", line: "Laskeutunut", name: "Drones: Bunker Accepted" },
      { state: "don", line: "Tuhottu", name: "Drones: Bunker Done" },
    ]);
    // Without the request on the feed nothing is told.
    const alone = await stepWrites(
      landed,
      await mission(landed),
      { to: "done", result: "dest" },
      undefined,
      SENDER,
      FEEDS,
      NOW,
    );
    expect(typeof alone !== "string" && alone.map((w) => w.feed)).toEqual(["UAV"]);
  });

  test("the pause is waited before the write that has it", async () => {
    const wait = vi.fn(async () => {});
    const order: string[] = [];
    const event = held("lnd");
    await sendWrites(
      [
        { event, feed: "UAV" },
        { event, feed: "FIRES", pauseMs: 1500 },
      ],
      {
        publish: async () => (order.push("publish"), true),
        addItem: async () => {},
        refresh: async () => {},
        wait: async (ms) => (order.push(`wait ${ms}`), wait()),
      },
    );
    expect(order).toEqual(["publish", "wait 1500", "publish"]);
  });
});
