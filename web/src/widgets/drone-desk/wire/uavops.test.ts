// @vitest-environment happy-dom
// The events below are constructed, not captured. They are the examples of formats.md section 19, built from the
// rules of sections 3 to 10, so a field the sources leave open (O11) is a placeholder, not something a phone sent.
import { describe, expect, test, vi } from "vitest";
import type { CotEvent } from "../../../tak/cot.ts";
import { readUavops } from "./uavops.ts";

const DAY = 86_400;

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

/** The event with `from` in its detail replaced by `to`; fails when `from` is not there. */
const swap = (source: CotEvent, from: string, to: string): CotEvent => {
  if (!source.detail.includes(from)) throw new Error(`no ${from} in the detail`);
  return { ...source, detail: source.detail.replace(from, to) };
};

const MISSION_UID = "uavops.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f8";
const CORRIDOR_UID = "uavops.cor.8e1f4a7b2c9d40e6a3b5c7d9e1f20314";
const ODMAIN_MARK = "odmain-0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9";
const REQUEST_ID = "5f0c3a9e2b7d41c8a6e3f19b0d4c7e21";
// Another request id, and the uid an assignment for it carries (the first 32 hex of the SHA-256 of the id).
const OTHER_REQUEST_ID = "5f0c3a9e2b7d41c8a6e3f19b0d4c7e22";

// 19.7, Executing.
const mission = event({
  uid: MISSION_UID,
  type: "b-m-r",
  detail: `
    <contact callsign="Strike 7 Executing"/>
    <link type="b-m-p-w" relation="c" uid="${MISSION_UID}.p1" callsign="Start" point="60.150000,24.900000"/>
    <link type="b-m-p-w" relation="c" uid="${MISSION_UID}.p2" callsign="WP2" point="60.160000,24.920000"/>
    <link type="b-m-p-w" relation="c" uid="${MISSION_UID}.p3" callsign="Target" point="60.169900,24.938400"/>
    <link_attr method="Flying" direction="Infil" routetype="Primary" order="Ascending Check Points" prefix="WP" type="Vehicle" planningmethod="Infil" color="-1" stroke="5"/>
    <remarks>280641OCT26
Executing, 2R/1J, FPV7 fiber, 3 m, 0640 to 0740</remarks>
    <__uavops v="1" k="mis" n="7" kind="strike" st="exe" pri="high" team="1j-2" t0="1793162400" t1="1793166000"
              eq="fpv7_fiber" cor="${CORRIDOR_UID}" rng="8.0"
              tgt="${ODMAIN_MARK}" wx="go" lnk="${REQUEST_ID}"
              req="KILO-4" by="KOIRA11" mod="1793162460"/>
    <__video uid="${MISSION_UID}.video" url="rtmps://mtx.example.org:1936/live/uas/KOIRA11"/>
    <creator uid="ANDROID-9f8e7d6c5b4a" type="a-f-G-U-C" callsign="KOIRA11" time="2026-10-28T04:41:00Z"/>
    <archive/>`,
});

const missionItem = {
  k: "mis",
  uid: MISSION_UID,
  name: "Strike 7 Executing",
  points: [
    { name: "Start", lat: 60.15, lon: 24.9 },
    { name: "WP2", lat: 60.16, lon: 24.92 },
    { name: "Target", lat: 60.1699, lon: 24.9384 },
  ],
  number: 7,
  kind: "strike",
  state: "exe",
  start: 1793162400,
  end: 1793166000,
  modified: 1793162460,
  priority: "high",
  team: "1j-2",
  drone: "fpv7_fiber",
  corridor: CORRIDOR_UID,
  range: 8,
  target: ODMAIN_MARK,
  weather: "go",
  requestId: REQUEST_ID,
  requester: "KILO-4",
  changedBy: "KOIRA11",
};

// 19.4. BattleOps's corridor reader (`tak/protocol/corridor-card.ts`) takes it, not this one.
const corridor = event({
  uid: CORRIDOR_UID,
  type: "u-d-f",
  time: Date.parse("2026-10-28T03:50:00Z"),
  detail: `
    <contact callsign="Lehto"/>
    <remarks>280550OCT26
2R/1J, 0600 to 1800</remarks>
    <__uavops v="1" k="cor" on="1j-2" t0="1793160000" t1="1793203200" by="HQ-1" mod="1793159400"/>
    <creator uid="ANDROID-1a2b3c4d5e6f" type="a-f-G-U-C" callsign="HQ-1" time="2026-10-28T03:50:00Z"/>
    <archive/>`,
});

// 19.5. Its point is the centroid of a corridor and means nothing.
const quota = event({
  uid: "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T03:51:40Z"),
  detail: `
    <contact callsign="Quota KILO-4 on 2R/1J"/>
    <remarks>280551OCT26
KILO-4 on 2R/1J, 3 a day, 0600 to 1800</remarks>
    <__uavops v="1" k="quo" to="KILO-4" on="1j-2" n="3" t0="1793160000" t1="1793203200" by="HQ-1" mod="1793159500"/>
    <link relation="p-p" uid="ANDROID-1a2b3c4d5e6f" type="a-f-G-U-C" parent_callsign="HQ-1" production_time="2026-10-28T03:51:40Z"/>
    <archive/>`,
});

const quotaItem = {
  k: "quo",
  uid: "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e",
  name: "Quota KILO-4 on 2R/1J",
  to: "KILO-4",
  on: "1j-2",
  perDay: 3,
  start: 1793160000,
  end: 1793203200,
  by: "HQ-1",
  modified: 1793159500,
};

// 19.6.
const assignment = event({
  uid: "uavops.asg.ccf75384175048f99e25d804d3811066",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:22:00Z"),
  detail: `
    <contact callsign="Assigned 2R/1J"/>
    <remarks>280622OCT26
Bunker, by KILO-4, to 2R/1J</remarks>
    <__uavops v="1" k="asg" lnk="${REQUEST_ID}" to="1j-2" by="TOC-1" mod="1793161320"/>
    <link relation="p-p" uid="ANDROID-7c6b5a493827" type="a-f-G-U-C" parent_callsign="TOC-1" production_time="2026-10-28T04:22:00Z"/>
    <archive/>`,
});

const assignmentItem = {
  k: "asg",
  uid: "uavops.asg.ccf75384175048f99e25d804d3811066",
  name: "Assigned 2R/1J",
  point: { lat: 60.1699, lon: 24.9384 },
  requestId: REQUEST_ID,
  to: "1j-2",
  by: "TOC-1",
  modified: 1793161320,
};

// `uavops-dec-card.md`, "The CoT event": a team's Decline of the request that the assignment above gave it, five
// minutes after the assignment.
const decline = event({
  uid: "uavops.dec.ccf75384175048f99e25d804d3811066",
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:27:00Z"),
  detail: `
    <contact callsign="Bunker declined by 2R/1J"/>
    <archive/>
    <remarks>280627OCT26
Bunker, by KILO-4, declined by 2R/1J: busy</remarks>
    <link relation="p-p" uid="ANDROID-9f8e7d6c5b4a" type="a-f-G-U-C" parent_callsign="TEAM-2" production_time="2026-10-28T04:27:00Z"/>
    <__uavops v="1" k="dec" lnk="${REQUEST_ID}" on="1j-2" reason="busy" by="TEAM-2" mod="1793161620"/>`,
});

const declineItem = {
  k: "dec",
  uid: "uavops.dec.ccf75384175048f99e25d804d3811066",
  name: "Bunker declined by 2R/1J",
  point: { lat: 60.1699, lon: 24.9384 },
  requestId: REQUEST_ID,
  on: "1j-2",
  reason: "busy",
  by: "TEAM-2",
  modified: 1793161620,
};

// 19.9.
const track = event({
  uid: `${MISSION_UID}.drone`,
  type: "a-f-A-M-H-Q",
  how: "m-g",
  time: Date.parse("2026-10-28T04:44:00Z"),
  lat: 60.158,
  lon: 24.912,
  hae: 152.4,
  detail: `
    <contact callsign="Drone 7"/>
    <remarks>280641OCT26
Flying since 0641</remarks>
    <__uavops v="1" k="trk" m="${MISSION_UID}"/>
    <__video uid="${MISSION_UID}.video" url="rtmps://mtx.example.org:1936/live/uas/KOIRA11"/>
    <track course="47.3" speed="14.2"/>
    <sensor azimuth="47" elevation="-20" roll="0" fov="120" vfov="90" range="300" model="uavops.fixed"/>
    <link relation="p-p" uid="ANDROID-9f8e7d6c5b4a" type="a-f-G-U-C" parent_callsign="KOIRA11" production_time="2026-10-28T04:44:00Z"/>`,
});

const trackItem = {
  k: "trk",
  uid: `${MISSION_UID}.drone`,
  name: "Drone 7",
  point: { lat: 60.158, lon: 24.912 },
  hae: 152.4,
  mission: MISSION_UID,
};

describe("the section 19 examples", () => {
  test.each([
    ["a mission route", mission, missionItem],
    ["a quota card", quota, quotaItem],
    ["an assignment", assignment, assignmentItem],
    ["a drone marker", track, trackItem],
  ])("%s is read into its item", async (_name, source, item) => {
    expect(await readUavops(source)).toEqual(item);
  });
});

describe.each([
  {
    k: "mis",
    source: mission,
    wrongType: "u-d-f",
    wrongUids: [
      "uavops.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f",
      `${MISSION_UID}0`,
      "uavops.3B9D2F0E8C7A41D6B5E4F3A2C1D0E9F8",
      "uavops.cor.3b9d2f0e8c7a41d6b5e4f3a2c1d0e9f8",
      `${MISSION_UID}.area`,
    ],
  },
  {
    k: "quo",
    source: quota,
    wrongType: "u-d-f",
    wrongUids: [
      MISSION_UID,
      "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9",
      "uavops.quo.5E676C1DC2EA6269DAE2717474B9BF9E",
      "uavops.asg.5e676c1dc2ea6269dae2717474b9bf9e",
    ],
  },
  {
    k: "asg",
    source: assignment,
    wrongType: "u-d-f",
    wrongUids: [
      MISSION_UID,
      "uavops.asg.ccf75384175048f99e25d804d381106",
      "uavops.quo.ccf75384175048f99e25d804d3811066",
    ],
  },
  {
    k: "dec",
    source: decline,
    wrongType: "u-d-f",
    wrongUids: [
      MISSION_UID,
      "uavops.dec.ccf75384175048f99e25d804d381106",
      "uavops.dec.CCF75384175048F99E25D804D3811066",
      "uavops.asg.ccf75384175048f99e25d804d3811066",
    ],
  },
  {
    k: "trk",
    source: track,
    wrongType: "a-f-G-U-C",
    wrongUids: [""],
  },
])("kind $k", ({ k, source, wrongType, wrongUids }) => {
  test("reads", async () => {
    expect(await readUavops(source)).not.toBeNull();
  });

  test("is read only from its own CoT type", async () => {
    expect(await readUavops({ ...source, type: wrongType })).toBeNull();
  });

  test.each(wrongUids)("is read only from its own uid grammar, not %j", async (uid) => {
    expect(await readUavops({ ...source, uid })).toBeNull();
  });

  test("is not read when v is not 1", async () => {
    expect(await readUavops(swap(source, 'v="1"', 'v="2"'))).toBeNull();
    expect(await readUavops(swap(source, 'v="1"', 'v="01"'))).toBeNull();
    expect(await readUavops(swap(source, 'v="1"', ""))).toBeNull();
  });

  test("ignores an attribute it does not know", async () => {
    const item = await readUavops(source);
    expect(item).not.toBeNull();
    expect(await readUavops(swap(source, 'v="1"', 'zz="whatever" v="1"'))).toEqual(item);
    expect(await readUavops(swap(source, 'v="1"', 'v="1" zz="a|b&#10;c"'))).toEqual(item);
  });

  test("is not read as a kind the desk does not take", async () => {
    for (const other of ["aw", "tm", "xyz", ""]) {
      expect(await readUavops(swap(source, `k="${k}"`, `k="${other}"`))).toBeNull();
    }
  });
});

describe("the kinds that are not on the two feeds", () => {
  test("a sortie circle gives null", async () => {
    // 19.8
    const circle = event({
      uid: `${MISSION_UID}.area`,
      type: "u-d-c-c",
      detail: `<contact callsign="Drone sortie 7, 0640 to 0740"/>
        <__uavops v="1" k="aw" n="7" kind="strike" st="exe" t0="1793162400" t1="1793166000" mod="1793162460"/>`,
    });
    expect(await readUavops(circle)).toBeNull();
  });

  test("a corridor card gives null, whatever its version: BattleOps's corridor reader takes it", async () => {
    expect(await readUavops(corridor)).toBeNull();
    expect(
      await readUavops(
        swap(corridor, 'v="1" k="cor"', 'v="2" k="cor" typ="road" day="0600-1800" tz="UTC"'),
      ),
    ).toBeNull();
  });

  test("a team card gives null", async () => {
    // 19.10
    const card = event({
      uid: "ANDROID-9f8e7d6c5b4a",
      type: "a-f-G-U-C",
      detail: `<__uavops v="1" k="tm" tm="1j-1" tst="rdy" stk="fpv7_fiber:3@8w,mavic_3:1@15" str="live/uas/KOIRA11" mod="1793200000"/>`,
    });
    expect(await readUavops(card)).toBeNull();
  });

  test("an event with no __uavops element gives null", async () => {
    expect(
      await readUavops(event({ uid: "u", type: "b-m-r", detail: '<contact callsign="x"/>' })),
    ).toBeNull();
    expect(await readUavops(event({ uid: "u", type: "b-m-r", detail: "" }))).toBeNull();
  });
});

describe("the element's rules", () => {
  const attributes = (count: number) =>
    Array.from({ length: count }, (_, i) => `u${i}="1"`).join(" ");

  test("a malformed known attribute drops the whole element", async () => {
    for (const [from, to] of [
      ['kind="strike"', 'kind="bomb"'],
      ['st="exe"', 'st=""'],
      ['pri="high"', 'pri="urgent"'],
      ['team="1j-2"', 'team="1j 2"'],
      ['eq="fpv7_fiber"', 'eq="FPV7"'],
      ['rng="8.0"', 'rng="0.0"'],
      ['rng="8.0"', 'rng="1000"'],
      ['rng="8.0"', 'rng="8.55"'],
      ['wx="go"', 'wx="GO"'],
      [`lnk="${REQUEST_ID}"`, 'lnk="a/b"'],
      ['req="KILO-4"', 'req="KILO|4"'],
      ['req="KILO-4"', 'req="KILO​4"'],
      ['req="KILO-4"', 'req="KILO\u{1f600}"'],
      ['req="KILO-4"', 'req=""'],
    ]) {
      expect(
        await readUavops(swap(mission, from as string, to as string)),
        `${from} to ${to}`,
      ).toBeNull();
    }
  });

  test("a required attribute that is missing drops the element", async () => {
    for (const name of ["n", "kind", "st", "t0", "t1", "mod"]) {
      const bare = mission.detail.replace(new RegExp(`\\s${name}="[^"]*"`), "");
      expect(await readUavops({ ...mission, detail: bare }), name).toBeNull();
    }
  });

  test("a control character through a character reference is malformed", async () => {
    expect(await readUavops(swap(mission, 'req="KILO-4"', 'req="KILO&#10;4"'))).toBeNull();
  });

  test("the reserved band is ignored, whatever it holds", async () => {
    expect(await readUavops(swap(mission, 'v="1"', 'v="1" band="no way, not valid"'))).toEqual(
      missionItem,
    );
  });

  test("28 attributes are read, 29 drop the element", async () => {
    const base = 18;
    expect(await readUavops(swap(mission, 'v="1"', `${attributes(28 - base)} v="1"`))).toEqual(
      missionItem,
    );
    expect(await readUavops(swap(mission, 'v="1"', `${attributes(29 - base)} v="1"`))).toBeNull();
  });

  test("a value of 64 characters is read, 65 drop the element, even on an attribute it does not know", async () => {
    expect(await readUavops(swap(mission, 'v="1"', `zz="${"a".repeat(64)}" v="1"`))).toEqual(
      missionItem,
    );
    expect(await readUavops(swap(mission, 'v="1"', `zz="${"a".repeat(65)}" v="1"`))).toBeNull();
  });

  test("a text value over its own cap drops the element", async () => {
    expect(await readUavops(swap(mission, 'by="KOIRA11"', `by="${"a".repeat(24)}"`))).toMatchObject(
      {
        k: "mis",
      },
    );
    expect(await readUavops(swap(mission, 'by="KOIRA11"', `by="${"a".repeat(25)}"`))).toBeNull();
    expect(await readUavops(swap(mission, 'by="KOIRA11"', `by="${"a".repeat(66)}"`))).toBeNull();
  });

  describe("epochs", () => {
    const timeS = mission.time / 1000;
    const modAt = (seconds: number) => swap(mission, 'mod="1793162460"', `mod="${seconds}"`);

    test("are read 30 days before and after the event's time, no further", async () => {
      expect(await readUavops(modAt(timeS - 30 * DAY))).toMatchObject({
        modified: timeS - 30 * DAY,
      });
      expect(await readUavops(modAt(timeS + 30 * DAY))).toMatchObject({
        modified: timeS + 30 * DAY,
      });
      expect(await readUavops(modAt(timeS - 30 * DAY - 1))).toBeNull();
      expect(await readUavops(modAt(timeS + 30 * DAY + 1))).toBeNull();
    });

    test("count for a window's ends too", async () => {
      const window = (start: number, end = start + 3600) =>
        swap(swap(mission, 't0="1793162400"', `t0="${start}"`), 't1="1793166000"', `t1="${end}"`);
      expect(await readUavops(window(timeS - 29 * DAY))).toMatchObject({ start: timeS - 29 * DAY });
      expect(await readUavops(window(timeS + 29 * DAY))).toMatchObject({ start: timeS + 29 * DAY });
      expect(await readUavops(window(timeS - 31 * DAY))).toBeNull();
      expect(await readUavops(window(timeS + 31 * DAY))).toBeNull();

      // One end outside, in windows of two minutes, so the mission's length rule never refuses
      // them: only the epoch window does. The same windows with both ends inside are read.
      const late = timeS + 30 * DAY;
      const early = timeS - 30 * DAY;
      expect(await readUavops(window(late - 120, late))).toMatchObject({ end: late });
      expect(await readUavops(window(early, early + 120))).toMatchObject({ start: early });
      expect(await readUavops(window(late - 60, late + 60))).toBeNull();
      expect(await readUavops(window(early - 60, early + 60))).toBeNull();
    });

    test("with a leading zero, a sign, a fraction, a hex or a non-ASCII digit are malformed", async () => {
      // Each bad value is built from the attribute's own value, so only the grammar can refuse it.
      for (const [name, value] of [
        ["mod", "1793162460"],
        ["t0", "1793162400"],
        ["t1", "1793166000"],
      ]) {
        for (const bad of [
          `0${value}`,
          `+${value}`,
          `${value}.0`,
          "0x6AD73BA0",
          "١٧٩٣١٦٢٤٦٠",
          "",
          ` ${value}`,
          "0",
        ]) {
          expect(
            await readUavops(swap(mission, `${name}="${value}"`, `${name}="${bad}"`)),
            `${name} ${bad}`,
          ).toBeNull();
        }
      }
    });

    test("a mission's end lies after its start and at most a day on", async () => {
      expect(await readUavops(swap(mission, 't1="1793166000"', 't1="1793162401"'))).toMatchObject({
        end: 1793162401,
      });
      expect(
        await readUavops(swap(mission, 't1="1793166000"', `t1="${1793162400 + DAY}"`)),
      ).toMatchObject({ end: 1793162400 + DAY });
      expect(
        await readUavops(swap(mission, 't1="1793166000"', `t1="${1793162400 + DAY + 1}"`)),
      ).toBeNull();
      expect(await readUavops(swap(mission, 't1="1793166000"', 't1="1793162400"'))).toBeNull();
      expect(await readUavops(swap(mission, 't1="1793166000"', 't1="1793162399"'))).toBeNull();
    });

    test("a quota's hours are at most 7 days", async () => {
      expect(
        await readUavops(swap(quota, 't1="1793203200"', `t1="${1793160000 + 7 * DAY}"`)),
      ).toMatchObject({ k: "quo" });
      expect(
        await readUavops(swap(quota, 't1="1793203200"', `t1="${1793160000 + 7 * DAY + 1}"`)),
      ).toBeNull();
    });

    test("an event time that is no time drops the item", async () => {
      for (const time of [Number.NaN, 0, -5, 1.5, Number.POSITIVE_INFINITY]) {
        expect(await readUavops({ ...mission, time })).toBeNull();
      }
    });
  });

  describe("whole numbers", () => {
    test("with a leading zero are malformed", async () => {
      for (const [from, to] of [
        ['n="7"', 'n="07"'],
        ['n="7"', 'n="007"'],
        ['n="7"', 'n="0"'],
        ['n="7"', 'n="1000"'],
        ['v="1"', 'v="1" alt="00"'],
        ['v="1"', 'v="1" alt="01"'],
        ['v="1"', 'v="1" alt="1001"'],
        ['v="1"', 'v="1" alt="-1"'],
        ['v="1"', 'v="1" alt="1.5"'],
        ['v="1"', 'v="1" loi="241"'],
        ['v="1"', 'v="1" finds="100"'],
        ['v="1"', 'v="1" finds="٣"'],
      ]) {
        expect(
          await readUavops(swap(mission, from as string, to as string)),
          `${from} to ${to}`,
        ).toBeNull();
      }
      expect(await readUavops(swap(quota, 'n="3"', 'n="03"'))).toBeNull();
      expect(await readUavops(swap(quota, 'n="3"', 'n="100"'))).toBeNull();
      expect(await readUavops(swap(quota, 'n="3"', 'n="0"'))).toBeNull();
    });

    test("at their ends are read, and a zero alone is zero", async () => {
      expect(
        await readUavops(swap(mission, 'v="1"', 'v="1" alt="0" loi="0" finds="0"')),
      ).toMatchObject({
        altitude: 0,
        loiter: 0,
        finds: 0,
      });
      expect(
        await readUavops(swap(mission, 'v="1"', 'v="1" alt="1000" loi="240" finds="99"')),
      ).toMatchObject({ altitude: 1000, loiter: 240, finds: 99 });
      expect(await readUavops(swap(mission, 'n="7"', 'n="999"'))).toMatchObject({ number: 999 });
      expect(await readUavops(swap(quota, 'n="3"', 'n="99"'))).toMatchObject({ perDay: 99 });
    });
  });
});

describe("the stated exceptions", () => {
  test("a bad cmt keeps the item with no comment", async () => {
    for (const cmt of ["a|b", "a&#10;b", "", "x".repeat(141), "\u{1f600}", "a\u200bb"]) {
      const item = await readUavops(swap(mission, 'v="1"', `v="1" cmt="${cmt}"`));
      expect(item, JSON.stringify(cmt)).toEqual(missionItem);
    }
  });

  test("a cmt is read to 140 characters, past the 64 of other values", async () => {
    expect(await readUavops(swap(mission, 'v="1"', 'v="1" cmt="Hit, two seen"'))).toMatchObject({
      comment: "Hit, two seen",
    });
    expect(
      await readUavops(swap(mission, 'v="1"', `v="1" cmt="${"x".repeat(140)}"`)),
    ).toMatchObject({
      comment: "x".repeat(140),
    });
  });

  test("a missing pri reads as normal", async () => {
    const item = await readUavops(swap(mission, 'pri="high" ', ""));
    expect(item).toEqual({ ...missionItem, priority: "normal" });
    expect(await readUavops(swap(mission, 'pri="high"', 'pri="low"'))).toMatchObject({
      priority: "low",
    });
  });
});

describe("a mission's everything else", () => {
  test("every optional attribute is read", async () => {
    const full = swap(
      swap(
        mission,
        'rng="8.0"',
        'rng="8.5" alt="120" loi="15" uas="ANDROID-djiUAS:1" res="hit" src="rep" cby="KOIRA12" finds="2" reason="wx" cmt="Two seen, one hit"',
      ),
      "</remarks>",
      "\nBring the second drone.\nAnd batteries.</remarks>",
    );
    expect(await readUavops(full)).toEqual({
      ...missionItem,
      range: 8.5,
      altitude: 120,
      loiter: 15,
      track: "ANDROID-djiUAS:1",
      result: "hit",
      source: "rep",
      observer: "KOIRA12",
      finds: 2,
      reason: "wx",
      comment: "Two seen, one hit",
      note: "Bring the second drone.\nAnd batteries.",
    });
  });

  test("the note is remarks from line 3, and none without one", async () => {
    expect(await readUavops(mission)).toEqual(missionItem);
    expect(
      await readUavops({
        ...mission,
        detail: mission.detail.replace(
          /<remarks>[\s\S]*<\/remarks>/,
          "<remarks>280641OCT26</remarks>",
        ),
      }),
    ).toEqual(missionItem);
  });

  test("a link that is no named position on Earth is left out of the route", async () => {
    const odd = swap(
      mission,
      "<link_attr",
      `<link type="b-m-p-w" callsign="Far" point="91.000000,24.9"/><link type="b-m-p-w" callsign="Bad" point="north,east"/><link type="b-m-p-w" point="60.1,24.1"/><link type="b-m-r" callsign="Other" point="60.1,24.1"/><link_attr`,
    );
    expect(await readUavops(odd)).toEqual(missionItem);
  });

  describe("a route point with a height", () => {
    const withLink = (point: string) =>
      swap(
        mission,
        "<link_attr",
        `<link type="b-m-p-w" relation="c" callsign="Extra" point="${point}"/><link_attr`,
      );

    test("is read without it", async () => {
      for (const point of [
        "60.1,24.1,5",
        "60.100000,24.100000,152.4",
        "60.1,24.1,-3",
        "60.1,24.1,0",
        // Java writes 1000.0, but the grammar allows an exponent.
        "60.1,24.1,1e3",
      ]) {
        expect(await readUavops(withLink(point)), point).toEqual({
          ...missionItem,
          points: [...missionItem.points, { name: "Extra", lat: 60.1, lon: 24.1 }],
        });
      }
    });

    test("is left out when it has a fourth part, or a third that is no number", async () => {
      for (const point of [
        "60.1,24.1,5,6",
        "60.1,24.1,",
        "60.1,24.1,high",
        "60.1,24.1,NaN",
        "60.1,24.1,5 ",
        `60.1,24.1,${"9".repeat(50)}`,
        `60.1,24.1,${"9".repeat(100_000)}`,
      ]) {
        expect(await readUavops(withLink(point)), point.slice(0, 40)).toEqual(missionItem);
      }
    });
  });

  describe("a route point's numbers, as Java writes a double", () => {
    const withLink = (point: string) =>
      swap(
        mission,
        "<link_attr",
        `<link type="b-m-p-w" relation="c" callsign="Extra" point="${point}"/><link_attr`,
      );
    const extra = (lat: number, lon: number) => ({
      ...missionItem,
      points: [...missionItem.points, { name: "Extra", lat, lon }],
    });

    test("are read with up to 17 fraction digits", async () => {
      expect(await readUavops(withLink("60.123456789012345,24.987654321098765"))).toEqual(
        extra(Number("60.123456789012345"), Number("24.987654321098765")),
      );
    });

    test("are read with an exponent: 5.0E-4 is 0.0005", async () => {
      expect(await readUavops(withLink("5.0E-4,24.9"))).toEqual(extra(0.0005, 24.9));
      expect(await readUavops(withLink("6.0E1,24.9"))).toEqual(extra(60, 24.9));
      expect(await readUavops(withLink("6.0e1,-2.49E1"))).toEqual(extra(60, -24.9));
    });

    test("are read in a height with an exponent, which is left out", async () => {
      expect(await readUavops(withLink("60.1,24.9,1.5E2"))).toEqual(extra(60.1, 24.9));
      expect(await readUavops(withLink("60.1,24.9,-1.2345678901234567E-123"))).toEqual(
        extra(60.1, 24.9),
      );
    });

    test("leave the point out when a number is not finite or off Earth", async () => {
      for (const point of ["60.1,24.9,1e999", "1e999,24.9", "60.1,-1e999", "91,24.9", "60.1,181"]) {
        expect(await readUavops(withLink(point)), point).toEqual(missionItem);
      }
    });

    test("leave the point out when a number is not a Java double", async () => {
      for (const point of [
        "NaN,24.9",
        "60.1,Infinity",
        "60.1,24.9,-Infinity",
        ",24.9",
        "60.1,",
        "+60.1,24.9",
        "60.1,+24.9",
        "60.1,24.9,+5",
        "0x3C,24.9",
        "60.1,24.9,0x1F",
        ".,24.9",
        ".5,24.9",
        "60.,24.9",
        "E,24.9",
        "60.1,24.9,E",
        "60.1,24.9,1E",
        "60.1,24.9,1E+2",
        "60.1,24.9,1E1000",
        "60.123456789012345678,24.9",
        "12345678901,24.9",
      ]) {
        expect(await readUavops(withLink(point)), point).toEqual(missionItem);
      }
    });
  });
});

describe("a quota's holder", () => {
  // A quota's uid is `uavops.quo.` and the first 32 hex of the SHA-256 of `<to>|<on>`, computed outside the code under test.
  const quotaFor = (to: string, uid: string) =>
    swap({ ...quota, uid }, 'to="KILO-4"', `to="${to}"`);

  test("is a callsign without comma or space, or an ORBAT id", async () => {
    expect(
      await readUavops(quotaFor("KILO-4", "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e")),
    ).toMatchObject({
      to: "KILO-4",
    });
    expect(
      await readUavops(quotaFor("KILO-5", "uavops.quo.08430ce53b33d61a6015da6907c0f1ed")),
    ).toMatchObject({
      to: "KILO-5",
    });
    expect(
      await readUavops(quotaFor("1j-2", "uavops.quo.714bd982d144859326992291ba53eefd")),
    ).toMatchObject({
      to: "1j-2",
    });
  });

  test("is an ORBAT id of up to 32 characters when it is no callsign", async () => {
    // 26 characters.
    expect(
      await readUavops(
        quotaFor("1k-1j-2r-uav-team-alpha-01", "uavops.quo.e8260ec47e8e678b74489dff38b71202"),
      ),
    ).toMatchObject({ to: "1k-1j-2r-uav-team-alpha-01" });
    // 25 characters, over a callsign's 24 and within an id's 32.
    expect(
      await readUavops(quotaFor("K".repeat(25), "uavops.quo.4e479587c67b9fe6b53607c659409354")),
    ).toMatchObject({ to: "K".repeat(25) });
  });

  test("is a callsign that is no ORBAT id", async () => {
    expect(
      await readUavops(quotaFor("\u00c4ij\u00e4-5", "uavops.quo.a18f4ca05f43520a4773fc30c5d8699c")),
    ).toMatchObject({ k: "quo", to: "\u00c4ij\u00e4-5" });
    expect(
      await readUavops(quotaFor("KOIRA/11", "uavops.quo.a158502d14fb8c6369e252c04402f85f")),
    ).toMatchObject({ k: "quo", to: "KOIRA/11" });
  });

  test("is neither when it is 33 characters of an id, or has a comma or a space", async () => {
    // Each uid is the hash of its own `<to>|1j-2`, so the hash check passes and only the holder's grammar can refuse these.
    for (const [to, uid] of [
      ["K".repeat(33), "uavops.quo.c078dac6e05e3f280dfa8b8c42d39ae6"],
      [`${"K".repeat(12)} ${"K".repeat(12)}`, "uavops.quo.e8a316ffeb44afb0043b5f4bd022e05f"],
      ["KILO 4", "uavops.quo.1ee7341c94fc8923442f26e4abd9ab0e"],
      ["KILO\u00a04", "uavops.quo.a91da8fc09bacc611b4bc04d258463ce"],
      ["KILO,4", "uavops.quo.1783678eb3f95eb3a3667f6ce05adc3f"],
      ["", "uavops.quo.db9a8b9bbc0d686f9113b46b19606cfe"],
    ] as const) {
      expect(await readUavops(quotaFor(to, uid)), JSON.stringify(to)).toBeNull();
    }
  });

  test("is read only under the uid that is the hash of its key", async () => {
    for (const uid of [
      "uavops.quo.00000000000000000000000000000000",
      "uavops.asg.5e676c1dc2ea6269dae2717474b9bf9e",
    ]) {
      expect(await readUavops({ ...quota, uid }), uid).toBeNull();
    }
    expect(
      await readUavops({ ...assignment, uid: "uavops.asg.00000000000000000000000000000000" }),
    ).toBeNull();
  });
});

describe("the hash of a quota's and an assignment's uid", () => {
  test("a quota whose to or on was changed while the uid stayed is null", async () => {
    expect(await readUavops(swap(quota, 'to="KILO-4"', 'to="KILO-5"'))).toBeNull();
    expect(await readUavops(swap(quota, 'on="1j-2"', 'on="1j-3"'))).toBeNull();
  });

  test("a quota whose to and on were changed together with the uid is read", async () => {
    expect(
      await readUavops(
        swap(
          { ...quota, uid: "uavops.quo.b4851b2973e2368da8d76b0a31768667" },
          'on="1j-2"',
          'on="1j-3"',
        ),
      ),
    ).toMatchObject({ k: "quo", on: "1j-3" });
  });

  test("an assignment whose lnk was changed while the uid stayed is null", async () => {
    expect(
      await readUavops(swap(assignment, `lnk="${REQUEST_ID}"`, `lnk="${OTHER_REQUEST_ID}"`)),
    ).toBeNull();
  });

  test("an assignment whose lnk and uid were changed together is read", async () => {
    expect(
      await readUavops(
        swap(
          { ...assignment, uid: "uavops.asg.85c994f0445852677e952dd3acca9d7f" },
          `lnk="${REQUEST_ID}"`,
          `lnk="${OTHER_REQUEST_ID}"`,
        ),
      ),
    ).toMatchObject({ k: "asg", requestId: OTHER_REQUEST_ID });
  });

  test("a uid in the wrong grammar is refused before any hash is computed", async () => {
    const digest = vi.spyOn(crypto.subtle, "digest");
    try {
      expect(
        await readUavops({ ...quota, uid: "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9" }),
      ).toBeNull();
      expect(await readUavops({ ...assignment, uid: "uavops.asg.XYZ" })).toBeNull();
      expect(digest).not.toHaveBeenCalled();
      expect(await readUavops(quota)).not.toBeNull();
      expect(digest).toHaveBeenCalledTimes(1);
    } finally {
      digest.mockRestore();
    }
  });

  test("a digest that fails gives null, and the reader does not reject", async () => {
    const digest = vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("no digest"));
    try {
      await expect(readUavops(quota)).resolves.toBeNull();
      await expect(readUavops(assignment)).resolves.toBeNull();
      // The kinds that are not hashed do not need it.
      await expect(readUavops(mission)).resolves.toMatchObject({ k: "mis" });
    } finally {
      digest.mockRestore();
    }
  });
});

describe("a decline card", () => {
  test("is read into its item", async () => {
    expect(await readUavops(decline)).toEqual(declineItem);
  });

  test("is read from every reason, and no other", async () => {
    for (const reason of ["wx", "range", "eq", "busy", "other"]) {
      expect(await readUavops(swap(decline, 'reason="busy"', `reason="${reason}"`))).toMatchObject({
        k: "dec",
        reason,
      });
    }
    for (const bad of ["", "BUSY", "weather", "busy "]) {
      expect(await readUavops(swap(decline, 'reason="busy"', `reason="${bad}"`)), bad).toBeNull();
    }
  });

  test("is read only under the uid that is the hash of its request id", async () => {
    for (const uid of [
      "uavops.dec.00000000000000000000000000000000",
      // The assignment's uid is the same hash, under its own prefix.
      "uavops.asg.ccf75384175048f99e25d804d3811066",
      "uavops.dec.85c994f0445852677e952dd3acca9d7f",
    ]) {
      expect(await readUavops({ ...decline, uid }), uid).toBeNull();
    }
    expect(
      await readUavops(swap(decline, `lnk="${REQUEST_ID}"`, `lnk="${OTHER_REQUEST_ID}"`)),
    ).toBeNull();
    expect(
      await readUavops(
        swap(
          { ...decline, uid: "uavops.dec.85c994f0445852677e952dd3acca9d7f" },
          `lnk="${REQUEST_ID}"`,
          `lnk="${OTHER_REQUEST_ID}"`,
        ),
      ),
    ).toMatchObject({ k: "dec", requestId: OTHER_REQUEST_ID });
  });

  test("is not read when the type is not b-m-p-s-m", async () => {
    for (const type of ["b-m-p-s-p-i", "a-f-G-U-C", "b-m-r"]) {
      expect(await readUavops({ ...decline, type }), type).toBeNull();
    }
  });

  test("a required attribute that is missing or malformed drops the card", async () => {
    for (const name of ["lnk", "on", "reason", "by", "mod"]) {
      const bare = decline.detail.replace(new RegExp(`\\s${name}="[^"]*"`), "");
      expect(bare, name).not.toBe(decline.detail);
      expect(await readUavops({ ...decline, detail: bare }), name).toBeNull();
    }
    for (const [from, to] of [
      ['on="1j-2"', 'on="1j 2"'],
      ['on="1j-2"', `on="${"a".repeat(33)}"`],
      ['by="TEAM-2"', 'by=""'],
      ['by="TEAM-2"', `by="${"a".repeat(25)}"`],
      ['by="TEAM-2"', 'by="TEAM|2"'],
      ['mod="1793161620"', 'mod="01793161620"'],
      ['mod="1793161620"', 'mod="soon"'],
      ['mod="1793161620"', 'mod=""'],
      // More than 30 days from the event's time.
      ['mod="1793161620"', `mod="${1793161620 + 31 * DAY}"`],
      ['mod="1793161620"', `mod="${1793161620 - 31 * DAY}"`],
    ]) {
      expect(
        await readUavops(swap(decline, from as string, to as string)),
        `${from} ${to}`,
      ).toBeNull();
    }
  });

  test("ignores an attribute it does not know, and a digest that fails gives null", async () => {
    expect(await readUavops(swap(decline, 'v="1"', 'zz="x" v="1"'))).toEqual(declineItem);
    const digest = vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("no digest"));
    try {
      await expect(readUavops(decline)).resolves.toBeNull();
    } finally {
      digest.mockRestore();
    }
  });
});

describe("a drone marker", () => {
  test("is read from another publisher's air track naming a mission", async () => {
    const other = { ...track, uid: "ANDROID-djiUAS:1", type: "a-h-A-M-F" };
    expect(await readUavops(other)).toMatchObject({
      k: "trk",
      uid: "ANDROID-djiUAS:1",
      mission: MISSION_UID,
    });
    expect(await readUavops({ ...track, type: "a-u-A" })).toMatchObject({ k: "trk" });
    expect(await readUavops({ ...track, type: "a-n-A-C" })).toMatchObject({ k: "trk" });
  });

  test("is read from another publisher's air track whatever the length of its uid, but not from an empty one", async () => {
    for (const uid of ["u".repeat(64), "u".repeat(65), "u".repeat(10_000)]) {
      expect(await readUavops({ ...track, uid }), String(uid.length)).toMatchObject({
        k: "trk",
        uid,
        mission: MISSION_UID,
      });
    }
    expect(await readUavops({ ...track, uid: "" })).toBeNull();
  });

  test("is read only from an air track", async () => {
    for (const type of ["a-f-G-U-C", "a-f-AB", "a-x-A", "a-f-a", "b-m-r", ""]) {
      expect(await readUavops({ ...track, type }), type).toBeNull();
    }
  });

  test("on its own uid names its own mission and no other", async () => {
    const other = "uavops.00000000000000000000000000000000";
    expect(await readUavops(swap(track, `m="${MISSION_UID}"`, `m="${other}"`))).toBeNull();
    expect(await readUavops({ ...track, uid: `${other}.drone` })).toBeNull();
    expect(
      await readUavops({
        ...track,
        uid: `${other}.drone`,
        detail: track.detail.replace(MISSION_UID, other),
      }),
    ).toMatchObject({ mission: other });
  });

  test("names a mission uid: no m, or another text, drops it", async () => {
    for (const m of ["", "uavops.cor.8e1f4a7b2c9d40e6a3b5c7d9e1f20314", "uavops.3b9d2f0e", "x"]) {
      expect(await readUavops(swap(track, `m="${MISSION_UID}"`, `m="${m}"`)), m).toBeNull();
    }
    expect(
      await readUavops({ ...track, detail: track.detail.replace(` m="${MISSION_UID}"`, "") }),
    ).toBeNull();
  });

  test("has no height when the drone sent none", async () => {
    expect(await readUavops({ ...track, hae: 9_999_999 })).toEqual({
      ...trackItem,
      hae: undefined,
    });
    expect(await readUavops({ ...track, hae: Number.NaN })).toEqual({
      ...trackItem,
      hae: undefined,
    });
    expect(await readUavops({ ...track, hae: -3.5 })).toMatchObject({ hae: -3.5 });
  });

  test("has no point off Earth, and stays", async () => {
    expect(await readUavops({ ...track, lat: 91 })).toEqual({ ...trackItem, point: undefined });
    expect(await readUavops({ ...track, lon: Number.NaN })).toEqual({
      ...trackItem,
      point: undefined,
    });
  });

  test("reads a stale from 30 days before the event's time to its time, else none", async () => {
    const timeS = track.time / 1000;
    const stale = (seconds: string) =>
      readUavops(swap(track, `m="${MISSION_UID}"`, `m="${MISSION_UID}" stale="${seconds}"`));
    expect(await stale(String(timeS - 120))).toMatchObject({ stale: timeS - 120 });
    expect(await stale(String(timeS))).toMatchObject({ stale: timeS });
    expect(await stale(String(timeS - 30 * DAY))).toMatchObject({ stale: timeS - 30 * DAY });
    expect(await stale(String(timeS + 1))).toEqual(trackItem);
    expect(await stale(String(timeS - 30 * DAY - 1))).toEqual(trackItem);
    expect(await stale("soon")).toEqual(trackItem);
    expect(await stale("0")).toEqual(trackItem);
  });
});

describe("whatever arrives", () => {
  test("never throws, and gives null", async () => {
    const hostile: CotEvent[] = [
      { ...mission, detail: "<<<" },
      { ...mission, detail: "<__uavops" },
      { ...mission, detail: `${mission.detail}</detail><detail>` },
      { ...mission, detail: `<!DOCTYPE x [<!ENTITY e "boo">]>${mission.detail}` },
      { ...mission, detail: `<parsererror/>${mission.detail}` },
      { ...mission, detail: mission.detail + (/<__uavops[^>]*>/.exec(mission.detail)?.[0] ?? "") },
      { ...mission, detail: `<x>${mission.detail}</x>` },
      { ...mission, detail: "\u0000" },
      { ...mission, detail: '<__uavops v="1" k="mis" a="&unknown;"/>' },
      { ...mission, uid: "" },
      { ...mission, type: "" },
      { ...mission, detail: "a".repeat(200_000) },
      { ...mission, detail: undefined as unknown as string },
      { ...mission, uid: undefined as unknown as string },
      { ...mission, type: undefined as unknown as string },
      {} as CotEvent,
    ];
    for (const source of hostile) {
      await expect(readUavops(source)).resolves.toBeNull();
    }
  });

  test("a second __uavops element makes the item ambiguous: null", async () => {
    expect(
      await readUavops(swap(mission, "<archive/>", '<__uavops v="1" k="mis"/><archive/>')),
    ).toBeNull();
  });

  test("very long values give null, and a very long cmt reads as none", async () => {
    const long = "9".repeat(100_000);
    expect(await readUavops(swap(mission, 'req="KILO-4"', `req="${long}"`))).toBeNull();
    expect(await readUavops(swap(mission, 'mod="1793162460"', `mod="${long}"`))).toBeNull();
    expect(await readUavops(swap(mission, 'n="7"', `n="${long}"`))).toBeNull();
    expect(
      await readUavops(swap(mission, 'v="1"', `v="1" cmt="${"\u0301".repeat(100_000)}"`)),
    ).toEqual(missionItem);
  });
});
