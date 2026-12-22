// @vitest-environment happy-dom
// The team's inbox follows UAVOps `Inboxes.of` for `Role.TEAM` (`InboxesTest`): what routes to its unit, to every team,
// or to its unit as the asker's pick; and `Missions.list` MINE_ACTIVE for its missions.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { TakItem } from "../../tak/cot.ts";
import { type Held, pickValues, type Read, readFeeds } from "../drone-desk/board/read.ts";
import type { DeskSetup } from "../drone-desk/board/setup.ts";
import type { OdmainAnswer, OdmainMark, OdmainRequest } from "../drone-desk/wire/odmain.ts";
import type { UavopsAssignment, UavopsMission, UavopsQuota } from "../drone-desk/wire/uavops.ts";
import { takTasks } from "./uavops.ts";
import { newMissionEvent } from "./uavops-mission.ts";
import { teamWork, unitPath } from "./uavops-team.ts";

const NOW = Date.parse("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;
const MIN = 60;
const HOUR = 3600;
const UNIT = "k-j1-r1";
const OTHER = "k-j1-r2";

const ask = (id: string, over: Partial<OdmainRequest> = {}): OdmainRequest => ({
  k: "req",
  uid: `odmain-req-${id}`,
  id,
  topic: "fires",
  target: `mark-${id}`,
  area: false,
  provider: "fi.opendefence.atak.uavops",
  askedAt: NOW_S - 10 * MIN,
  point: { lat: 60.17, lon: 24.94 },
  author: { callsign: "KILO-4" },
  ...over,
});
const mark = (id: string): OdmainMark => ({
  k: "obs",
  uid: `mark-${id}`,
  name: `Kohde ${id}`,
  point: { lat: 60.1699, lon: 24.9384 },
});
const mission = (n: number, over: Partial<UavopsMission> = {}): UavopsMission => ({
  k: "mis",
  uid: `uavops.${n.toString(16).padStart(32, "0")}`,
  points: [],
  number: n,
  kind: "strike",
  state: "acc",
  start: NOW_S,
  end: NOW_S + HOUR,
  modified: NOW_S - MIN,
  priority: "normal",
  team: UNIT,
  ...over,
});
const assignment = (requestId: string, to: string, modified = NOW_S - MIN): UavopsAssignment => ({
  k: "asg",
  uid: `uavops.asg.${requestId}`,
  requestId,
  to,
  by: "HQ-1",
  modified,
});
const quota = (on: string): UavopsQuota => ({
  k: "quo",
  uid: `uavops.quo.${on}`,
  to: "KILO-4",
  on,
  perDay: 5,
  start: NOW_S - HOUR,
  end: NOW_S + HOUR,
  by: "HQ-1",
  modified: NOW_S - HOUR,
});

const held = <T>(item: T, type = "b-m-p-s-m"): Held<T> => ({ item, time: NOW, type });

type Parts = {
  requests?: OdmainRequest[];
  missions?: UavopsMission[];
  marks?: OdmainMark[];
  markType?: string;
  answers?: OdmainAnswer[];
  assignments?: UavopsAssignment[];
  quotas?: UavopsQuota[];
  picks?: ReadonlyMap<string, string>;
};
const readOf = (p: Parts): Read => ({
  requests: (p.requests ?? []).map((r) => held(r)),
  answers: (p.answers ?? []).map((a) => held(a)),
  marks: (p.marks ?? []).map((m) => held(m, p.markType ?? "a-h-G")),
  missions: (p.missions ?? []).map((m) => held(m, "b-m-r")),
  corridors: [],
  quotas: (p.quotas ?? []).map((q) => held(q)),
  assignments: (p.assignments ?? []).map((a) => held(a)),
  declines: [],
  picks: p.picks ?? new Map(),
});

const setup = (quotas: boolean): DeskSetup => ({
  kind: "ready",
  path: (id) => ({ [UNIT]: "2R/1J", [OTHER]: "3R/1J" })[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas,
});

const requestIds = (p: Parts, quotas = false, value?: string) =>
  teamWork(readOf(p), [], setup(quotas), UNIT, value, NOW).requests.map(
    (r) => r.taking?.id ?? r.uid,
  );

describe("the team's requests (Inboxes.of, Role.TEAM)", () => {
  test("one asked of every team, or assigned to its unit, is listed with what taking it needs", () => {
    const work = teamWork(
      readOf({ requests: [ask("a", { choices: ["strike", "high"] })], marks: [mark("a")] }),
      [],
      setup(false),
      UNIT,
      undefined,
      NOW,
    );
    expect(work.requests).toEqual([
      expect.objectContaining({
        uid: "odmain-req-a",
        title: "Kohde a",
        priority: "Kiireellinen",
        urgent: true,
        asker: "KILO-4",
        taking: {
          id: "a",
          kind: "strike",
          priority: "high",
          requester: "KILO-4",
          target: "mark-a",
          markPoint: { lat: 60.1699, lon: 24.9384 },
        },
        answering: { id: "a", point: { lat: 60.17, lon: 24.94 }, markName: "Kohde a", answers: [] },
      }),
    ]);
    expect(
      requestIds(
        { requests: [ask("a")], marks: [mark("a")], assignments: [assignment("a", UNIT)] },
        true,
      ),
    ).toEqual(["a"]);
  });

  test("one assigned to another unit, or asked of the HQ, is not the team's", () => {
    expect(
      requestIds({
        requests: [ask("a")],
        marks: [mark("a")],
        assignments: [assignment("a", OTHER)],
      }),
    ).toEqual([]);
    // Quotas on: no pick goes to the HQ.
    expect(requestIds({ requests: [ask("a")], marks: [mark("a")] }, true)).toEqual([]);
    expect(
      requestIds(
        { requests: [ask("a", { choices: ["strike", "normal", "hq"] })], marks: [mark("a")] },
        true,
      ),
    ).toEqual([]);
  });

  test("a quota on its unit routes the request to the team", () => {
    expect(
      requestIds({ requests: [ask("a")], marks: [mark("a")], quotas: [quota(UNIT)] }, true),
    ).toEqual(["a"]);
    expect(
      requestIds({ requests: [ask("a")], marks: [mark("a")], quotas: [quota(OTHER)] }, true),
    ).toEqual([]);
  });

  test("the asker's pick of its unit routes it there, by the unit's pick value", async () => {
    const values = await pickValues([UNIT, OTHER]);
    const mine = values.get(UNIT)!;
    const picked = (unit: string) => [
      ask("a", { choices: ["strike", "normal", values.get(unit)!] }),
    ];
    expect(requestIds({ requests: picked(UNIT), marks: [mark("a")] }, false, mine)).toEqual(["a"]);
    expect(requestIds({ requests: picked(OTHER), marks: [mark("a")] }, false, mine)).toEqual([]);
    // Before the value is made, no pick is the team's.
    expect(requestIds({ requests: picked(UNIT), marks: [mark("a")] }, false, undefined)).toEqual(
      [],
    );
  });

  test("a lapsed, taken or rejected request is not listed", () => {
    expect(
      requestIds({ requests: [ask("a", { askedAt: NOW_S - 2 * HOUR })], marks: [mark("a")] }),
    ).toEqual([]);
    expect(
      requestIds({
        requests: [ask("a")],
        marks: [mark("a")],
        missions: [mission(1, { requestId: "a", team: OTHER })],
      }),
    ).toEqual([]);
    const rej: OdmainAnswer = {
      k: "ans",
      uid: "odmain-ans-a-00000000",
      id: "a",
      state: "rej",
      line: "Hylätty: sää",
      label: "Drones",
    };
    expect(requestIds({ requests: [ask("a")], marks: [mark("a")], answers: [rej] })).toEqual([]);
    // An aborted mission frees it again.
    expect(
      requestIds({
        requests: [ask("a")],
        marks: [mark("a")],
        missions: [mission(1, { requestId: "a", state: "abort" })],
      }),
    ).toEqual(["a"]);
  });

  test("a request may be taken only on a hostile or unknown mark on the feed (Planner.targetFits)", () => {
    expect(requestIds({ requests: [ask("a")] })).toEqual(["odmain-req-a"]);
    expect(requestIds({ requests: [ask("a")], marks: [mark("a")], markType: "a-f-G" })).toEqual([
      "odmain-req-a",
    ]);
    expect(requestIds({ requests: [ask("a")], marks: [mark("a")], markType: "a-u-G" })).toEqual([
      "a",
    ]);
    expect(requestIds({ requests: [ask("a", { area: true })], marks: [mark("a")] })).toEqual([
      "odmain-req-a",
    ]);
  });
});

describe("the team's missions (Missions.list MINE_ACTIVE)", () => {
  test("its unit's missions not final, a week after their window at most, with the copy TAK holds", () => {
    const states = ["plan", "acc", "exe", "exp", "lnd", "lost", "done", "abort", "cancel"] as const;
    const missions = [
      ...states.map((state, i) => mission(i + 1, { state })),
      mission(20, { team: OTHER }),
      mission(21, { end: NOW_S - 8 * 86_400, start: NOW_S - 8 * 86_400 - HOUR }),
      mission(22, { modified: NOW_S + 2 * HOUR }),
    ];
    const event = { uid: missions[1]!.uid } as unknown as TakItem["event"];
    const uav = [{ uid: missions[1]!.uid, event } as TakItem];
    const work = teamWork(readOf({ missions }), uav, setup(false), UNIT, undefined, NOW);
    expect(work.missions.map((m) => m.mission.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(work.missions[1]).toMatchObject({ state: "Hyväksytty", kind: "Vaikuttaminen 2", event });
    expect(work.missions[0]?.event).toBeUndefined();
    // The next number follows the unit's highest on the feed.
    expect(work.highest).toBe(21);
  });

  test("a mission names the request it took while the feed holds it", () => {
    const work = teamWork(
      readOf({
        requests: [ask("a")],
        marks: [mark("a")],
        missions: [mission(1, { requestId: "a", target: "mark-a" })],
      }),
      [],
      setup(false),
      UNIT,
      undefined,
      NOW,
    );
    expect(work.requests).toEqual([]);
    expect(work.missions[0]).toMatchObject({
      title: "Kohde a",
      answering: { id: "a", markName: "Kohde a" },
    });
  });

  test("the unit's path comes from the published ORBAT, else from the team record", () => {
    expect(unitPath(setup(false), { id: UNIT, path: "vanha" })).toBe("2R/1J");
    expect(unitPath(setup(false), { id: "k-x", path: "vanha" })).toBe("vanha");
  });
});

test("a mission BattleLog writes is read back from the feed by the drone desk's readers, as taken", async () => {
  const event = newMissionEvent({
    request: {
      id: "a",
      kind: "strike",
      priority: "normal",
      requester: "KILO-4",
      target: "mark-a",
      markPoint: { lat: 60.1699, lon: 24.9384 },
    },
    unit: { id: UNIT, path: "2R/1J" },
    uid: `uavops.${"c".repeat(32)}`,
    number: 3,
    start: NOW_S,
    end: NOW_S + HOUR,
    from: { lat: 60.165, lon: 24.93 },
    sender: { uid: "BattleLog-B-2", callsign: "B-2-BL" },
    now: NOW,
  });
  const fromFeed = await readFeeds([{ uid: event.uid, event } as TakItem], []);
  expect(fromFeed.missions.map(({ item }) => item)).toMatchObject([
    { uid: event.uid, state: "acc", team: UNIT, requestId: "a", number: 3 },
  ]);
  const read: Read = {
    ...fromFeed,
    ...readOf({ requests: [ask("a")], marks: [mark("a")] }),
    missions: fromFeed.missions,
  };
  // The request is taken: neither the team nor TOC lists it open, and both list the mission.
  const work = teamWork(
    read,
    [{ uid: event.uid, event } as TakItem],
    setup(false),
    UNIT,
    undefined,
    NOW,
  );
  expect(work.requests).toEqual([]);
  expect(work.missions.map((m) => [m.uid, m.state, m.event === event])).toEqual([
    [event.uid, "Hyväksytty", true],
  ]);
  expect(takTasks(read, setup(false), NOW).map((t) => [t.source, t.state, t.team])).toEqual([
    ["mission", "Hyväksytty", "2R/1J"],
  ]);
});
