// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { takenFromArchive } from "./archive-filter.ts";
import { type CotEvent, type TakChange, toChange } from "./cot.ts";

const changeOf = (type: string, detail: string, uid = "x"): TakChange => {
  const now = Date.now();
  const event: CotEvent = {
    uid,
    type,
    how: "h-g-i-g-o",
    time: now,
    start: now,
    stale: now + 600_000,
    lat: 61,
    lon: 24.4,
    hae: 0,
    ce: 9,
    le: 9,
    detail,
  };
  const change = toChange(event);
  if (!change) throw new Error(`no change for ${type}`);
  return change;
};

const by = (callsign: string) =>
  `<link uid="BattleLog-${callsign}" relation="p-p" type="a-f-G-U-C" parent_callsign="${callsign}"/>`;

test("the archive gives TAK users' positions, deletes, disconnects and emergencies", () => {
  const sa = changeOf("a-f-G-U-C", '<contact callsign="KETTU-1"/><__group name="Cyan" role="HQ"/>');
  expect(takenFromArchive(sa, "KOTKA-1-BL")).toBe(true);
  expect(takenFromArchive(changeOf("t-x-d-d", '<link uid="m1" relation="none"/>'), "")).toBe(true);
  expect(takenFromArchive(changeOf("t-x-d-d", '<link uid="ANDROID-1" relation="p-p"/>'), "")).toBe(
    true,
  );
  const alert = changeOf("b-a-o-tbl", '<emergency type="911 Alert">SUSI-2</emergency>');
  expect(takenFromArchive(alert, "")).toBe(true);
});

test("other people's items, sent to us or not, come only live or from a feed", () => {
  // As TAK Server archives an item one user sent to another: no <marti>, nothing to tell.
  const directed = changeOf(
    "a-h-G",
    `${by("DESTA-BL")}<_flow-tags_ TAK-Server-1="2026-12-19T03:21:23.929Z"/><contact callsign="toB"/>`,
  );
  expect(takenFromArchive(directed, "DESTC-BL")).toBe(false);
  expect(
    takenFromArchive(changeOf("u-d-f", `${by("KETTU-1")}<contact callsign="Line"/>`), ""),
  ).toBe(false);
});

test("our own items come back from the archive; no callsign matches nobody's", () => {
  const own = changeOf("a-h-G", `${by("KOTKA-1-BL")}<contact callsign="Mine"/>`);
  expect(takenFromArchive(own, "KOTKA-1-BL")).toBe(true);
  expect(takenFromArchive(changeOf("a-h-G", '<contact callsign="Nobody"/>'), "")).toBe(false);
});
