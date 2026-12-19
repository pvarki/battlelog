// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { toChange } from "../cot.ts";
import { parseCotXml, serializeCot } from "../protocol/cot-xml.ts";
import type { Units } from "../units.ts";
import {
  awayFrom,
  cancelEmergencyEvent,
  EMERGENCY_KINDS,
  emergencyEvent,
  formatElapsed,
  kindOf,
  titleOf,
} from "./emergency.ts";

const sender = { uid: "BattleLog-KETTU", callsign: "KETTU-BL" };
const [, nineOneOne, ringTheBell] = EMERGENCY_KINDS;

const TRUE_DEGREES: Units = { northRef: "T", angle: "degrees", distance: "metric" };

test("an alert is written as ATAK's EmergencyManager writes it", () => {
  const event = emergencyEvent(
    nineOneOne,
    sender,
    { position: [25, 60], hae: 12, accuracy: 5 },
    1000,
  );
  expect(event).toMatchObject({
    uid: "BattleLog-KETTU-9-1-1",
    type: "b-a-o-tbl",
    how: "m-g",
    stale: 11_000,
    lat: 60,
    lon: 25,
    hae: 12,
    ce: 5,
  });
  expect(event.detail).toBe(
    '<link uid="BattleLog-KETTU" type="a-f-G-U-C" relation="p-p"/><contact callsign="KETTU-BL-Alert"/><emergency type="911 Alert">KETTU-BL</emergency>',
  );
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  expect(change.item.emergency).toEqual({
    kind: "911 Alert",
    from: "KETTU-BL",
    senderUid: "BattleLog-KETTU",
  });
});

test("an alert at a picked point is marked as entered by hand", () => {
  const event = emergencyEvent(ringTheBell, sender, { position: [25, 60], picked: true });
  expect(event.type).toBe("b-a-o-pan");
  expect(event.how).toBe("h-e");
  expect(event.ce).toBe(9_999_999);
});

test("a cancel reuses the alert's uid and removes it", () => {
  const event = cancelEmergencyEvent(sender, { position: [25, 60] }, 2000);
  expect(event.uid).toBe("BattleLog-KETTU-9-1-1");
  expect(event.type).toBe("b-a-o-can");
  expect(event.detail).toBe('<emergency cancel="true">KETTU-BL</emergency>');
  expect(toChange(event)).toEqual({ kind: "delete", uid: "BattleLog-KETTU-9-1-1", time: 2000 });
});

test("the alert survives CoT XML, as TAK relays it", () => {
  const sent = emergencyEvent(nineOneOne, sender, { position: [25, 60] }, 0);
  const [received] = parseCotXml(serializeCot(sent));
  expect(received).toEqual(sent);
});

test("In contact is offered first and chosen until another kind is remembered", () => {
  expect(EMERGENCY_KINDS.map((k) => k.type)).toEqual(["b-a-o-opn", "b-a-o-tbl", "b-a-o-pan"]);
  expect(kindOf(undefined).label).toBe("In Contact");
  expect(kindOf("no-such-type").label).toBe("In Contact");
  expect(kindOf("b-a-o-pan").label).toBe("Ring The Bell");
});

test("ATAK's kind names read as the buttons do; unknown ones as sent", () => {
  expect(titleOf("911 Alert")).toBe("911 alert");
  expect(titleOf("Custom thing")).toBe("Custom thing");
});

test("an alert says how far and which way it is", () => {
  expect(awayFrom([25, 60], [25, 60.01], TRUE_DEGREES)).toBe("1.11 km · 0°T from you");
  expect(awayFrom([25, 60.01], [25, 60], TRUE_DEGREES)).toBe("1.11 km · 180°T from you");
});

test("the own alert's time up reads as a clock", () => {
  expect(formatElapsed(-5)).toBe("0:00");
  expect(formatElapsed(42_900)).toBe("0:42");
  expect(formatElapsed(605_000)).toBe("10:05");
  expect(formatElapsed(3_723_000)).toBe("1:02:03");
});
