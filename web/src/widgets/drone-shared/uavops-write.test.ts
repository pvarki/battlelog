// @vitest-environment happy-dom
// Fixtures come from the plugins' own sources and tests: UAVOps `AssignmentsTest`, `UavopsDetailTest`,
// `AssignmentWriter.kt`, `values-fi/strings_pages.xml`; ODMain `FireAnswerTest`, `OdmainDetail.kt`, `api/Fires.kt`.
// What is built is read back with the drone desk's readers, which check the items as the phones do.
import { describe, expect, test, vi } from "vitest";
import { readOdmain } from "../drone-desk/wire/odmain.ts";
import { readUavops } from "../drone-desk/wire/uavops.ts";
import type { TakRequestFacts } from "./uavops.ts";
import {
  answerEvent,
  answerOnAssign,
  answerTitle,
  answerUid,
  assignedLine,
  assignmentEvent,
  assignmentUid,
  assignWrites,
  declinedLine,
  declineWrites,
  nextMod,
  sendWrites,
  type Write,
} from "./uavops-write.ts";

const NOW = Date.parse("2026-10-28T04:22:00Z");
const NOW_S = NOW / 1000;
const DAY_MS = 86_400_000;
const SENDER = { uid: "BattleLog-HQ-1", callsign: "HQ-1-BL" };
const REQUEST_ID = "5f0c3a9e2b7d41c8a6e3f19b0d4c7e21";

const facts = (over: Partial<TakRequestFacts> = {}): TakRequestFacts => ({
  id: REQUEST_ID,
  markPoint: { lat: 60.1699, lon: 24.9384 },
  markName: "Bunker",
  point: { lat: 60.17, lon: 24.94 },
  requester: "KILO-4",
  declinable: true,
  answers: [],
  ...over,
});

describe("uids", () => {
  test("an assignment's is uavops.asg. and 32 hex of the SHA-256 of the request id (Assignments.uidFor)", async () => {
    // `Hashes.sha256Hex32("r7f3c2")`, and the drone desk's fixture of formats.md 19.6.
    expect(await assignmentUid("r7f3c2")).toBe("uavops.asg.f97790eb2b7969d9effbd66bcb85c109");
    expect(await assignmentUid(REQUEST_ID)).toBe("uavops.asg.ccf75384175048f99e25d804d3811066");
  });

  test("an answer's is the request id and 8 hex of the SHA-256 of the device uid (FireAnswerTest)", async () => {
    expect(await answerUid("r1", "ANDROID-1")).toBe("odmain-ans-r1-9548cded");
    expect(await answerUid("r1", "")).toBe("odmain-ans-r1-e3b0c442");
    expect(await answerUid("r1", "abc")).toBe("odmain-ans-r1-ba7816bf");
    expect(await answerUid("r1", "BattleLog-HQ-1")).toBe("odmain-ans-r1-3be8ed28");
  });
});

describe("words", () => {
  test("the answer's name is the label, the name without its stamp and the state, at most 32 (FireAnswerTest)", () => {
    expect(answerTitle("PANSSARI", "rcv")).toBe("Drones: PANSSARI Received");
    expect(answerTitle("161605OCT26-PANSSARI", "rej")).toBe("Drones: PANSSARI Rejected");
    // A lower-case stamp is no stamp.
    expect(answerTitle("161605oct26-X", "rej")).toBe("Drones: 161605oct26-X Rejected");
    const long = answerTitle("A".repeat(60), "rej");
    expect(long).toBe(`Drones: ${"A".repeat(14)}… Rejected`);
    expect(long.length).toBeLessThanOrEqual(32);
    for (const name of [undefined, "", "bad\u202ename", "tab\tname"])
      expect(answerTitle(name, "rej")).toBe("Drones: ◆ Rejected");
  });

  test("the lines are the plugin's Finnish ones, at most 48 characters", () => {
    expect(assignedLine("1K/1J/2R")).toBe("Osoitettu 1K/1J/2R");
    expect(declinedLine("busy")).toBe("Hylätty: varattu");
    expect(declinedLine("wx")).toBe("Hylätty: sää");
    expect(assignedLine("x".repeat(60))).toHaveLength(48);
    expect(assignedLine("bad|path")).toBeUndefined();
  });

  test("mod is now, or one past the newest held copy (AssignmentWriter)", () => {
    expect(nextMod(NOW, undefined)).toBe(NOW_S);
    expect(nextMod(NOW, NOW_S - 10)).toBe(NOW_S);
    expect(nextMod(NOW, NOW_S)).toBe(NOW_S + 1);
    expect(nextMod(NOW, NOW_S + 30)).toBe(NOW_S + 31);
  });
});

describe("the assignment", () => {
  const build = (over: Partial<Parameters<typeof assignmentEvent>[0]> = {}) =>
    assignmentEvent({
      request: facts(),
      to: "k-j1-r2",
      path: "1K/1J/2R",
      sender: SENDER,
      now: NOW,
      ...over,
    });

  test("is UAVOps's own item, and the drone desk reads it as the phones would", async () => {
    const event = await build();
    expect(event).toMatchObject({
      uid: "uavops.asg.ccf75384175048f99e25d804d3811066",
      type: "b-m-p-s-m",
      how: "h-e",
      time: NOW,
      start: NOW,
      lat: 60.1699,
      lon: 24.9384,
    });
    expect(event?.detail).toBe(
      '<contact callsign="Bunker osoitettu ryhmälle 1K/1J/2R"/>' +
        "<remarks>280422ZOCT26\nBunker, pyytäjä KILO-4, vastaanottaja 1K/1J/2R</remarks>" +
        `<__uavops v="1" k="asg" lnk="${REQUEST_ID}" to="k-j1-r2" by="HQ-1-BL" mod="${NOW_S}"/>` +
        '<link uid="BattleLog-HQ-1" relation="p-p" type="a-f-G-U-C" parent_callsign="HQ-1-BL" production_time="2026-10-28T04:22:00.000Z"/>' +
        "<archive/>",
    );
    expect(await readUavops(event!)).toMatchObject({
      k: "asg",
      requestId: REQUEST_ID,
      to: "k-j1-r2",
      by: "HQ-1-BL",
      modified: NOW_S,
      point: { lat: 60.1699, lon: 24.9384 },
    });
  });

  test("a re-assignment beats the copy held, and a long callsign keeps its -BL tag in 24 characters", async () => {
    const event = await build({
      heldMod: NOW_S + 5,
      sender: { uid: "BattleLog-X", callsign: `${"L".repeat(30)}-BL` },
    });
    const read = await readUavops(event!);
    expect(read).toMatchObject({ modified: NOW_S + 6, by: `${"L".repeat(21)}-BL` });
  });

  test("is not written without the mark's point, to a unit that is no ORBAT id, or for a bad request id", async () => {
    expect(await build({ request: facts({ markPoint: undefined }) })).toBeUndefined();
    expect(await build({ to: "not a unit" })).toBeUndefined();
    expect(await build({ request: facts({ id: "x".repeat(33) }) })).toBeUndefined();
  });

  test("names the request by its id when the mark has no name", async () => {
    const event = await build({ request: facts({ markName: " " }) });
    expect(event?.detail).toContain(
      `<contact callsign="${REQUEST_ID} osoitettu ryhmälle 1K/1J/2R"/>`,
    );
  });
});

describe("the answer", () => {
  test("Received is ODMain's own item at the request's point, and the drone desk reads it", async () => {
    const event = await answerEvent({
      request: facts(),
      state: "rcv",
      line: "Osoitettu 1K/1J/2R",
      sender: SENDER,
      now: NOW,
    });
    expect(event).toMatchObject({
      uid: `odmain-ans-${REQUEST_ID}-3be8ed28`,
      type: "b-m-p-s-m",
      how: "h-e",
      time: NOW,
      start: NOW,
      stale: NOW + DAY_MS,
      lat: 60.17,
      lon: 24.94,
    });
    expect(event?.detail).toBe(
      '<contact callsign="Drones: Bunker Received"/>' +
        `<__odmain v="1" k="ans" id="${REQUEST_ID}" s="rcv" l="Osoitettu 1K/1J/2R" by="Drones"/>` +
        "<archive/>" +
        '<link uid="BattleLog-HQ-1" relation="p-p" type="a-f-G-U-C" parent_callsign="HQ-1-BL" production_time="2026-10-28T04:22:00.000Z"/>' +
        "<remarks>Osoitettu 1K/1J/2R</remarks>",
    );
    expect(readOdmain(event!)).toMatchObject({
      k: "ans",
      id: REQUEST_ID,
      state: "rcv",
      line: "Osoitettu 1K/1J/2R",
      label: "Drones",
    });
  });

  test("Rejected carries its reason", async () => {
    const [write] = (await declineWrites(
      facts(),
      "busy",
      SENDER,
      { fires: "FIRES" },
      NOW,
    )) as Write[];
    expect(write?.feed).toBe("FIRES");
    expect(readOdmain(write!.event)).toMatchObject({ state: "rej", line: "Hylätty: varattu" });
    expect(write?.event.detail).toContain('<contact callsign="Drones: Bunker Rejected"/>');
  });

  test("is not written without the request's point or with a line that is no text of 1 to 48", async () => {
    const answer = (over: Partial<Parameters<typeof answerEvent>[0]>) =>
      answerEvent({
        request: facts(),
        state: "rej",
        line: "Hylätty: muu",
        sender: SENDER,
        now: NOW,
        ...over,
      });
    expect(await answer({ request: facts({ point: undefined }) })).toBeUndefined();
    expect(await answer({ line: "x".repeat(49) })).toBeUndefined();
    expect(await answer({ line: "" })).toBeUndefined();
    expect(
      typeof (await declineWrites(facts({ point: undefined }), "wx", SENDER, { fires: "F" }, NOW)),
    ).toBe("string");
  });

  test("an assignment answers Received only when this device has not answered the request yet (Sent.legal)", async () => {
    const first = await answerOnAssign(facts(), "1K/1J/2R", SENDER, NOW);
    expect(readOdmain(first!)).toMatchObject({ state: "rcv" });
    const own = await answerUid(REQUEST_ID, SENDER.uid);
    expect(
      await answerOnAssign(facts({ answers: [{ uid: own, state: "rcv" }] }), "x", SENDER, NOW),
    ).toBeUndefined();
    // Another device's answer is its own: this one still answers.
    const other = facts({ answers: [{ uid: `odmain-ans-${REQUEST_ID}-00000000`, state: "rcv" }] });
    expect(await answerOnAssign(other, "x", SENDER, NOW)).toBeDefined();
  });
});

describe("writing", () => {
  const feeds = { uav: "UAV", fires: "FIRES" };

  test("an assignment goes to the drone feed, then its Received to the fires feed", async () => {
    const writes = (await assignWrites(
      facts(),
      { id: "k-j1-r2", path: "1K/1J/2R" },
      SENDER,
      feeds,
      NOW,
    )) as Write[];
    expect(writes.map((w) => [w.feed, w.event.uid])).toEqual([
      ["UAV", "uavops.asg.ccf75384175048f99e25d804d3811066"],
      ["FIRES", `odmain-ans-${REQUEST_ID}-3be8ed28`],
    ]);
    expect(
      await assignWrites(
        facts({ markPoint: undefined }),
        { id: "k", path: "1K" },
        SENDER,
        feeds,
        NOW,
      ),
    ).toMatch(/merkki/);
  });

  test("each item is stored, added to its feed and read back, in order; the first that fails stops the rest", async () => {
    const writes = (await assignWrites(
      facts(),
      { id: "k-j1-r2", path: "1K/1J/2R" },
      SENDER,
      feeds,
      NOW,
    )) as Write[];
    const calls: string[] = [];
    const io = {
      publish: vi.fn(async (e: { uid: string }) => (calls.push(`publish ${e.uid}`), true)),
      addItem: vi.fn(async (feed: string, uid: string) => void calls.push(`add ${feed} ${uid}`)),
      refresh: vi.fn(
        async (feed: string, uid: string) => void calls.push(`refresh ${feed} ${uid}`),
      ),
    };
    expect(await sendWrites(writes, io)).toBeUndefined();
    const [a, b] = writes.map((w) => w.event.uid);
    expect(calls).toEqual([
      `publish ${a}`,
      `add UAV ${a}`,
      `refresh UAV ${a}`,
      `publish ${b}`,
      `add FIRES ${b}`,
      `refresh FIRES ${b}`,
    ]);

    io.publish.mockResolvedValueOnce(false);
    calls.length = 0;
    expect(await sendWrites(writes, io)).toMatch(/TAK ei vahvistanut/);
    expect(io.addItem).toHaveBeenCalledTimes(2);

    io.addItem.mockRejectedValueOnce(new Error("no role"));
    expect(await sendWrites(writes, io)).toMatch(/UAV.*no role/);
    expect(io.publish).toHaveBeenCalledTimes(4);
  });
});
