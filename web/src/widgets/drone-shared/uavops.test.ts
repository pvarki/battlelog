// The zone is fixed: the clock words read the machine's local time.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { Held, Read } from "../drone-desk/board/read.ts";
import { type DeskSetup, NO_SETUP } from "../drone-desk/board/setup.ts";
import type { OdmainAnswer, OdmainMark, OdmainRequest } from "../drone-desk/wire/odmain.ts";
import type {
  MissionState,
  UavopsAssignment,
  UavopsDecline,
  UavopsMission,
  UavopsQuota,
} from "../drone-desk/wire/uavops.ts";
import { takTasks, UNKNOWN_UNIT } from "./uavops.ts";

const NOW = Date.parse("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;
const MIN = 60;
const HOUR = 3600;
const DAY = 86_400;

const ask = (id: string, over: Partial<OdmainRequest> = {}): OdmainRequest => ({
  k: "req",
  uid: `odmain-req-${id}`,
  id,
  topic: "fires",
  target: `mark-${id}`,
  area: false,
  provider: "fi.opendefence.atak.uavops",
  askedAt: NOW_S - 10 * MIN,
  ...over,
});

const mission = (n: number, over: Partial<UavopsMission> = {}): UavopsMission => ({
  k: "mis",
  uid: `uavops.${n.toString(16).padStart(32, "0")}`,
  points: [],
  number: n,
  kind: "recon",
  state: "acc",
  start: NOW_S,
  end: NOW_S + HOUR,
  modified: NOW_S - MIN,
  priority: "normal",
  ...over,
});

const held = <T>(item: T): Held<T> => ({ item, time: NOW, type: "b-m-p-s-m" });

const readOf = (
  requests: OdmainRequest[] = [],
  missions: UavopsMission[] = [],
  marks: OdmainMark[] = [],
): Read => ({
  requests: requests.map(held),
  answers: [],
  marks: marks.map(held),
  missions: missions.map(held),
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: new Map(),
});

const READY: DeskSetup = {
  kind: "ready",
  path: (id) => ({ "1j-2": "2R/1J", "k-1": "1K" })[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

const uids = (read: Read, setup: DeskSetup = NO_SETUP, now = NOW) =>
  takTasks(read, setup, now).map((t) => t.uid);

describe("requests", () => {
  test("an open request addressed to UAVOps is listed with its facts", () => {
    const [r] = takTasks(
      readOf(
        [
          ask("a", {
            choices: ["strike", "high"],
            unit: "k-1",
            author: { deviceUid: "ANDROID-1", callsign: "FOO 1" },
          }),
        ],
        [],
        [{ k: "obs", uid: "mark-a", name: "Panssari", point: { lat: 60.1699, lon: 24.9384 } }],
      ),
      READY,
      NOW,
    );
    expect(r).toMatchObject({
      uid: "odmain-req-a",
      source: "request",
      title: "Panssari",
      kind: "Vaikuttaminen",
      priority: "Kiireellinen",
      urgent: true,
      state: "Pyyntö",
      asker: "FOO 1",
      askerUnit: "1K",
      askedAt: (NOW_S - 10 * MIN) * 1000,
      end: (NOW_S - 10 * MIN + 2 * HOUR) * 1000,
    });
    expect(r?.target).toMatch(/^35VLG \d{5} \d{5}$/);
  });

  test("a request without a mark is named by its kind, and its point is its target", () => {
    const [r] = takTasks(
      readOf([ask("a", { area: true, point: { lat: 60.1699, lon: 24.9384 } })]),
      NO_SETUP,
      NOW,
    );
    expect(r?.title).toBe("Tiedustelu");
    expect(r?.target).toMatch(/^35VLG/);
    expect(r?.askerUnit).toBeUndefined();
  });

  test("a request asked of another plugin is not listed", () => {
    expect(uids(readOf([ask("a", { provider: "fi.opendefence.atak.mortar" })]))).toEqual([]);
  });

  test("a request lapses two hours after it was asked", () => {
    const read = readOf([
      ask("old", { askedAt: NOW_S - 2 * HOUR }),
      ask("young", { askedAt: NOW_S - 2 * HOUR + 1 }),
    ]);
    expect(uids(read)).toEqual(["odmain-req-young"]);
  });

  test("a request a mission took is listed as the mission; a cancelled or aborted one frees it", () => {
    const read = readOf(
      [ask("a"), ask("b"), ask("c")],
      [
        mission(1, { requestId: "a" }),
        mission(2, { requestId: "b", state: "cancel" }),
        mission(3, { requestId: "c", state: "abort" }),
      ],
    );
    expect(uids(read)).toEqual(["odmain-req-b", "odmain-req-c", mission(1).uid]);
  });
});

describe("missions", () => {
  test("Done, Aborted and Cancelled are over; the rest stay, in Finnish", () => {
    const states: MissionState[] = [
      "plan",
      "acc",
      "exe",
      "exp",
      "lnd",
      "lost",
      "done",
      "abort",
      "cancel",
    ];
    const tasks = takTasks(
      readOf(
        [],
        states.map((state, i) => mission(i + 1, { state })),
      ),
      NO_SETUP,
      NOW,
    );
    expect(tasks.map((t) => t.state)).toEqual([
      "Suunniteltu",
      "Hyväksytty",
      "Lennossa",
      "Käytetty",
      "Laskeutunut",
      "Menetetty",
    ]);
  });

  test("a mission whose window ended over a week ago, or whose mod is over an hour ahead, is left out", () => {
    const read = readOf(
      [],
      [
        mission(1, { start: NOW_S - 8 * DAY - HOUR, end: NOW_S - 7 * DAY - 1 }),
        mission(2, { start: NOW_S - 8 * DAY, end: NOW_S - 7 * DAY }),
        mission(3, { modified: NOW_S + HOUR + 1 }),
      ],
    );
    expect(uids(read)).toEqual([mission(2).uid]);
  });

  test("a mission names its team by ORBAT path, its target by the mark or the request", () => {
    const [byMark, byRequest, own, unknown] = takTasks(
      readOf(
        [ask("a", { name: "Fires: Bunkkeri", provider: "fi.opendefence.atak.mortar" })],
        [
          mission(1, { team: "1j-2", target: "m1", requester: "FOO 2", priority: "high" }),
          mission(2, { requestId: "a" }),
          mission(3, { kind: "strike" }),
          mission(4, { team: "nobody" }),
        ],
        [{ k: "obs", uid: "m1", name: "Kranaatinheitin" }],
      ),
      READY,
      NOW,
    );
    expect(byMark).toMatchObject({
      title: "Kranaatinheitin",
      team: "2R/1J",
      asker: "FOO 2",
      urgent: true,
      start: NOW,
      end: NOW + HOUR * 1000,
    });
    // A request asked of another plugin is no request here, so it names no mission either.
    expect(byRequest?.title).toBe("Tiedustelu 2");
    expect(own?.title).toBe("Vaikuttaminen 3");
    expect(unknown?.team).toBe(UNKNOWN_UNIT);
  });

  test("a mission is named by the request it was planned from", () => {
    const [m] = takTasks(
      readOf([ask("a", { name: "Fires: Bunkkeri" })], [mission(1, { requestId: "a" })]),
      NO_SETUP,
      NOW,
    );
    expect(m?.title).toBe("Bunkkeri");
  });
});

describe("HQ's actions", () => {
  const answer = (id: string, state: OdmainAnswer["state"], by = "00000000"): OdmainAnswer => ({
    k: "ans",
    uid: `odmain-ans-${id}-${by}`,
    id,
    state,
    line: "x",
    label: "Drones",
  });
  const assignment = (requestId: string, to: string, modified: number): UavopsAssignment => ({
    k: "asg",
    uid: `uavops.asg.${requestId}`,
    requestId,
    to,
    by: "HQ-1-BL",
    modified,
  });
  const quota: UavopsQuota = {
    k: "quo",
    uid: "uavops.quo.1",
    to: "FOO 1",
    on: "1j-2",
    perDay: 3,
    start: NOW_S - HOUR,
    end: NOW_S + HOUR,
    by: "HQ-1",
    modified: NOW_S - HOUR,
  };
  const withRest = (read: Read, rest: Partial<Read>): Read => ({ ...read, ...rest });

  test("a request an answer rejected leaves the list; one only received stays", () => {
    const read = withRest(readOf([ask("a"), ask("b")]), {
      answers: [held(answer("a", "rej")), held(answer("b", "rcv"))],
    });
    expect(uids(read)).toEqual(["odmain-req-b"]);
    expect(takTasks(read, NO_SETUP, NOW)[0]?.request?.answers).toEqual([
      { uid: "odmain-ans-b-00000000", state: "rcv" },
    ]);
  });

  test("the newest assignment read back from TAK names the unit the request went to", () => {
    const read = withRest(readOf([ask("a")]), {
      assignments: [
        held(assignment("a", "k-1", NOW_S - 60)),
        held(assignment("a", "1j-2", NOW_S - 30)),
      ],
    });
    const [r] = takTasks(read, READY, NOW);
    expect(r).toMatchObject({ state: "Kohdistettu: 2R/1J", team: "2R/1J" });
    expect(r?.request?.assigned).toEqual({ to: "1j-2", modified: NOW_S - 30 });
  });

  test("the facts an action needs: the mark's point and name, the request's point and asker", () => {
    const [r] = takTasks(
      readOf(
        [ask("a", { point: { lat: 1, lon: 2 }, author: { callsign: "FOO 1" } })],
        [],
        [{ k: "obs", uid: "mark-a", name: "Panssari", point: { lat: 3, lon: 4 } }],
      ),
      NO_SETUP,
      NOW,
    );
    expect(r?.request).toMatchObject({
      id: "a",
      markPoint: { lat: 3, lon: 4 },
      markName: "Panssari",
      point: { lat: 1, lon: 2 },
      requester: "FOO 1",
    });
  });

  // `Declines.tells` for an HQ with no My unit: not for every team, not for one unit; the HQ's and an assigned one, yes.
  test("HQ may decline what the plugin's HQ would tell the asker about", () => {
    const declinable = (read: Read, setup: DeskSetup = READY) =>
      Object.fromEntries(
        takTasks(read, setup, NOW).map((t) => [
          t.uid,
          t.request?.declinable ? true : t.request?.notDeclinable,
        ]),
      );
    const read = readOf([
      ask("hq", { choices: ["strike", "normal", "hq"] }),
      ask("any", { choices: ["strike", "normal", "any"] }),
      ask("unit", { choices: ["strike", "normal", "u0123456789"] }),
      ask("none", { author: { callsign: "FOO 9" } }),
      ask("quota", { author: { callsign: "FOO 1" } }),
      ask("assigned", { choices: ["strike", "normal", "any"] }),
    ]);
    const scene = withRest(read, {
      quotas: [held(quota)],
      assignments: [held(assignment("assigned", "1j-2", NOW_S - 60))],
    });
    expect(declinable(scene)).toEqual({
      "odmain-req-hq": true,
      "odmain-req-any": "teams",
      "odmain-req-unit": "unit",
      "odmain-req-none": true,
      "odmain-req-quota": true,
      "odmain-req-assigned": true,
    });
    // Quotas and corridors off: no pick goes to every team, so only an assignment lets HQ tell the asker.
    expect(declinable(scene, { ...READY, quotas: false })).toEqual({
      "odmain-req-hq": "teams",
      "odmain-req-any": "teams",
      "odmain-req-unit": "unit",
      "odmain-req-none": "teams",
      "odmain-req-quota": "teams",
      "odmain-req-assigned": true,
    });
  });

  test("a request a mission named in any state may not be declined: no rej after an acc", () => {
    const read = readOf([ask("a"), ask("b")], [mission(1, { requestId: "a", state: "cancel" })]);
    const tasks = takTasks(read, READY, NOW);
    expect(tasks.map((t) => [t.uid, t.request?.declinable, t.request?.notDeclinable])).toEqual([
      ["odmain-req-a", false, "mission"],
      ["odmain-req-b", true, undefined],
    ]);
  });

  test("a request the unit asked declined itself is not HQ's to decline; one the unit assigned declined is", () => {
    const decline = (requestId: string, modified: number): UavopsDecline => ({
      k: "dec",
      uid: `uavops.dec.${requestId}`,
      requestId,
      on: "1j-2",
      reason: "busy",
      by: "TEAM-2",
      modified,
    });
    const read = withRest(
      readOf([
        ask("asked", { choices: ["strike", "normal", "u0123456789"] }),
        ask("assigned", { choices: ["strike", "normal", "any"] }),
      ]),
      {
        assignments: [held(assignment("assigned", "1j-2", NOW_S - 120))],
        declines: [held(decline("asked", NOW_S - 60)), held(decline("assigned", NOW_S - 60))],
        picks: new Map([["1j-2", "u0123456789"]]),
      },
    );
    expect(
      takTasks(read, READY, NOW).map((t) => [
        t.uid,
        t.request?.declinable,
        t.request?.notDeclinable,
      ]),
    ).toEqual([
      ["odmain-req-asked", false, "unit-declined"],
      ["odmain-req-assigned", true, undefined],
    ]);
  });

  test("a mission has no actions", () => {
    expect(takTasks(readOf([], [mission(1)]), NO_SETUP, NOW)[0]?.request).toBeUndefined();
  });
});
