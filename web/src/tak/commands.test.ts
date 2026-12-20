// @vitest-environment happy-dom
import { notifications } from "@mantine/notifications";
import { expect, test, vi } from "vitest";
import { noteServerDate } from "../server-clock.ts";
import { deleteEvent, editEvent, publish, setCallsign, setRemarks } from "./commands.ts";
import { corridorUid } from "./corridors/test-corridor.ts";
import { type CotEvent, toChange } from "./cot.ts";

const mocks = vi.hoisted(() => ({ sendCot: vi.fn<(event: CotEvent) => boolean>(() => true) }));
vi.mock("./session.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./session.ts")>()),
  sendCot: mocks.sendCot,
}));

const event: CotEvent = {
  uid: "hostile-1",
  type: "a-h-G",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 1_000 + 86_400_000,
  lat: 60.4,
  lon: 22.2,
  hae: 9999999,
  ce: 9999999,
  le: 9999999,
  detail:
    '<contact callsign="Vihollinen 1"/><__milsym id="10061000001211000000"/><link uid="ANDROID-1" relation="p-p" type="a-f-G-U-C" parent_callsign="SUSI11"/><plugin_extension x="1"><nested a="b"/></plugin_extension>',
};

const item = () => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("an edit changes only what it is about and keeps other clients' extensions", () => {
  const edited = editEvent(
    item(),
    (detail) => {
      setCallsign(detail, "Vihollinen 1 (tuhottu)");
      setRemarks(detail, "Tuhottu 13.10. & kuvattu");
    },
    5_000,
  );
  expect(edited.uid).toBe("hostile-1");
  expect(edited.type).toBe("a-h-G");
  expect(edited.detail).toContain('<contact callsign="Vihollinen 1 (tuhottu)"/>');
  expect(edited.detail).toContain("<remarks>Tuhottu 13.10. &amp; kuvattu</remarks>");
  expect(edited.detail).toContain('<__milsym id="10061000001211000000"/>');
  expect(edited.detail).toContain('parent_callsign="SUSI11"');
  expect(edited.detail).toContain('<plugin_extension x="1"><nested a="b"/></plugin_extension>');
});

test("an edit is re-issued now with ATAK's lifetimes: a year for markers, a day for shapes", () => {
  expect(editEvent(item(), () => {}, 5_000)).toMatchObject({
    time: 5_000,
    start: 5_000,
    stale: 5_000 + 365 * 86_400_000,
  });
  const shape = { ...item(), type: "u-d-f" };
  expect(editEvent(shape, () => {}, 5_000).stale).toBe(5_000 + 86_400_000);
});

test("a delete is ATAK's forced delete of the item, under its uid and markings", () => {
  const marked = { ...item(), event: { ...event, access: "Unclassified" } };
  const del = deleteEvent(marked, 5_000);
  expect(del).toMatchObject({
    uid: "hostile-1",
    type: "t-x-d-d",
    time: 5_000,
    lat: 0,
    lon: 0,
    access: "Unclassified",
  });
  expect(del.detail).toBe('<link uid="hostile-1" relation="none" type="a-h-G"/><__forcedelete/>');
  expect(toChange(del)).toEqual({ kind: "delete", uid: "hostile-1", time: 5_000 });
});

test("classification markings travel with the edit", () => {
  const marked = { ...item(), event: { ...event, access: "Unclassified", caveat: "FOUO" } };
  expect(editEvent(marked, () => {}, 5_000)).toMatchObject({
    access: "Unclassified",
    caveat: "FOUO",
  });
});

test("an area isn't sent while this computer's clock is unchecked or off from the server's, and says why", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-19T12:00:00Z") });
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  const serverSays = (offsetMs: number) =>
    noteServerDate({
      headers: new Headers({ Date: new Date(Date.now() + offsetMs).toUTCString() }),
    });
  const area = { ...event, uid: corridorUid(1), type: "u-d-f" };
  const send = async (e: CotEvent) => {
    const sent = publish(e);
    await vi.advanceTimersByTimeAsync(5_000);
    return sent;
  };
  const shown = vi.spyOn(notifications, "show");
  const said = () => shown.mock.calls.map(([n]) => n.message);
  try {
    // No time from the server yet: nothing says the clock is right.
    expect(await send(area)).toBe(false);
    expect(mocks.sendCot).not.toHaveBeenCalled();
    serverSays(30 * 60_000);
    expect(await send(area)).toBe(false);
    expect(mocks.sendCot).not.toHaveBeenCalled();
    expect(said()).toEqual([
      expect.stringMatching(/server hasn't given its time yet/),
      expect.stringMatching(/clock is 30 min behind BattleOps's server/),
    ]);
    // Anything else, and the area once the clock is right, goes out.
    await send(event);
    serverSays(0);
    await send(area);
    expect(mocks.sendCot.mock.calls.map(([e]) => e.uid)).toEqual(["hostile-1", area.uid]);
    expect(shown).toHaveBeenCalledTimes(2);
  } finally {
    shown.mockRestore();
    serverSays(0);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test("a delete of an area is never sent, whoever asks", async () => {
  mocks.sendCot.mockClear();
  const area = {
    ...item(),
    uid: corridorUid(2),
    type: "u-d-f",
    event: { ...event, uid: corridorUid(2) },
  };
  expect(await publish(deleteEvent(area))).toBe(false);
  expect(mocks.sendCot).not.toHaveBeenCalled();
});
