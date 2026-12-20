// @vitest-environment happy-dom
// The events are the examples of formats.md section 19, as the wire tests build them: constructed from the rules of
// sections 3 to 14, not captured from a phone.
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CotEvent, TakItem } from "../../../tak/cot.ts";
import { AHEAD_S, notAhead, pickValues, type Read, readFeeds } from "./read.ts";

const event = (
  fields: Pick<CotEvent, "uid" | "type" | "detail"> & Partial<CotEvent>,
): CotEvent => ({
  how: "h-e",
  time: Date.parse("2026-10-28T04:41:00Z"),
  start: 0,
  stale: 0,
  lat: 60.1699,
  lon: 24.9384,
  hae: 9_999_999,
  ce: 9_999_999,
  le: 9_999_999,
  ...fields,
});

/** What the store holds of an event: the board reads only its `event`. */
const takItem = (source: CotEvent): TakItem => ({
  uid: source.uid,
  type: source.type,
  time: source.time,
  stale: source.time,
  geometry: { type: "Point", coordinates: [source.lon, source.lat] },
  event: source,
});

const MISSION_UID = "uavops.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f8";
const OTHER_MISSION_UID = "uavops.4c0e3a1f9d8b52e7c6f5a4b3d2e1f0a9";
const CORRIDOR_UID = "uavops.cor.8e1f4a7b2c9d40e6a3b5c7d9e1f20314";
const ODMAIN_MARK = "odmain-0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9";
const REQUEST_ID = "5f0c3a9e2b7d41c8a6e3f19b0d4c7e21";

// 19.7, Executing.
const mission = event({
  uid: MISSION_UID,
  type: "b-m-r",
  detail: `
    <contact callsign="Strike 7 Executing"/>
    <remarks>280641OCT26
Executing, 2R/1J, FPV7 fiber, 3 m, 0640 to 0740</remarks>
    <__uavops v="1" k="mis" n="7" kind="strike" st="exe" pri="high" team="1j-2" t0="1793162400" t1="1793166000"
              tgt="${ODMAIN_MARK}" lnk="${REQUEST_ID}" req="KILO-4" by="KOIRA11" mod="1793162460"/>
    <archive/>`,
});

// A second mission, to tell the feed's order from any other.
const otherMission = event({
  uid: OTHER_MISSION_UID,
  type: "b-m-r",
  time: Date.parse("2026-10-28T03:10:00Z"),
  detail: `
    <contact callsign="Recon 2"/>
    <__uavops v="1" k="mis" n="2" kind="recon" st="plan" t0="1793162400" t1="1793166000" mod="1793155800"/>
    <archive/>`,
});

// 19.4. The desk's readers do not take it: BattleOps's corridor reader gives the store's item its `corridor`.
const corridor = event({
  uid: CORRIDOR_UID,
  type: "u-d-f",
  time: Date.parse("2026-10-28T03:50:00Z"),
  detail: `
    <contact callsign="Lehto"/>
    <__uavops v="1" k="cor" on="1j-2" t0="1793160000" t1="1793203200" by="HQ-1" mod="1793159400"/>
    <archive/>`,
});

/** The store's item of that corridor, with the `corridor` BattleOps's reader (`tak/cot.ts`) makes of it. */
const corridorItem = (uid = CORRIDOR_UID): TakItem => ({
  ...takItem({ ...corridor, uid }),
  callsign: "Lehto",
  corridor: {
    unit: "1j-2",
    t0: 1793160000,
    t1: 1793203200,
    by: "HQ-1",
    mod: 1793159400,
    type: "air",
  },
});

// 19.5.
const quota = event({
  uid: "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T03:51:40Z"),
  detail: `
    <contact callsign="Quota KILO-4 on 2R/1J"/>
    <__uavops v="1" k="quo" to="KILO-4" on="1j-2" n="3" t0="1793160000" t1="1793203200" by="HQ-1" mod="1793159500"/>
    <archive/>`,
});

// 19.6.
const assignment = event({
  uid: "uavops.asg.ccf75384175048f99e25d804d3811066",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:22:00Z"),
  detail: `
    <contact callsign="Assigned 2R/1J"/>
    <__uavops v="1" k="asg" lnk="${REQUEST_ID}" to="1j-2" by="TOC-1" mod="1793161320"/>
    <archive/>`,
});

// `uavops-dec-card.md`: the unit `k-j1-r2` declined the request, a minute after the assignment above gave it to `1j-2`.
const decline = event({
  uid: "uavops.dec.ccf75384175048f99e25d804d3811066",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:23:00Z"),
  detail: `
    <contact callsign="Bunker declined by 2R/1J"/>
    <__uavops v="1" k="dec" lnk="${REQUEST_ID}" on="k-j1-r2" reason="busy" by="TEAM-2" mod="1793161380"/>
    <archive/>`,
});

// 19.9.
const track = event({
  uid: `${MISSION_UID}.drone`,
  type: "a-f-A-M-H-Q",
  how: "m-g",
  time: Date.parse("2026-10-28T04:44:00Z"),
  detail: `
    <contact callsign="Drone 7"/>
    <__uavops v="1" k="trk" m="${MISSION_UID}"/>`,
});

// 19.1.
const mark = event({
  uid: ODMAIN_MARK,
  type: "a-h-G-U-C-I",
  time: Date.parse("2026-10-28T04:15:00Z"),
  detail: `
    <contact callsign="Bunker"/>
    <remarks>280614OCT26</remarks>
    <__odmain v="1" k="obs" o="KILO-4" u="1k" t="1793160840"/>
    <archive/>`,
});

// 19.2.
const request = event({
  uid: `odmain-req-${REQUEST_ID}`,
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:15:00Z"),
  detail: `
    <contact callsign="Drones: Bunker"/>
    <remarks>Strike, High, 2R/1J</remarks>
    <__odmain v="1" k="req" id="${REQUEST_ID}" r="fires"
              t="${ODMAIN_MARK}" to="fi.opendefence.atak.uavops"
              x="strike,high,u17ae801bd2" ts="1793160900" u="1k"/>
    <link relation="p-p" uid="ANDROID-0a1b2c3d4e5f" type="a-f-G-U-C" parent_callsign="KILO-4"/>
    <archive/>`,
});

// 19.3, the assigner's `rcv` and the team's `acc`.
const received = event({
  uid: `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:22:00Z"),
  detail: `
    <contact callsign="Drones: Bunker Received"/>
    <__odmain v="1" k="ans" id="${REQUEST_ID}" s="rcv" l="Assigned 2R/1J" by="Drones"/>
    <archive/>`,
});

const accepted = event({
  uid: `odmain-ans-${REQUEST_ID}-f845103a`,
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:32:00Z"),
  detail: `
    <contact callsign="Drones: Bunker Accepted"/>
    <__odmain v="1" k="ans" id="${REQUEST_ID}" s="acc" l="Planned: Strike 7, 0640" by="Drones"/>
    <archive/>`,
});

/** An ordinary position report: no element of ours in it. */
const position = event({
  uid: "ANDROID-9f8e7d6c5b4a",
  type: "a-f-G-U-C",
  detail: `<contact callsign="KOIRA11"/><__group name="Cyan" role="Team Member"/>`,
});

const uids = (held: { item: { uid: string } }[]): string[] => held.map(({ item }) => item.uid);
const itemUids = (items: TakItem[]): string[] => items.map(({ uid }) => uid);

/** Every item the read holds, of every kind. */
const itemsOf = (read: Read): unknown[] =>
  [
    read.requests,
    read.answers,
    read.marks,
    read.missions,
    read.corridors,
    read.quotas,
    read.assignments,
    read.declines,
  ].flat();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readFeeds", () => {
  test("sorts the items of both feeds by their kind", async () => {
    const read = await readFeeds(
      [takItem(mission), corridorItem(), takItem(quota), takItem(assignment), takItem(decline)],
      [mark, request, received].map(takItem),
    );
    expect(uids(read.missions)).toEqual([MISSION_UID]);
    expect(itemUids(read.corridors)).toEqual([CORRIDOR_UID]);
    expect(uids(read.quotas)).toEqual(["uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e"]);
    expect(uids(read.assignments)).toEqual(["uavops.asg.ccf75384175048f99e25d804d3811066"]);
    expect(uids(read.declines)).toEqual(["uavops.dec.ccf75384175048f99e25d804d3811066"]);
    expect(uids(read.marks)).toEqual([ODMAIN_MARK]);
    expect(uids(read.requests)).toEqual([`odmain-req-${REQUEST_ID}`]);
    expect(uids(read.answers)).toEqual([`odmain-ans-${REQUEST_ID}-b0b9bfc8`]);
  });

  test("holds the reader's item, as the reader read it", async () => {
    const read = await readFeeds([mission].map(takItem), [request].map(takItem));
    expect(read.missions[0]?.item).toMatchObject({
      k: "mis",
      number: 7,
      kind: "strike",
      state: "exe",
      modified: 1793162460,
      requestId: REQUEST_ID,
    });
    expect(read.requests[0]?.item).toMatchObject({
      k: "req",
      id: REQUEST_ID,
      choices: ["strike", "high", "u17ae801bd2"],
      author: { callsign: "KILO-4" },
    });
  });

  test("holds each event's own CoT time in milliseconds and its CoT type", async () => {
    const read = await readFeeds(
      [mission, quota, assignment].map(takItem),
      [mark, request, received].map(takItem),
    );
    expect(read.missions[0]).toMatchObject({
      time: Date.parse("2026-10-28T04:41:00Z"),
      type: "b-m-r",
    });
    expect(read.quotas[0]).toMatchObject({
      time: Date.parse("2026-10-28T03:51:40Z"),
      type: "b-m-p-s-m",
    });
    expect(read.assignments[0]).toMatchObject({ time: Date.parse("2026-10-28T04:22:00Z") });
    expect(read.marks[0]).toMatchObject({
      time: Date.parse("2026-10-28T04:15:00Z"),
      type: "a-h-G-U-C-I",
    });
    expect(read.requests[0]).toMatchObject({
      time: Date.parse("2026-10-28T04:15:00Z"),
      type: "b-m-p-s-m",
    });
    expect(read.answers[0]).toMatchObject({ time: Date.parse("2026-10-28T04:22:00Z") });
  });

  test("holds a corridor as the store holds it: the item itself, with its corridor", async () => {
    const item = corridorItem();
    const read = await readFeeds([item], []);
    expect(read.corridors).toHaveLength(1);
    expect(read.corridors[0]).toBe(item);
    expect(read.corridors[0]?.corridor).toMatchObject({ unit: "1j-2", by: "HQ-1" });
  });

  test("holds only the drone feed's items that carry a corridor, in the feed's order", async () => {
    const first = corridorItem();
    const second = corridorItem("uavops.cor.0f1e2d3c4b5a69788796a5b4c3d2e1f0");
    // The same u-d-f event as the store holds it when BattleOps's reader did not take it for a corridor.
    const notOne = takItem(corridor);
    const read = await readFeeds([second, takItem(mission), notOne, first], []);
    expect(read.corridors).toEqual([second, first]);
    expect(uids(read.missions)).toEqual([MISSION_UID]);
  });

  test("takes no corridor out of the fires feed", async () => {
    const read = await readFeeds([], [corridorItem(), takItem(request)]);
    expect(read.corridors).toEqual([]);
  });

  test("a corridor is no item of the desk's own readers", async () => {
    // The desk's reader gives a corridor card null, whether or not the store's item carries a corridor.
    expect(itemsOf(await readFeeds([takItem(corridor)], []))).toHaveLength(0);
    const read = await readFeeds([corridorItem()], []);
    expect(read.missions).toEqual([]);
    expect(read.quotas).toEqual([]);
    expect(read.assignments).toEqual([]);
  });

  test("takes the time of the event, not the item's own", async () => {
    const item = { ...takItem(mission), time: 1, type: "x" };
    const read = await readFeeds([item], []);
    expect(read.missions[0]).toMatchObject({ time: mission.time, type: "b-m-r" });
  });

  test("leaves out a drone marker", async () => {
    const read = await readFeeds([track, mission].map(takItem), []);
    expect(uids(read.missions)).toEqual([MISSION_UID]);
    expect(itemsOf(read)).toHaveLength(1);
  });

  test("leaves out what the readers do not take", async () => {
    const wrongVersion = event({
      ...mission,
      detail: mission.detail.replace('v="1"', 'v="2"'),
    });
    const wrongState = event({
      ...mission,
      detail: mission.detail.replace('st="exe"', 'st="zzz"'),
    });
    const wrongHash = event({ ...quota, uid: "uavops.quo.00000000000000000000000000000000" });
    const notXml = event({ ...mission, detail: "<__uavops" });
    const read = await readFeeds(
      [position, wrongVersion, wrongState, wrongHash, notXml, otherMission].map(takItem),
      [position, event({ ...request, detail: "<__odmain" })].map(takItem),
    );
    expect(uids(read.missions)).toEqual([OTHER_MISSION_UID]);
    expect(itemsOf(read)).toHaveLength(1);
  });

  test("reads each feed with its own reader: an item of the other feed is left out", async () => {
    const read = await readFeeds([request, mark].map(takItem), [takItem(mission), corridorItem()]);
    expect(itemsOf(read)).toHaveLength(0);
  });

  test("keeps the feeds' order within each list", async () => {
    const readAB = await readFeeds(
      [mission, otherMission].map(takItem),
      [received, accepted].map(takItem),
    );
    expect(uids(readAB.missions)).toEqual([MISSION_UID, OTHER_MISSION_UID]);
    expect(uids(readAB.answers)).toEqual([
      `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
      `odmain-ans-${REQUEST_ID}-f845103a`,
    ]);
    const readBA = await readFeeds(
      [otherMission, mission].map(takItem),
      [accepted, received].map(takItem),
    );
    expect(uids(readBA.missions)).toEqual([OTHER_MISSION_UID, MISSION_UID]);
    expect(uids(readBA.answers)).toEqual([
      `odmain-ans-${REQUEST_ID}-f845103a`,
      `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
    ]);
  });

  test("keeps the order of items of different kinds that are mixed in a feed", async () => {
    const read = await readFeeds(
      [otherMission, corridor, mission, track, quota].map((source) =>
        source === corridor ? corridorItem() : takItem(source),
      ),
      [],
    );
    expect(uids(read.missions)).toEqual([OTHER_MISSION_UID, MISSION_UID]);
    expect(read.corridors).toHaveLength(1);
    expect(read.quotas).toHaveLength(1);
  });

  test("reads two feeds with nothing in them as nothing", async () => {
    expect(await readFeeds([], [])).toEqual({
      requests: [],
      answers: [],
      marks: [],
      missions: [],
      corridors: [],
      quotas: [],
      assignments: [],
      declines: [],
      picks: new Map(),
    });
  });

  test("never rejects, whatever the feeds hold", async () => {
    const odd = [
      event({ uid: "", type: "", detail: "" }),
      event({ uid: "x", type: "b-m-r", detail: "<__uavops/>", time: Number.NaN }),
      event({ uid: "y", type: "b-m-r", detail: `<__uavops v="1" k="mis" n="x"/><__uavops/>` }),
    ].map(takItem);
    await expect(readFeeds(odd, odd)).resolves.toMatchObject({ missions: [], requests: [] });
  });

  describe("picks", () => {
    // Each quota's uid is `uavops.quo.` and the first 32 hex of the SHA-256 of `<to>|<on>`, computed outside the code
    // under test.
    const quotaOf = (to: string, on: string, uid: string) =>
      event({
        uid,
        type: "b-m-p-s-m",
        detail: `
          <contact callsign="Quota ${on}"/>
          <__uavops v="1" k="quo" to="${to}" on="${on}" n="3" t0="1793160000" t1="1793203200" by="HQ-1" mod="1793159500"/>
          <archive/>`,
      });
    // Held by the unit `1j`, on `1j-1`.
    const heldByUnit = quotaOf("1j", "1j-1", "uavops.quo.e35a44a37ca1517f9b8aa42ca21d8682"); // pragma: allowlist secret
    // Held by a callsign that is no ORBAT id, on `1k`.
    const heldByCallsign = quotaOf("KOIRA/11", "1k", "uavops.quo.456df31340e2c3cf383e86c3709b877a"); // pragma: allowlist secret

    test("holds the value of each quota's unit, each unit that holds a quota and each assignment's unit, and no callsign", async () => {
      const read = await readFeeds([heldByUnit, heldByCallsign, assignment].map(takItem), []);
      expect(read.quotas).toHaveLength(2);
      expect(read.assignments).toHaveLength(1);
      expect([...read.picks.keys()].sort()).toEqual(["1j", "1j-1", "1j-2", "1k"]);
      // formats.md section 19: the who value for `1j-2`.
      expect(read.picks.get("1j-2")).toBe("u17ae801bd2");
      expect(read.picks.get("KOIRA/11")).toBeUndefined();
    });

    test("holds the value of the unit a decline card names, as the route reads it", async () => {
      const read = await readFeeds([decline].map(takItem), []);
      expect(read.declines[0]?.item).toMatchObject({
        k: "dec",
        requestId: REQUEST_ID,
        on: "k-j1-r2",
        reason: "busy",
      });
      expect([...read.picks.keys()]).toEqual(["k-j1-r2"]);
      expect(read.picks.get("k-j1-r2")).toBe("uec55d93979");
    });

    test("holds a unit once, whatever names it, and nothing for what no card names", async () => {
      // 19.5's quota is held by `KILO-4`, which is an ORBAT id's grammar too: a holder that reads as a unit is one.
      const read = await readFeeds([quota, assignment, mission, corridor].map(takItem), []);
      expect([...read.picks.keys()].sort()).toEqual(["1j-2", "KILO-4"]);
      expect(
        (await readFeeds([mission, corridor].map(takItem), [request].map(takItem))).picks,
      ).toEqual(new Map());
    });

    test("is empty, and the rest is still read, when a hash cannot be made", async () => {
      // The drone reader makes one hash for the quota's uid; every later one fails.
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      let calls = 0;
      vi.spyOn(crypto.subtle, "digest").mockImplementation((...args) =>
        ++calls > 1 ? Promise.reject(new Error("no hash")) : digest(...args),
      );
      const read = await readFeeds([quota, mission].map(takItem), [request].map(takItem));
      expect(read.picks).toEqual(new Map());
      expect(uids(read.quotas)).toEqual(["uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e"]);
      expect(uids(read.missions)).toEqual([MISSION_UID]);
      expect(uids(read.requests)).toEqual([`odmain-req-${REQUEST_ID}`]);
    });
  });
});

describe("pickValues", () => {
  // The values are `u` and the first 10 hex of the SHA-256 of the id's UTF-8 bytes. The hashes are computed outside the
  // code under test: formats.md section 19, the published SHA-256 vectors, and `shasum -a 256`.
  test.each([
    ["1j-2", "u17ae801bd2"], // formats.md section 19, the who value for `1j-2`
    ["KILO-4|1j-2", "u5e676c1dc2"], // 19.5, the key of the quota's uid
    [REQUEST_ID, "uccf7538417"], // 19.6, the key of the assignment's uid
    ["", "ue3b0c44298"], // the published vector for an empty message
    ["abc", "uba7816bf8f"],
    ["abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", "u248d6a61d2"],
    ["k-j1-r2", "uec55d93979"],
    ["\u00e4\u00e4kk\u00f6set \u00c5\u00c4\u00d6", "u0ff83f32e4"], // UTF-8 bytes, not code units
    ["\u25c6", "u6c84570f8b"], // three bytes
  ])("the value of %j is %s (WhoTest.aUnitsValueIsUAndTenHexOfItsHash)", async (unit, value) => {
    expect((await pickValues([unit])).get(unit)).toBe(value);
  });

  test("is u and ten hex characters, the same for the same id and not for another (WhoTest.aUnitsValueIsUAndTenHexOfItsHash)", async () => {
    const values = await pickValues(["k-j1-r2", "k-j1-r3"]);
    expect(values.get("k-j1-r2")).toMatch(/^u[0-9a-f]{10}$/);
    expect(values.get("k-j1-r2")).toBe((await pickValues(["k-j1-r2"])).get("k-j1-r2"));
    expect(values.get("k-j1-r3")).not.toBe(values.get("k-j1-r2"));
  });

  test("gives each distinct id one entry, whatever the iterable", async () => {
    expect([...(await pickValues(["a", "b", "a"])).keys()]).toEqual(["a", "b"]);
    expect([...(await pickValues(new Set(["a", "b"]))).keys()]).toEqual(["a", "b"]);
    expect([...(await pickValues(["a", "b"].values())).keys()]).toEqual(["a", "b"]);
    expect((await pickValues([])).size).toBe(0);
  });

  test("hashes each distinct id once", async () => {
    const digest = vi.spyOn(crypto.subtle, "digest");
    await pickValues(["a", "b", "a", "a"]);
    expect(digest).toHaveBeenCalledTimes(2);
  });
});

describe("notAhead", () => {
  const copy = (name: string, modified: number) => ({ name, item: { modified } });

  test("keeps the copies whose `mod` is at most an hour ahead of the clock, in their order", () => {
    const now = 1_793_160_000;
    const list = [
      copy("past", now - 1),
      copy("at the hour", now + 3600),
      copy("ahead", now + 3601),
      copy("now", now),
    ];
    expect(AHEAD_S).toBe(3600);
    expect(notAhead(list, now).map(({ name }) => name)).toEqual(["past", "at the hour", "now"]);
    expect(notAhead([], now)).toEqual([]);
  });
});
