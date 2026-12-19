// @vitest-environment happy-dom
// The events below are constructed, not captured. They are the examples of formats.md section 19, built from the
// rules of sections 11 to 14, so a field the sources leave open (O11, O13) is a placeholder, not something a phone sent.
import { describe, expect, test } from "vitest";
import type { CotEvent } from "../../../tak/cot.ts";
import { readOdmain } from "./odmain.ts";

const event = (
  fields: Pick<CotEvent, "uid" | "type" | "detail"> & Partial<CotEvent>,
): CotEvent => ({
  how: "h-e",
  time: Date.parse("2026-10-28T04:15:00Z"),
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

const ODMAIN_MARK = "odmain-0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9";
const REQUEST_ID = "5f0c3a9e2b7d41c8a6e3f19b0d4c7e21";

// 19.1. `how` is not stated for marks (O13).
const mark = event({
  uid: ODMAIN_MARK,
  type: "a-h-G-U-C-I",
  detail: `
    <contact callsign="Bunker"/>
    <remarks>280614OCT26</remarks>
    <__milicon id="11061000141211000000"/>
    <__odmain v="1" k="obs" o="KILO-4" u="1k" t="1793160840"/>
    <link relation="p-p" uid="ANDROID-0a1b2c3d4e5f" type="a-f-G-U-C" parent_callsign="KILO-4" production_time="2026-10-28T04:15:00Z"/>
    <archive/>`,
});

const markItem = {
  k: "obs",
  uid: ODMAIN_MARK,
  name: "Bunker",
  point: { lat: 60.1699, lon: 24.9384 },
  owner: "KILO-4",
  unit: "1k",
  placedAt: 1793160840,
};

// 19.2.
const request = event({
  uid: `odmain-req-${REQUEST_ID}`,
  type: "b-m-p-s-m",
  detail: `
    <contact callsign="Drones: Bunker"/>
    <remarks>Strike, High, 2R/1J</remarks>
    <__odmain v="1" k="req" id="${REQUEST_ID}" r="fires"
              t="${ODMAIN_MARK}" to="fi.opendefence.atak.uavops"
              x="strike,high,u17ae801bd2" ts="1793160900" u="1k"/>
    <link relation="p-p" uid="ANDROID-0a1b2c3d4e5f" type="a-f-G-U-C" parent_callsign="KILO-4" production_time="2026-10-28T04:15:00Z"/>
    <archive/>`,
});

const requestItem = {
  k: "req",
  uid: `odmain-req-${REQUEST_ID}`,
  name: "Drones: Bunker",
  point: { lat: 60.1699, lon: 24.9384 },
  author: { callsign: "KILO-4", deviceUid: "ANDROID-0a1b2c3d4e5f" },
  note: "Strike, High, 2R/1J",
  id: REQUEST_ID,
  topic: "fires",
  target: ODMAIN_MARK,
  area: false,
  provider: "fi.opendefence.atak.uavops",
  choices: ["strike", "high", "u17ae801bd2"],
  askedAt: 1793160900,
  unit: "1k",
};

// 19.3, the assigner's `rcv` and the team's `acc`.
const received = event({
  uid: `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:22:00Z"),
  detail: `
    <contact callsign="Drones: Bunker Received"/>
    <remarks>Assigned 2R/1J</remarks>
    <__odmain v="1" k="ans" id="${REQUEST_ID}" s="rcv" l="Assigned 2R/1J" by="Drones"/>
    <link relation="p-p" uid="ANDROID-7c6b5a493827" type="a-f-G-U-C" parent_callsign="TOC-1" production_time="2026-10-28T04:22:00Z"/>
    <archive/>`,
});

const accepted = event({
  uid: `odmain-ans-${REQUEST_ID}-f845103a`,
  type: "b-m-p-s-m",
  time: Date.parse("2026-10-28T04:32:00Z"),
  detail: `
    <contact callsign="Drones: Bunker Accepted"/>
    <remarks>Planned: Strike 7, 0640</remarks>
    <__odmain v="1" k="ans" id="${REQUEST_ID}" s="acc" l="Planned: Strike 7, 0640" by="Drones"/>
    <link relation="p-p" uid="ANDROID-9f8e7d6c5b4a" type="a-f-G-U-C" parent_callsign="KOIRA11" production_time="2026-10-28T04:32:00Z"/>
    <archive/>`,
});

const answerItem = {
  k: "ans",
  point: { lat: 60.1699, lon: 24.9384 },
  id: REQUEST_ID,
  label: "Drones",
};

describe("the section 19 examples", () => {
  test.each([
    ["a target mark", mark, markItem],
    ["a fire request", request, requestItem],
    [
      "an answer, received",
      received,
      {
        ...answerItem,
        uid: `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
        name: "Drones: Bunker Received",
        state: "rcv",
        line: "Assigned 2R/1J",
      },
    ],
    [
      "an answer, accepted",
      accepted,
      {
        ...answerItem,
        uid: `odmain-ans-${REQUEST_ID}-f845103a`,
        name: "Drones: Bunker Accepted",
        state: "acc",
        line: "Planned: Strike 7, 0640",
      },
    ],
  ])("%s is read into its item", (_name, source, item) => {
    expect(readOdmain(source)).toEqual(item);
  });
});

describe.each([
  {
    k: "obs",
    source: mark,
    wrongType: "b-m-r",
    wrongUids: ["", "u".repeat(65)],
  },
  {
    k: "req",
    source: request,
    wrongType: "a-h-G-U-C-I",
    wrongUids: [
      "odmain-req-",
      "odmain-req-other",
      `odmain-req-${REQUEST_ID}0`,
      `ODMAIN-REQ-${REQUEST_ID}`,
      `odmain-ans-${REQUEST_ID}-b0b9bfc8`,
      REQUEST_ID,
    ],
  },
  {
    k: "ans",
    source: received,
    wrongType: "a-h-G-U-C-I",
    wrongUids: [
      `odmain-req-${REQUEST_ID}`,
      `odmain-ans-${REQUEST_ID}-zzzzzzzz`,
      `odmain-ans-${REQUEST_ID}-B0B9BFC8`,
      `odmain-ans-${REQUEST_ID}-b0b9bfc`,
      `odmain-ans-${REQUEST_ID}-b0b9bfc80`,
      `odmain-ans-${REQUEST_ID}b0b9bfc8`,
      "odmain-ans-other-b0b9bfc8",
      `odmain-ans-${REQUEST_ID}`,
    ],
  },
])("kind $k", ({ k, source, wrongType, wrongUids }) => {
  const item = readOdmain(source);

  test("reads", () => {
    expect(item).not.toBeNull();
  });

  test("is read only from its own CoT type", () => {
    expect(readOdmain({ ...source, type: wrongType })).toBeNull();
  });

  test.each(wrongUids)("is read only from its own uid grammar, not %j", (uid) => {
    expect(readOdmain({ ...source, uid })).toBeNull();
  });

  test("is not read when v is not 1", () => {
    expect(readOdmain(swap(source, 'v="1"', 'v="2"'))).toBeNull();
    expect(readOdmain(swap(source, 'v="1"', 'v="01"'))).toBeNull();
    expect(readOdmain(swap(source, 'v="1"', ""))).toBeNull();
  });

  test("ignores an attribute it does not know", () => {
    expect(readOdmain(swap(source, 'v="1"', 'zz="whatever" v="1"'))).toEqual(item);
    expect(readOdmain(swap(source, 'v="1"', 'v="1" zz="a|b&#10;c"'))).toEqual(item);
  });

  test("is not read as a kind the desk does not take", () => {
    for (const other of ["mis", "xyz", "snt", ""]) {
      expect(readOdmain(swap(source, `k="${k}"`, `k="${other}"`))).toBeNull();
    }
  });
});

describe("the CoT types of a mark", () => {
  test("are a point mark by affiliation, a control point, or a drawn area", () => {
    for (const type of [
      "a-f-G-U-C",
      "a-n-G",
      "a-u-A-M-F-Q",
      "a-h-G",
      "b-m-p-s-m",
      "u-d-r",
      "u-d-c-c",
      "u-d-c-e",
      "u-d-f",
    ]) {
      expect(readOdmain({ ...mark, type }), type).toMatchObject({ k: "obs" });
    }
  });

  test("are no other", () => {
    for (const type of [
      "a-x-G",
      "a-h",
      "b-m-r",
      "t-x-d-d",
      "u-d-p",
      "",
      `a-h-${"G".repeat(100)}`,
    ]) {
      expect(readOdmain({ ...mark, type }), type).toBeNull();
    }
  });

  test("a mark's uid has no stated grammar: any up to 64 characters is read", () => {
    expect(readOdmain({ ...mark, uid: "ANDROID-0a1b2c3d4e5f" })).toMatchObject({ k: "obs" });
    expect(readOdmain({ ...mark, uid: "my mark #1" })).toMatchObject({ k: "obs" });
    expect(readOdmain({ ...mark, uid: "u".repeat(64) })).toMatchObject({ k: "obs" });
  });
});

describe("an answer's uid", () => {
  test("ends in exactly 8 hex: a long tail is refused", () => {
    const prefix = `odmain-ans-${REQUEST_ID}-`;
    expect(readOdmain({ ...received, uid: `${prefix}b0b9bfc8` })).toMatchObject({ k: "ans" });
    expect(readOdmain({ ...received, uid: `${prefix}${"a".repeat(100_000)}` })).toBeNull();
    expect(readOdmain({ ...received, uid: `${prefix}b0b9bfc8${"0".repeat(100_000)}` })).toBeNull();
  });
});

describe("the element's rules", () => {
  const attributes = (count: number) =>
    Array.from({ length: count }, (_, i) => `u${i}="1"`).join(" ");

  test("a malformed known attribute drops the whole element", () => {
    for (const [source, from, to] of [
      [request, 'r="fires"', 'r="Fires"'],
      [request, 'r="fires"', 'r="1fires"'],
      [request, 'r="fires"', `r="${"a".repeat(17)}"`],
      [request, 'r="fires"', 'r=""'],
      [request, 'to="fi.opendefence.atak.uavops"', 'to="fi.opendefence"'],
      [request, 'to="fi.opendefence.atak.uavops"', 'to="Fi.opendefence.atak.uavops"'],
      [request, 'to="fi.opendefence.atak.uavops"', 'to="fi..atak.uavops"'],
      [request, 'to="fi.opendefence.atak.uavops"', 'to="fi.opendefence.atak.uavops."'],
      [request, 'to="fi.opendefence.atak.uavops"', `to="fi.opendefence.atak.${"u".repeat(29)}"`],
      [request, 'x="strike,high,u17ae801bd2"', 'x="a,b,c,d"'],
      [request, 'x="strike,high,u17ae801bd2"', 'x="strike,,high"'],
      [request, 'x="strike,high,u17ae801bd2"', 'x=""'],
      [request, 'x="strike,high,u17ae801bd2"', 'x="Strike"'],
      [request, 'x="strike,high,u17ae801bd2"', `x="${"a".repeat(17)}"`],
      [request, 'u="1k"', 'u="1 k"'],
      [request, 'v="1"', 'v="1" g="line"'],
      [request, `t="${ODMAIN_MARK}"`, 't="a b"'],
      [request, `t="${ODMAIN_MARK}"`, 't=""'],
      [request, `id="${REQUEST_ID}"`, `id="${"a".repeat(33)}"`],
      [received, 's="rcv"', 's="snt"'],
      [received, 's="rcv"', 's="RCV"'],
      [received, 'by="Drones"', 'by=""'],
      [mark, 'v="1"', 'v="1" a="walk"'],
      [mark, 'v="1"', 'v="1" n="12a"'],
      [mark, 'v="1"', 'v="1" h="360"'],
      [mark, 'v="1"', 'v="1" h="-1"'],
      [mark, 'u="1k"', 'u="a|b"'],
    ] as const) {
      expect(readOdmain(swap(source, from, to)), `${from} to ${to}`).toBeNull();
    }
  });

  test("a required attribute that is missing drops the element", () => {
    for (const [source, names] of [
      [request, ["id", "r", "t", "to"]],
      [received, ["id", "s", "l", "by"]],
    ] as const) {
      for (const name of names) {
        const bare = source.detail.replace(new RegExp(`\\s${name}="[^"]*"`), "");
        expect(readOdmain({ ...source, detail: bare }), name).toBeNull();
      }
    }
  });

  test("a request without ts, g, x, u or an author link is still read", () => {
    const bare = event({
      ...request,
      detail: `<__odmain v="1" k="req" id="${REQUEST_ID}" r="fires" t="${ODMAIN_MARK}" to="fi.opendefence.atak.uavops"/>`,
    });
    expect(readOdmain(bare)).toEqual({
      k: "req",
      uid: `odmain-req-${REQUEST_ID}`,
      point: { lat: 60.1699, lon: 24.9384 },
      id: REQUEST_ID,
      topic: "fires",
      target: ODMAIN_MARK,
      area: false,
      provider: "fi.opendefence.atak.uavops",
    });
  });

  test("a drawn area is named by g", () => {
    expect(readOdmain(swap(request, 'v="1"', 'v="1" g="area"'))).toMatchObject({ area: true });
  });

  test("16 attributes are read, 17 drop the element", () => {
    const base = 9;
    expect(readOdmain(swap(request, 'v="1"', `${attributes(16 - base)} v="1"`))).toEqual(
      requestItem,
    );
    expect(readOdmain(swap(request, 'v="1"', `${attributes(17 - base)} v="1"`))).toBeNull();
    expect(readOdmain(swap(mark, 'v="1"', `${attributes(11)} v="1"`))).toEqual(markItem);
    expect(readOdmain(swap(mark, 'v="1"', `${attributes(12)} v="1"`))).toBeNull();
    expect(readOdmain(swap(received, 'v="1"', `${attributes(10)} v="1"`))).toMatchObject({
      k: "ans",
    });
    expect(readOdmain(swap(received, 'v="1"', `${attributes(11)} v="1"`))).toBeNull();
  });

  test("a value of 64 characters is read, 65 drop the element, even on an attribute it does not know", () => {
    expect(readOdmain(swap(request, 'v="1"', `zz="${"a".repeat(64)}" v="1"`))).toEqual(requestItem);
    expect(readOdmain(swap(request, 'v="1"', `zz="${"a".repeat(65)}" v="1"`))).toBeNull();
    expect(readOdmain(swap(mark, 'v="1"', `zz="${"a".repeat(65)}" v="1"`))).toBeNull();
    expect(readOdmain(swap(received, 'v="1"', `zz="${"a".repeat(65)}" v="1"`))).toBeNull();
  });

  test("a text value over its own cap drops the element", () => {
    const line = (length: number) =>
      swap(received, 'l="Assigned 2R/1J"', `l="${"a".repeat(length)}"`);
    expect(readOdmain(line(48))).toMatchObject({ line: "a".repeat(48) });
    expect(readOdmain(line(49))).toBeNull();
    expect(readOdmain(swap(received, 'by="Drones"', `by="${"a".repeat(24)}"`))).toMatchObject({
      k: "ans",
    });
    expect(readOdmain(swap(received, 'by="Drones"', `by="${"a".repeat(25)}"`))).toBeNull();
    expect(readOdmain(swap(mark, 'o="KILO-4"', `o="${"a".repeat(25)}"`))).toBeNull();
    expect(readOdmain(swap(mark, 'o="KILO-4"', `o="${"a".repeat(24)}"`))).toMatchObject({
      owner: "a".repeat(24),
    });
  });

  describe("text", () => {
    // `o` of a mark is read as `text`; `l` and `by` of an answer as `strictText`.
    const owner = (value: string) => readOdmain(swap(mark, 'o="KILO-4"', `o="${value}"`));
    const line = (value: string) =>
      readOdmain(swap(received, 'l="Assigned 2R/1J"', `l="${value}"`));
    const label = (value: string) => readOdmain(swap(received, 'by="Drones"', `by="${value}"`));

    test("is read as it is", () => {
      expect(owner("Äijä-5 ö")).toMatchObject({ owner: "Äijä-5 ö" });
      expect(owner("e\u0301\u0302x")).toMatchObject({ owner: "e\u0301\u0302x" });
      expect(line("Äijä-5 ö")).toMatchObject({ line: "Äijä-5 ö" });
      expect(label("e\u0301\u0302x")).toMatchObject({ label: "e\u0301\u0302x" });
    });

    test.each([
      ["a pipe", "KILO|4"],
      ["a control character", "KILO&#10;4"],
      ["an emoji", "KILO\u{1f600}"],
      // U+0600 ARABIC NUMBER SIGN is a format character and draws something, so only that rule refuses it.
      ["a format character", "KILO\u06004"],
    ])("of the mark's owner, with %s, is malformed", (_name, value) => {
      expect(owner(value)).toBeNull();
    });

    test.each([
      ["a line separator", "KILO\u20284"],
      ["a private-use character", "KILO\ue0004"],
      ["an unassigned code point", "KILO\u03784"],
      ["a noncharacter", "KILO\ufdd04"],
      ["a filler", "KILO\u31644"],
      ["a braille blank", "KILO\u28004"],
      ["an object replacement character", "KILO\ufffc4"],
      ["three combining marks in a row", "e\u0301\u0302\u0303"],
      ["a combining mark first", "\u0301KILO"],
      ["only spaces", "   "],
      ["only marks and spaces", " \u0301"],
    ])("of the mark's owner, with %s, still reads", (_name, value) => {
      expect(owner(value)).toMatchObject({ owner: value });
    });

    test.each([
      ["a pipe", "KILO|4"],
      ["a control character", "KILO&#10;4"],
      ["an emoji", "KILO\u{1f600}"],
      ["a format character", "KILO\u06004"],
      ["a line separator", "KILO\u20284"],
      ["a private-use character", "KILO\ue0004"],
      ["an unassigned code point", "KILO\u03784"],
      ["a noncharacter", "KILO\ufdd04"],
      ["a character that draws nothing", "KILO\u31644"],
      ["a braille blank, which draws nothing", "KILO\u28004"],
      ["an object replacement character, which draws nothing", "KILO\ufffc4"],
      ["three combining marks in a row", "e\u0301\u0302\u0303"],
      ["a combining mark first", "\u0301KILO"],
      ["only spaces", "   "],
      ["only marks and spaces", " \u0301"],
      ["nothing", ""],
    ])("of an answer's line and label, with %s, is malformed", (_name, value) => {
      expect(line(value)).toBeNull();
      expect(label(value)).toBeNull();
    });
  });

  describe("epochs", () => {
    // formats.md 14.3, for a CoT time of 2026-10-20T10:00:00Z.
    const time = Date.parse("2026-10-20T10:00:00Z");
    const placedAt = (value: string) =>
      readOdmain(swap({ ...mark, time }, 't="1793160840"', `t="${value}"`));
    const askedAt = (value: string) =>
      readOdmain(swap({ ...request, time }, 'ts="1793160900"', `ts="${value}"`));

    test.each(["1792490400", "1789898400", "1792490460"])("%s is read", (value) => {
      expect(placedAt(value)).toMatchObject({ placedAt: Number(value) });
      expect(askedAt(value)).toMatchObject({ askedAt: Number(value) });
    });

    test("with a leading zero is read", () => {
      expect(placedAt("01792490400")).toMatchObject({ placedAt: 1792490400 });
      expect(askedAt("01792490400")).toMatchObject({ askedAt: 1792490400 });
    });

    test.each([
      ["empty", ""],
      ["a second before 30 days", "1789898399"],
      ["a second after 60 s", "1792490461"],
      ["in milliseconds", "1792490400000"],
      ["negative", "-1792490400"],
      ["signed", "+1792490400"],
      ["spaced", " 1792490400"],
      ["fractional", "1792490400.0"],
      ["in exponent form", "1.79249e9"],
      ["hexadecimal", "0x6AD73BA0"],
      ["non-ASCII digits", "١٧٩٢٤٩٠٤٠٠"],
      ["a date", "2026-10-20T10:00:00Z"],
      ["64 digits", "1".repeat(64)],
    ])("%s is dropped alone and the item stays", (_name, value) => {
      expect(placedAt(value)).toEqual({ ...markItem, placedAt: undefined });
      expect(askedAt(value)).toEqual({ ...requestItem, askedAt: undefined });
    });

    test("a value over 64 characters drops the element, not only the epoch", () => {
      expect(placedAt("1".repeat(65))).toBeNull();
      expect(askedAt("1".repeat(65))).toBeNull();
    });

    test("a time that is no time drops the item", () => {
      for (const bad of [Number.NaN, 0, -5, 1.5, Number.POSITIVE_INFINITY]) {
        expect(readOdmain({ ...mark, time: bad })).toBeNull();
      }
    });
  });

  describe("whole numbers", () => {
    const withAttribute = (attribute: string) =>
      readOdmain(swap(mark, 'v="1"', `v="1" ${attribute}`));

    test("are read in their range", () => {
      expect(withAttribute('n="1" h="0"')).toMatchObject({ count: 1, heading: 0 });
      expect(withAttribute('n="999" h="359"')).toMatchObject({ count: 999, heading: 359 });
    });

    test("outside it, signed, fractional or not ASCII are malformed", () => {
      for (const bad of [
        'n="0"',
        'n="1000"',
        'n="-1"',
        'n="1.5"',
        'n="٣"',
        'h="360"',
        'h=""',
        `n="${"1".repeat(65)}"`,
      ]) {
        expect(withAttribute(bad), bad).toBeNull();
      }
    });

    test("ODMain says only ASCII digits: a leading zero is read, as it is for t", () => {
      expect(withAttribute('n="007" h="090"')).toMatchObject({ count: 7, heading: 90 });
    });
  });

  test("a malformed r is dropped alone and never read", () => {
    expect(readOdmain(swap(mark, 'v="1"', 'v="1" r="no good,,"'))).toEqual(markItem);
    expect(readOdmain(swap(mark, 'v="1"', `v="1" r="${"a".repeat(64)}"`))).toEqual(markItem);
  });
});

describe("a mark's remarks", () => {
  const remarks = (text: string) =>
    readOdmain({
      ...mark,
      detail: mark.detail.replace(/<remarks>.*<\/remarks>/, `<remarks>${text}</remarks>`),
    });

  test("give their lines after the placing DTG as the note", () => {
    expect(remarks("280614OCT26\nTwo BMPs by the road\nSeen 0610")).toMatchObject({
      note: "Two BMPs by the road\nSeen 0610",
    });
  });

  test("give all lines when the first is no DTG", () => {
    expect(remarks("Two BMPs")).toMatchObject({ note: "Two BMPs" });
    expect(remarks("28061OCT26\nx")).toMatchObject({ note: "28061OCT26\nx" });
  });

  test("give no note when only the DTG, or only space, is there", () => {
    expect(remarks("280614OCT26")).toEqual(markItem);
    expect(remarks("280614OCT26\n  \n")).toEqual(markItem);
    expect(remarks("")).toEqual(markItem);
  });
});

describe("a request's remarks", () => {
  const remarks = (text: string) =>
    readOdmain({
      ...request,
      detail: request.detail.replace(/<remarks>.*<\/remarks>/, `<remarks>${text}</remarks>`),
    });

  test("are the note, as the remarks of example 19.2 say", () => {
    expect(readOdmain(request)).toMatchObject({ note: "Strike, High, 2R/1J" });
  });

  test("give their lines after a first line that is a DTG as the note", () => {
    expect(remarks("280615OCT26\nStrike, High, 2R/1J")).toMatchObject({
      note: "Strike, High, 2R/1J",
    });
    expect(remarks("280615OCT26\nStrike\nHigh")).toMatchObject({ note: "Strike\nHigh" });
  });

  test("give all lines when the first is no DTG", () => {
    expect(remarks("28061OCT26\nx")).toMatchObject({ note: "28061OCT26\nx" });
  });

  test("give no note when only a DTG, only space, or nothing is there", () => {
    expect(readOdmain(swap(request, "<remarks>Strike, High, 2R/1J</remarks>", ""))).toEqual({
      ...requestItem,
      note: undefined,
    });
    expect(remarks("280615OCT26")).toEqual({ ...requestItem, note: undefined });
    expect(remarks("  ")).toEqual({ ...requestItem, note: undefined });
    expect(remarks("")).toEqual({ ...requestItem, note: undefined });
  });
});

describe("a request's asker", () => {
  test("is the author link's callsign and device, as the sender's word", () => {
    expect(
      readOdmain(
        swap(request, 'parent_callsign="KILO-4"', 'parent_callsign="HQ &lt;b&gt;1&lt;/b&gt;"'),
      ),
    ).toMatchObject({
      author: { callsign: "HQ <b>1</b>", deviceUid: "ANDROID-0a1b2c3d4e5f" },
    });
  });

  test("is none without a p-p link", () => {
    expect(readOdmain(swap(request, 'relation="p-p"', 'relation="c"'))).toEqual({
      ...requestItem,
      author: undefined,
    });
  });
});

describe("a request's choices", () => {
  test("are one to three values", () => {
    expect(readOdmain(swap(request, 'x="strike,high,u17ae801bd2"', 'x="recon"'))).toMatchObject({
      choices: ["recon"],
    });
    expect(
      readOdmain(swap(request, 'x="strike,high,u17ae801bd2"', 'x="strike,high"')),
    ).toMatchObject({
      choices: ["strike", "high"],
    });
  });

  test("topics other than fires are read as they are", () => {
    expect(readOdmain(swap(request, 'r="fires"', 'r="other-topic"'))).toMatchObject({
      topic: "other-topic",
    });
  });
});

describe("other plugins' items", () => {
  test("an event that has only a __uavops element gives null", () => {
    expect(
      readOdmain(
        event({
          uid: `odmain-req-${REQUEST_ID}`,
          type: "b-m-p-s-m",
          detail: '<__uavops v="1" k="asg" lnk="x" to="1j-2" by="TOC-1" mod="1793161320"/>',
        }),
      ),
    ).toBeNull();
  });

  test("an event with no __odmain element gives null", () => {
    expect(readOdmain({ ...mark, detail: '<contact callsign="Bunker"/>' })).toBeNull();
    expect(readOdmain({ ...mark, detail: "" })).toBeNull();
  });
});

describe("whatever arrives", () => {
  test("never throws, and gives null", () => {
    const hostile: CotEvent[] = [
      { ...request, detail: "<<<" },
      { ...request, detail: "<__odmain" },
      { ...request, detail: `${request.detail}</detail><detail>` },
      { ...request, detail: `<!DOCTYPE x [<!ENTITY e "boo">]>${request.detail}` },
      { ...request, detail: `<parsererror/>${request.detail}` },
      { ...request, detail: `<x>${request.detail}</x>` },
      { ...request, detail: "\u0000" },
      { ...request, detail: '<__odmain v="1" k="req" a="&unknown;"/>' },
      { ...request, uid: "" },
      { ...request, type: "" },
      { ...request, detail: "a".repeat(200_000) },
      { ...request, detail: undefined as unknown as string },
      { ...request, uid: undefined as unknown as string },
      { ...request, type: undefined as unknown as string },
      { ...mark, uid: undefined as unknown as string },
      { ...mark, type: undefined as unknown as string },
      {} as CotEvent,
    ];
    for (const source of hostile) {
      expect(() => readOdmain(source)).not.toThrow();
      expect(readOdmain(source)).toBeNull();
    }
  });

  test("a second __odmain element makes the item ambiguous: null", () => {
    expect(
      readOdmain(swap(request, "<archive/>", '<__odmain v="1" k="req"/><archive/>')),
    ).toBeNull();
  });

  test("a point off Earth is left out and the item stays", () => {
    expect(readOdmain({ ...request, lat: 91 })).toEqual({ ...requestItem, point: undefined });
    expect(readOdmain({ ...mark, lon: Number.NaN })).toEqual({ ...markItem, point: undefined });
  });

  test("very long values give null", () => {
    const long = "9".repeat(100_000);
    expect(readOdmain(swap(request, 'ts="1793160900"', `ts="${long}"`))).toBeNull();
    expect(readOdmain(swap(request, 'x="strike,high,u17ae801bd2"', `x="${long}"`))).toBeNull();
    expect(readOdmain(swap(mark, 'o="KILO-4"', `o="${"\u0301".repeat(100_000)}"`))).toBeNull();
    expect(readOdmain(swap(received, 'l="Assigned 2R/1J"', `l="${long}"`))).toBeNull();
  });
});
