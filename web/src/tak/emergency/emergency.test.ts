// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { toChange } from "../cot.ts";
import { parseCotXml, serializeCot } from "../protocol/cot-xml.ts";
import { cancelEmergencyEvent, EMERGENCY_KINDS, emergencyEvent } from "./emergency.ts";

const sender = { uid: "BattleLog-KETTU", callsign: "KETTU-BL" };
const [nineOneOne, ringTheBell] = EMERGENCY_KINDS;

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
  expect(change.item.emergency).toEqual({ kind: "911 Alert", from: "KETTU-BL" });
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
