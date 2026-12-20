// @vitest-environment happy-dom
// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December.
process.env.TZ = "Europe/Helsinki";

import { afterEach, describe, expect, test, vi } from "vitest";
import type { CotEvent } from "../../../tak/cot.ts";
import { TakRequestError } from "../../../tak/rest.ts";
import type { MissionResult, MissionState, UavopsMission, UavopsQuota } from "../wire/uavops.ts";
import {
  cardHistoryOf,
  type Copy,
  type CorridorCard,
  corridorCardOf,
  historyOf,
  linesOf,
  LOOK_BACK_S,
  readHistory,
} from "./history.ts";
import type { Held } from "./read.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";

const ms = (iso: string): number => Date.parse(iso);
const sec = (iso: string): number => Date.parse(iso) / 1000;
const urlText = (input: unknown): string =>
  typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input instanceof Request
        ? input.url
        : "";

// Friday 18 December 2026, 14:00 in Helsinki.
const NOW = ms("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;
const HOUR = 3600;

const uidOf = (n: number): string => `uavops.${n.toString(16).padStart(32, "0")}`;
const MISSION = uidOf(4);

/** A stored copy as the reader gives it: `at` is its last change, today at that clock time, `time` its event's time. */
const copy = (
  at: string,
  state: MissionState,
  over: Partial<UavopsMission> = {},
  time = ms(`2026-12-18T${at}:30+02:00`),
): Held<UavopsMission> => ({
  item: {
    k: "mis",
    uid: MISSION,
    points: [],
    number: 4,
    kind: "recon",
    state,
    start: sec("2026-12-18T04:00:00+02:00"),
    end: sec("2026-12-18T08:00:00+02:00"),
    modified: sec(`2026-12-18T${at}:00+02:00`),
    priority: "normal",
    ...over,
  },
  time,
  type: "b-m-r",
});

const texts = (copies: Held<UavopsMission>[], now = NOW): string[] =>
  historyOf(copies, now).map(({ text }) => text);

/** The mission copies of an answer: the reader of a mission's history gives copies of nothing else. */
const missionCopies = (copies: Copy[]): Held<UavopsMission>[] =>
  copies.flatMap((copy) => (copy.item.k === "mis" ? [{ ...copy, item: copy.item }] : []));

describe("historyOf", () => {
  test("is empty for no copy", () => {
    expect(historyOf([], NOW)).toEqual([]);
  });

  test("orders the copies by their last change, oldest first", () => {
    expect(
      texts([
        copy("05:48", "lnd"),
        copy("04:58", "acc"),
        copy("05:05", "exe"),
        copy("05:52", "done"),
      ]),
    ).toEqual(["0458 Accepted", "0505 Flying", "0548 Landed", "0552 Done"]);
  });

  test("orders copies of one change by the time of their events", () => {
    const a = copy("05:00", "acc", { changedBy: "FIRST" }, ms("2026-12-18T05:00:10+02:00"));
    const b = copy("05:00", "exe", { changedBy: "SECOND" }, ms("2026-12-18T05:00:40+02:00"));
    expect(texts([b, a])).toEqual(["0500 Accepted by FIRST", "0500 Flying by SECOND"]);
    expect(texts([a, b])).toEqual(["0500 Accepted by FIRST", "0500 Flying by SECOND"]);
  });

  test("does not change the list it is given", () => {
    const copies = [copy("05:05", "exe"), copy("04:58", "acc")];
    historyOf(copies, NOW);
    expect(copies.map(({ item }) => item.state)).toEqual(["exe", "acc"]);
  });

  test("keeps one line for neighbours that say the same", () => {
    expect(
      texts([
        copy("04:58", "acc"),
        copy("04:59", "acc"),
        copy("05:00", "acc"),
        copy("05:05", "exe"),
        copy("05:06", "exe"),
      ]),
    ).toEqual(["0458 Accepted", "0505 Flying"]);
  });

  test("keeps the first of equal neighbours, so the line carries the time of the change", () => {
    expect(texts([copy("04:59", "acc"), copy("04:58", "acc")])).toEqual(["0458 Accepted"]);
  });

  test("keeps a line for a state that comes back after another", () => {
    expect(texts([copy("04:58", "acc"), copy("05:05", "exe"), copy("05:10", "acc")])).toEqual([
      "0458 Accepted",
      "0505 Flying",
      "0510 Accepted",
    ]);
  });

  test("keeps a copy with another result, and says the result", () => {
    const result = (r: MissionResult | undefined) => ({ result: r });
    expect(
      texts([
        copy("05:48", "lnd", result(undefined)),
        copy("05:49", "lnd", result("hit")),
        copy("05:50", "lnd", result("hit")),
        copy("05:51", "lnd", result("miss")),
      ]),
    ).toEqual(["0548 Landed", "0549 Hit", "0551 Miss"]);
  });

  test("keeps a copy with another changedBy, or with none", () => {
    expect(
      texts([
        copy("04:58", "acc", { changedBy: "CHARLIE-3" }),
        copy("04:59", "acc", { changedBy: "CHARLIE-3" }),
        copy("05:00", "acc", { changedBy: "DELTA-4" }),
        copy("05:01", "acc"),
        copy("05:02", "acc"),
      ]),
    ).toEqual(["0458 Accepted by CHARLIE-3", "0500 Accepted by DELTA-4", "0501 Accepted"]);
  });

  test("drops a copy more than an hour ahead of the clock, and keeps one exactly an hour ahead", () => {
    const ahead = (seconds: number) =>
      copy("05:00", "exe", { modified: NOW_S + seconds, changedBy: "AHEAD" });
    expect(texts([copy("04:58", "acc"), ahead(HOUR + 1)])).toEqual(["0458 Accepted"]);
    expect(texts([copy("04:58", "acc"), ahead(HOUR)])).toEqual([
      "0458 Accepted",
      "1500 Flying by AHEAD",
    ]);
    expect(texts([ahead(3 * HOUR)])).toEqual([]);
  });

  test("a copy ahead of the clock cannot make its neighbours collapse", () => {
    const ahead = copy("05:00", "acc", { modified: NOW_S + 2 * HOUR });
    expect(texts([copy("04:58", "acc"), ahead, copy("05:10", "exe")])).toEqual([
      "0458 Accepted",
      "0510 Flying",
    ]);
  });

  test("shows at most the newest 50 lines", () => {
    const copies = Array.from({ length: 60 }, (_, i) =>
      copy("05:00", "acc", {
        modified: sec("2026-12-18T05:00:00+02:00") + i * 60,
        changedBy: `CALL-${i}`,
      }),
    );
    const lines = historyOf(copies, NOW);
    expect(lines).toHaveLength(50);
    expect(lines[0]?.text).toBe("0510 Accepted by CALL-10");
    expect(lines.at(-1)?.text).toBe("0559 Accepted by CALL-59");
  });

  test("50 lines are all shown", () => {
    const copies = Array.from({ length: 50 }, (_, i) =>
      copy("05:00", "acc", {
        modified: sec("2026-12-18T05:00:00+02:00") + i * 60,
        changedBy: `C-${i}`,
      }),
    );
    expect(historyOf(copies, NOW)).toHaveLength(50);
  });

  test("counts the cap in lines, not copies", () => {
    const same = Array.from({ length: 80 }, (_, i) =>
      copy("05:00", "acc", { modified: sec("2026-12-18T05:00:00+02:00") + i }),
    );
    expect(historyOf(same, NOW)).toHaveLength(1);
  });

  test("a line of an earlier day carries its date", () => {
    const old = copy("23:58", "plan", { modified: sec("2026-12-17T23:58:00+02:00") });
    expect(texts([old, copy("04:58", "acc")])).toEqual(["17.12. 2358 Planned", "0458 Accepted"]);
  });

  test("writes a line's words with and without changedBy, with and without a result", () => {
    expect(texts([copy("05:52", "done")])).toEqual(["0552 Done"]);
    expect(texts([copy("05:52", "done", { changedBy: "CHARLIE-3" })])).toEqual([
      "0552 Done by CHARLIE-3",
    ]);
    // A first line, or one whose state changed, says its state: the result is not in it.
    expect(texts([copy("05:52", "done", { result: "full" })])).toEqual(["0552 Done"]);
    expect(texts([copy("05:52", "done", { result: "full", changedBy: "CHARLIE-3" })])).toEqual([
      "0552 Done by CHARLIE-3",
    ]);
  });

  test("never writes the state and the result in one line", () => {
    const lines = texts([
      copy("05:48", "lnd", { result: "hit" }),
      copy("05:50", "done", { result: "hit", changedBy: "CHARLIE-3" }),
      copy("05:52", "done", { result: "full", changedBy: "CHARLIE-3" }),
    ]);
    expect(lines).toEqual([
      "0548 Landed",
      "0550 Done by CHARLIE-3",
      "0552 Done as planned, reported by CHARLIE-3",
    ]);
    expect(lines.join(" ")).not.toMatch(/(Landed|Done), /);
  });

  describe("the word of a line", () => {
    test("is the state's, for a change of state, whatever the result", () => {
      expect(
        texts([
          copy("05:00", "acc"),
          copy("05:05", "exe"),
          copy("05:48", "lnd", { result: "hit" }),
          copy("05:52", "done", { result: "hit" }),
        ]),
      ).toEqual(["0500 Accepted", "0505 Flying", "0548 Landed", "0552 Done"]);
    });

    test("is the result's, when the result is what changed under the same state", () => {
      expect(
        texts([
          copy("05:48", "lnd"),
          copy("05:49", "lnd", { result: "hit" }),
          copy("05:50", "lnd", { result: "dest" }),
        ]),
      ).toEqual(["0548 Landed", "0549 Hit", "0550 Destroyed"]);
    });

    test("is the result's, written as reported by the callsign when there is one", () => {
      expect(
        texts([
          copy("05:52", "done", { changedBy: "CHARLIE-3" }),
          copy("05:53", "done", { result: "dest", changedBy: "DELTA-4" }),
        ]),
      ).toEqual(["0552 Done by CHARLIE-3", "0553 Destroyed, reported by DELTA-4"]);
    });

    test("is the result's alone, when the copy has no callsign", () => {
      expect(
        texts([
          copy("05:52", "done", { changedBy: "CHARLIE-3" }),
          copy("05:53", "done", { result: "dest" }),
        ]),
      ).toEqual(["0552 Done by CHARLIE-3", "0553 Destroyed"]);
    });

    test("is the result's for a result that is new, and for one that was given", () => {
      expect(texts([copy("05:52", "done"), copy("05:53", "done", { result: "full" })])).toEqual([
        "0552 Done",
        "0553 Done as planned",
      ]);
      expect(
        texts([
          copy("05:52", "done", { result: "part" }),
          copy("05:53", "done", { result: "full" }),
        ]),
      ).toEqual(["0552 Done", "0553 Done as planned"]);
    });

    test("is the state's, for a copy that lost its result under the same state", () => {
      expect(texts([copy("05:48", "lnd", { result: "hit" }), copy("05:49", "lnd")])).toEqual([
        "0548 Landed",
        "0549 Landed",
      ]);
    });

    test("is the state's, for a change of changedBy alone", () => {
      expect(
        texts([
          copy("05:00", "acc", { changedBy: "CHARLIE-3" }),
          copy("05:01", "acc", { changedBy: "DELTA-4" }),
          copy("05:02", "acc"),
        ]),
      ).toEqual(["0500 Accepted by CHARLIE-3", "0501 Accepted by DELTA-4", "0502 Accepted"]);
    });

    test("is the state's, for the same result written by another changedBy", () => {
      expect(
        texts([
          copy("05:48", "lnd", { result: "hit", changedBy: "CHARLIE-3" }),
          copy("05:49", "lnd", { result: "hit", changedBy: "DELTA-4" }),
        ]),
      ).toEqual(["0548 Landed by CHARLIE-3", "0549 Landed by DELTA-4"]);
    });

    test("is the result's when the result and changedBy changed together", () => {
      expect(
        texts([
          copy("05:48", "lnd", { changedBy: "CHARLIE-3" }),
          copy("05:49", "lnd", { result: "miss", changedBy: "DELTA-4" }),
        ]),
      ).toEqual(["0548 Landed by CHARLIE-3", "0549 Miss, reported by DELTA-4"]);
    });

    test("is compared with the line kept before it, not with a copy the collapse dropped", () => {
      expect(
        texts([
          copy("05:48", "lnd", { result: "hit" }),
          copy("05:49", "lnd", { result: "hit" }),
          copy("05:50", "lnd", { result: "hit" }),
          copy("05:51", "lnd", { result: "miss" }),
        ]),
      ).toEqual(["0548 Landed", "0551 Miss"]);
    });

    test("is the state's when the state came back after another, whatever the result", () => {
      expect(
        texts([
          copy("05:48", "lnd", { result: "hit" }),
          copy("05:49", "exe", { result: "hit" }),
          copy("05:50", "lnd", { result: "miss" }),
        ]),
      ).toEqual(["0548 Landed", "0549 Flying", "0550 Landed"]);
    });

    test("of the oldest line the cap leaves is chosen against the line the cap dropped", () => {
      const copies = Array.from({ length: 51 }, (_, i) =>
        copy("05:00", "lnd", {
          modified: sec("2026-12-18T05:00:00+02:00") + i * 60,
          result: i === 0 ? undefined : i % 2 ? "hit" : "miss",
        }),
      );
      const lines = historyOf(copies, NOW);
      expect(lines).toHaveLength(50);
      expect(lines[0]?.text).toBe("0501 Hit");
      expect(lines[1]?.text).toBe("0502 Miss");
    });
  });

  test("gives every line a key, unique among them and the same for the same copies", () => {
    const copies = [
      copy("05:00", "acc"),
      copy("05:00", "exe", {}, ms("2026-12-18T05:00:50+02:00")),
      copy("05:10", "lnd"),
      copy("05:10", "done", { result: "hit" }, ms("2026-12-18T05:10:50+02:00")),
    ];
    const keys = historyOf(copies, NOW).map(({ key }) => key);
    expect(new Set(keys).size).toBe(4);
    expect(historyOf([...copies].reverse(), NOW).map(({ key }) => key)).toEqual(keys);
    expect(historyOf(copies, NOW + 60_000).map(({ key }) => key)).toEqual(keys);
  });

  test("keeps the keys of the lines it had when a newer copy comes", () => {
    const first = [copy("05:00", "acc"), copy("05:10", "exe")];
    const before = historyOf(first, NOW).map(({ key }) => key);
    const after = historyOf([...first, copy("05:20", "lnd")], NOW).map(({ key }) => key);
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(3);
  });
});

describe("readHistory", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const iso = (at: number): string => new Date(at).toISOString();

  /** One stored copy of a mission as TAK's archive writes it. */
  const eventXml = ({
    uid = MISSION,
    type = "b-m-r",
    at,
    state = "acc",
    detail = "",
    by,
  }: {
    uid?: string;
    type?: string;
    at: string;
    state?: MissionState;
    detail?: string;
    by?: string;
  }): string => {
    const time = ms(`2026-12-18T${at}:00+02:00`);
    const attributes = `v="1" k="mis" n="4" kind="recon" st="${state}" t0="${sec("2026-12-18T04:00:00+02:00")}" t1="${sec("2026-12-18T08:00:00+02:00")}" mod="${time / 1000}"${by ? ` by="${by}"` : ""}`;
    return `<event version="2.0" uid="${uid}" type="${type}" how="h-e" time="${iso(time)}" start="${iso(time)}" stale="${iso(time + 86_400_000)}"><point lat="60.17" lon="24.94" hae="9999999" ce="9999999" le="9999999"/><detail><contact callsign="Recon 4"/>${detail || `<__uavops ${attributes}/>`}</detail></event>`;
  };

  const answer = (xml: string, status = 200) =>
    vi.fn<typeof fetch>(async () => new Response(xml, { status }));

  test("asks for the mission's stored copies, once, with credentials", async () => {
    const fetch = answer("");
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    await readHistory({ kind: "mission", uid: MISSION }, controller.signal);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(urlText(url)).toMatch(
      new RegExp(`:8443/Marti/api/cot/xml/${MISSION}/all\\?secago=${LOOK_BACK_S}$`),
    );
    expect(init).toEqual({ credentials: "include", signal: controller.signal });
  });

  test("looks back as far as the board can keep a mission: 38 days", async () => {
    // 7 days the board keeps it after its window ends, and a window ends up to 30 days after its copy is written.
    expect(LOOK_BACK_S).toBe(38 * 24 * 3600);
    const fetch = answer("");
    vi.stubGlobal("fetch", fetch);
    await readHistory({ kind: "mission", uid: MISSION });
    expect(new URL(urlText(fetch.mock.calls[0]?.[0])).searchParams.get("secago")).toBe(
      String(LOOK_BACK_S),
    );
    expect(urlText(fetch.mock.calls[0]?.[0])).not.toContain("secago=604800");
  });

  test("encodes the uid in the path", async () => {
    const fetch = answer("");
    vi.stubGlobal("fetch", fetch);
    await readHistory({ kind: "mission", uid: "uavops.a/b?c" });
    expect(urlText(fetch.mock.calls[0]?.[0])).toContain(
      `/xml/uavops.a%2Fb%3Fc/all?secago=${LOOK_BACK_S}`,
    );
  });

  test("reads each copy as a mission, with its event's time and type", async () => {
    vi.stubGlobal(
      "fetch",
      answer(
        `<events>${eventXml({ at: "04:58", by: "CHARLIE-3" })}${eventXml({ at: "05:05", state: "exe" })}</events>`,
      ),
    );
    const copies = missionCopies(await readHistory({ kind: "mission", uid: MISSION }));
    expect(copies.map(({ item }) => item.state)).toEqual(["acc", "exe"]);
    expect(copies.map(({ item }) => item.changedBy)).toEqual(["CHARLIE-3", undefined]);
    expect(copies.map(({ time }) => time)).toEqual([
      ms("2026-12-18T04:58:00+02:00"),
      ms("2026-12-18T05:05:00+02:00"),
    ]);
    expect(copies.map(({ type }) => type)).toEqual(["b-m-r", "b-m-r"]);
    expect(historyOf(copies, NOW).map(({ text }) => text)).toEqual([
      "0458 Accepted by CHARLIE-3",
      "0505 Flying",
    ]);
  });

  test("leaves out the copies of another uid", async () => {
    vi.stubGlobal(
      "fetch",
      answer(
        `<events>${eventXml({ uid: uidOf(9), at: "04:00" })}${eventXml({ at: "04:58" })}${eventXml({ uid: `${MISSION}.p1`, at: "04:59" })}</events>`,
      ),
    );
    const copies = await readHistory({ kind: "mission", uid: MISSION });
    expect(copies).toHaveLength(1);
    expect(copies[0]?.item.uid).toBe(MISSION);
  });

  test("leaves out events that do not read as a mission", async () => {
    const track = `<__uavops v="1" k="trk" m="${MISSION}"/>`;
    const corridor = `<__uavops v="1" k="cor" on="1j-2" t0="${sec("2026-12-18T04:00:00+02:00")}" t1="${sec("2026-12-18T08:00:00+02:00")}" by="HQ-1" mod="${sec("2026-12-18T04:00:00+02:00")}"/>`;
    vi.stubGlobal(
      "fetch",
      answer(
        `<events>${[
          // Not an item of the family at all.
          eventXml({ at: "04:00", detail: '<status battery="90"/>' }),
          // An air track under the mission's own uid.
          eventXml({ at: "04:10", type: "a-f-A-M-H-Q", detail: track }),
          // A corridor card, and a mission of the wrong carrier.
          eventXml({ at: "04:20", type: "u-d-f", detail: corridor }),
          eventXml({ at: "04:30", type: "a-f-G" }),
          // A mission that does not read: the wrong state.
          eventXml({ at: "04:40", state: "nope" as MissionState }),
          eventXml({ at: "04:58" }),
        ].join("")}</events>`,
      ),
    );
    const copies = await readHistory({ kind: "mission", uid: MISSION });
    expect(copies.map(({ time }) => time)).toEqual([ms("2026-12-18T04:58:00+02:00")]);
  });

  test("gives the two good copies of an answer that has a broken event between them", async () => {
    const broken = [
      // A mission with nothing a mission needs.
      eventXml({ at: "05:00", detail: '<__uavops v="1" k="mis"/>' }),
      // An event with no detail and one with no attributes at all.
      `<event version="2.0" uid="${MISSION}" type="b-m-r" how="h-e"/>`,
      "<event/>",
    ];
    for (const one of broken) {
      vi.stubGlobal(
        "fetch",
        answer(
          `<events>${eventXml({ at: "04:58", by: "CHARLIE-3" })}${one}${eventXml({ at: "05:05", state: "exe" })}</events>`,
        ),
      );
      const copies = missionCopies(await readHistory({ kind: "mission", uid: MISSION }));
      expect(copies.map(({ item }) => item.state)).toEqual(["acc", "exe"]);
    }
  });

  test("is empty when TAK answers 404 for no stored copy", async () => {
    vi.stubGlobal("fetch", answer("", 404));
    await expect(readHistory({ kind: "mission", uid: MISSION })).resolves.toEqual([]);
  });

  test("is empty for an answer with no event", async () => {
    vi.stubGlobal("fetch", answer("<events/>"));
    await expect(readHistory({ kind: "mission", uid: MISSION })).resolves.toEqual([]);
  });

  test("rejects when TAK does not allow the read", async () => {
    vi.stubGlobal("fetch", answer("", 403));
    await expect(readHistory({ kind: "mission", uid: MISSION })).rejects.toBeInstanceOf(
      TakRequestError,
    );
    await expect(readHistory({ kind: "mission", uid: MISSION })).rejects.toMatchObject({
      status: 403,
    });
  });

  test("rejects when TAK fails", async () => {
    vi.stubGlobal("fetch", answer("", 500));
    await expect(readHistory({ kind: "mission", uid: MISSION })).rejects.toMatchObject({
      status: 500,
    });
  });

  test("rejects when the request fails or is aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network");
      }),
    );
    await expect(readHistory({ kind: "mission", uid: MISSION })).rejects.toThrow("network");
  });

  test("rejects an answer over two megabytes, before it is all in memory", async () => {
    const megabyte = new Uint8Array(1_048_576);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (sent++ < 5) controller.enqueue(megabyte);
        else controller.close();
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    // Not `rejects.toThrow` on the answer's size alone: an accepted answer would be printed whole.
    const outcome = await readHistory({ kind: "mission", uid: MISSION }).then(
      () => "accepted",
      (err: Error) => err.message,
    );
    expect(outcome).toMatch(/over 2 MB/);
    expect(sent).toBeLessThan(5);
  });

  test("takes an answer of two megabytes", async () => {
    const padding = "x".repeat(1_048_576 * 2 - 1000);
    const xml = `<events>${eventXml({ at: "04:58" })}<!--${padding}--></events>`;
    expect(new TextEncoder().encode(xml).length).toBeLessThanOrEqual(2 * 1_048_576);
    vi.stubGlobal("fetch", answer(xml));
    await expect(readHistory({ kind: "mission", uid: MISSION })).resolves.toHaveLength(1);
  });

  test("hostile text in a copy is passed on as it came, for the screen to draw as text", async () => {
    vi.stubGlobal(
      "fetch",
      answer(`<events>${eventXml({ at: "04:58", by: "&lt;img src=x onerror=a()&gt;" })}</events>`),
    );
    const copies = missionCopies(await readHistory({ kind: "mission", uid: MISSION }));
    expect(copies[0]?.item.changedBy).toBe("<img src=x onerror=a()>");
    expect(historyOf(copies, NOW)[0]?.text).toBe("0458 Accepted by <img src=x onerror=a()>");
  });
});

// The two cards' histories: a corridor and a quota are read as a mission is, and say their own words.

const CORRIDOR = `uavops.cor.${(1).toString(16).padStart(32, "0")}`;
// The first 32 hex of the SHA-256 of `KILO-4|1j-2`, computed outside the code under test.
const QUOTA = "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e";

const READY: DeskSetup = {
  kind: "ready",
  path: (id) => ({ "1j-2": "2R/1J", "1j-3": "3R/1J" })[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

const SIX = sec("2026-12-18T06:00:00+02:00");
const EIGHTEEN = sec("2026-12-18T18:00:00+02:00");

/** A stored copy of the corridor: written today at `at`, for 2R/1J from 0600 to 1800 unless told. */
const corridorCopy = (
  at: string,
  over: Partial<CorridorCard> = {},
  time = ms(`2026-12-18T${at}:30+02:00`),
): Held<CorridorCard> => ({
  item: {
    k: "cor",
    uid: CORRIDOR,
    name: "Lehto",
    on: "1j-2",
    start: SIX,
    end: EIGHTEEN,
    by: "HQ-1",
    modified: sec(`2026-12-18T${at}:00+02:00`),
    ...over,
  },
  time,
  type: "u-d-f",
});

/** A stored copy of the quota: written today at `at`, 3 a day from 0600 to 1800 unless told. */
const quotaCopy = (
  at: string,
  over: Partial<UavopsQuota> = {},
  time = ms(`2026-12-18T${at}:30+02:00`),
): Held<UavopsQuota> => ({
  item: {
    k: "quo",
    uid: QUOTA,
    to: "KILO-4",
    on: "1j-2",
    perDay: 3,
    start: SIX,
    end: EIGHTEEN,
    by: "HQ-1",
    modified: sec(`2026-12-18T${at}:00+02:00`),
    ...over,
  },
  time,
  type: "b-m-p-s-m",
});

const lines = (copies: Copy[], kind: "corridor" | "quota", setup: DeskSetup = READY): string[] =>
  linesOf(kind, copies, setup, NOW).map(({ text }) => text);

describe("linesOf a corridor", () => {
  const said = (copies: Held<CorridorCard>[], setup: DeskSetup = READY): string[] =>
    lines(copies, "corridor", setup);

  test("is empty for no copy", () => {
    expect(said([])).toEqual([]);
  });

  test("says the time, the name, the unit words, the hours and who wrote it", () => {
    expect(said([corridorCopy("06:12")])).toEqual(["0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
  });

  test("says Unit not known while the setup does not name the unit", () => {
    expect(said([corridorCopy("06:12")], NO_SETUP)).toEqual([
      "0612 Lehto, Unit not known, 0600 to 1800 by HQ-1",
    ]);
  });

  test("keeps a line for a change of hours", () => {
    expect(
      said([
        corridorCopy("06:12"),
        corridorCopy("06:40", { start: sec("2026-12-18T07:00:00+02:00") }),
        corridorCopy("06:50", { end: sec("2026-12-18T19:00:00+02:00") }),
      ]),
    ).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0640 Lehto, 2R/1J, 0700 to 1800 by HQ-1",
      "0650 Lehto, 2R/1J, 0600 to 1900 by HQ-1",
    ]);
  });

  test("keeps a line for a change of name", () => {
    expect(said([corridorCopy("06:12"), corridorCopy("06:40", { name: "Suo" })])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0640 Suo, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("keeps a line for a change of unit", () => {
    expect(said([corridorCopy("06:12"), corridorCopy("06:40", { on: "1j-3" })])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0640 Lehto, 3R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("keeps a line for a change of who wrote it", () => {
    expect(said([corridorCopy("06:12"), corridorCopy("06:40", { by: "HQ-2" })])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0640 Lehto, 2R/1J, 0600 to 1800 by HQ-2",
    ]);
  });

  test("says Ended and the end when the copy ended the card as it was written", () => {
    const end = sec("2026-12-18T09:00:00+02:00");
    expect(
      said([
        corridorCopy("06:12"),
        // Written after the end: the card is ended.
        corridorCopy("09:30", { end }),
        // Written at the end: ended too.
        corridorCopy("09:40", { end: sec("2026-12-18T09:40:00+02:00") }),
        // Written a second before the end: still running.
        corridorCopy("09:50", { end: sec("2026-12-18T09:50:01+02:00") }),
      ]),
    ).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0930 Lehto, 2R/1J, Ended 0900 by HQ-1",
      "0940 Lehto, 2R/1J, Ended 0940 by HQ-1",
      "0950 Lehto, 2R/1J, 0600 to 0950 by HQ-1",
    ]);
  });

  test("keeps the first of copies that say the same, so the line carries the time of the change", () => {
    expect(said([corridorCopy("06:20"), corridorCopy("06:12")])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("compares a copy with the line kept before it, not with a copy that was left out", () => {
    const other = { start: sec("2026-12-18T07:00:00+02:00") };
    expect(
      said([
        corridorCopy("06:12"),
        corridorCopy("06:20"),
        corridorCopy("06:30", other),
        corridorCopy("06:40", other),
        corridorCopy("06:50"),
      ]),
    ).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0630 Lehto, 2R/1J, 0700 to 1800 by HQ-1",
      "0650 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("orders the copies by their last change, then by the time of their events", () => {
    const a = corridorCopy("06:00", { by: "FIRST" }, ms("2026-12-18T06:00:10+02:00"));
    const b = corridorCopy("06:00", { by: "SECOND" }, ms("2026-12-18T06:00:40+02:00"));
    const c = corridorCopy("05:00", { by: "EARLIER" });
    const expected = [
      "0500 Lehto, 2R/1J, 0600 to 1800 by EARLIER",
      "0600 Lehto, 2R/1J, 0600 to 1800 by FIRST",
      "0600 Lehto, 2R/1J, 0600 to 1800 by SECOND",
    ];
    expect(said([b, c, a])).toEqual(expected);
    expect(said([a, b, c])).toEqual(expected);
  });

  test("does not change the list it is given", () => {
    const copies = [corridorCopy("06:40", { by: "B" }), corridorCopy("06:12", { by: "A" })];
    said(copies);
    expect(copies.map(({ item }) => item.by)).toEqual(["B", "A"]);
  });

  test("drops a copy more than an hour ahead of the clock, and keeps one exactly an hour ahead", () => {
    const ahead = (seconds: number) =>
      corridorCopy("06:30", { modified: NOW_S + seconds, by: "AHEAD" });
    expect(said([corridorCopy("06:12"), ahead(HOUR + 1)])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
    expect(said([corridorCopy("06:12"), ahead(HOUR)])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "1500 Lehto, 2R/1J, 0600 to 1800 by AHEAD",
    ]);
    expect(said([ahead(3 * HOUR)])).toEqual([]);
  });

  test("a copy ahead of the clock cannot make its neighbours collapse", () => {
    const ahead = corridorCopy("06:20", { modified: NOW_S + 2 * HOUR, by: "AHEAD" });
    expect(said([corridorCopy("06:12"), ahead, corridorCopy("06:30", { name: "Suo" })])).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0630 Suo, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("a line of an earlier day carries its date", () => {
    expect(said([corridorCopy("23:58", { modified: sec("2026-12-17T23:58:00+02:00") })])).toEqual([
      "17.12. 2358 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
    ]);
  });

  test("shows at most the newest 50 lines", () => {
    const copies = Array.from({ length: 60 }, (_, i) =>
      corridorCopy("05:00", {
        modified: sec("2026-12-18T05:00:00+02:00") + i * 60,
        by: `CALL-${i}`,
      }),
    );
    const shown = said(copies);
    expect(shown).toHaveLength(50);
    expect(shown[0]).toBe("0510 Lehto, 2R/1J, 0600 to 1800 by CALL-10");
    expect(shown.at(-1)).toBe("0559 Lehto, 2R/1J, 0600 to 1800 by CALL-59");
  });

  test("counts the cap in lines, not copies", () => {
    // 60 distinct changes, then 70 re-sends of the last one's words a minute apart: the cap goes on the 60 lines the
    // collapse leaves, not on the 130 copies, so the re-sends cannot push the older lines out.
    const changes = Array.from({ length: 60 }, (_, i) =>
      corridorCopy("05:00", {
        modified: sec("2026-12-18T05:00:00+02:00") + i * 60,
        by: `CALL-${i}`,
      }),
    );
    const resends = Array.from({ length: 70 }, (_, i) =>
      corridorCopy("06:00", { modified: sec("2026-12-18T06:00:00+02:00") + i * 60, by: "CALL-59" }),
    );
    const shown = said([...changes, ...resends]);
    expect(shown).toHaveLength(50);
    expect(shown[0]).toBe("0510 Lehto, 2R/1J, 0600 to 1800 by CALL-10");
    expect(shown.at(-1)).toBe("0559 Lehto, 2R/1J, 0600 to 1800 by CALL-59");
  });

  test("gives every line a key, unique among them and the same for the same copies", () => {
    const copies = [
      corridorCopy("06:00", { by: "A" }),
      corridorCopy("06:00", { by: "B" }, ms("2026-12-18T06:00:50+02:00")),
      corridorCopy("06:10", { by: "C" }),
      corridorCopy("06:10", { by: "D" }, ms("2026-12-18T06:10:50+02:00")),
    ];
    const keys = linesOf("corridor", copies, READY, NOW).map(({ key }) => key);
    expect(new Set(keys).size).toBe(4);
    expect(linesOf("corridor", [...copies].reverse(), READY, NOW).map(({ key }) => key)).toEqual(
      keys,
    );
    expect(linesOf("corridor", copies, READY, NOW + 60_000).map(({ key }) => key)).toEqual(keys);
  });

  test("keeps the keys of the lines it had when a newer copy comes", () => {
    const first = [corridorCopy("06:00", { by: "A" }), corridorCopy("06:10", { by: "B" })];
    const before = linesOf("corridor", first, READY, NOW).map(({ key }) => key);
    const after = linesOf(
      "corridor",
      [...first, corridorCopy("06:20", { by: "C" })],
      READY,
      NOW,
    ).map(({ key }) => key);
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(3);
  });

  describe("the hours carry their day", () => {
    test("hours on the day of the clock read plain", () => {
      expect(
        said([
          corridorCopy("06:12", {
            start: sec("2026-12-18T00:30:00+02:00"),
            end: sec("2026-12-18T23:45:00+02:00"),
          }),
        ]),
      ).toEqual(["0612 Lehto, 2R/1J, 0030 to 2345 by HQ-1"]);
    });

    test("hours on another day carry the date, each end its own", () => {
      const on = (start: string, end: string) =>
        said([corridorCopy("06:12", { start: sec(start), end: sec(end) })]);
      expect(on("2026-12-19T06:00:00+02:00", "2026-12-19T18:00:00+02:00")).toEqual([
        "0612 Lehto, 2R/1J, 19.12. 0600 to 19.12. 1800 by HQ-1",
      ]);
      expect(on("2026-12-17T22:00:00+02:00", "2026-12-18T07:00:00+02:00")).toEqual([
        "0612 Lehto, 2R/1J, 17.12. 2200 to 0700 by HQ-1",
      ]);
      expect(on("2026-12-18T22:00:00+02:00", "2026-12-19T02:00:00+02:00")).toEqual([
        "0612 Lehto, 2R/1J, 2200 to 19.12. 0200 by HQ-1",
      ]);
    });

    test("the same clock hours moved by one day add a line", () => {
      const moved = (days: number) => ({
        start: SIX + days * 86_400,
        end: EIGHTEEN + days * 86_400,
      });
      expect(
        said([
          corridorCopy("06:12"),
          corridorCopy("06:40", moved(1)),
          corridorCopy("06:50", moved(1)),
          corridorCopy("07:00", moved(2)),
        ]),
      ).toEqual([
        "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
        "0640 Lehto, 2R/1J, 19.12. 0600 to 19.12. 1800 by HQ-1",
        "0700 Lehto, 2R/1J, 20.12. 0600 to 20.12. 1800 by HQ-1",
      ]);
    });

    test("an ending on another day carries its date", () => {
      const ended = (day: string) =>
        corridorCopy("23:58", {
          modified: sec(`2026-12-${day}T23:58:00+02:00`),
          end: sec(`2026-12-${day}T21:00:00+02:00`),
        });
      expect(said([ended("17")])).toEqual(["17.12. 2358 Lehto, 2R/1J, Ended 17.12. 2100 by HQ-1"]);
      expect(said([ended("16"), ended("17")])).toEqual([
        "16.12. 2358 Lehto, 2R/1J, Ended 16.12. 2100 by HQ-1",
        "17.12. 2358 Lehto, 2R/1J, Ended 17.12. 2100 by HQ-1",
      ]);
    });
  });

  test("passes hostile text on as it came, for the screen to draw as text", () => {
    const nasty = "<img src=x onerror=a()>";
    expect(said([corridorCopy("06:12", { name: nasty, by: nasty })])).toEqual([
      `0612 ${nasty}, 2R/1J, 0600 to 1800 by ${nasty}`,
    ]);
  });
});

describe("linesOf a quota", () => {
  const said = (copies: Held<UavopsQuota>[]): string[] => lines(copies, "quota");

  test("is empty for no copy", () => {
    expect(said([])).toEqual([]);
  });

  test("says the time, the number a day, the hours and who wrote it", () => {
    expect(said([quotaCopy("06:12")])).toEqual(["0612 3 a day, 0600 to 1800 by HQ-1"]);
  });

  test("says the same words whatever the setup knows: the unit is not in a quota's line", () => {
    expect(lines([quotaCopy("06:12")], "quota", NO_SETUP)).toEqual(said([quotaCopy("06:12")]));
  });

  test("keeps a line for a change of the number", () => {
    expect(said([quotaCopy("06:12"), quotaCopy("06:40", { perDay: 5 })])).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "0640 5 a day, 0600 to 1800 by HQ-1",
    ]);
  });

  test("keeps a line for a change of hours", () => {
    expect(
      said([quotaCopy("06:12"), quotaCopy("06:40", { start: sec("2026-12-18T07:00:00+02:00") })]),
    ).toEqual(["0612 3 a day, 0600 to 1800 by HQ-1", "0640 3 a day, 0700 to 1800 by HQ-1"]);
  });

  test("keeps a line for a change of who wrote it", () => {
    expect(said([quotaCopy("06:12"), quotaCopy("06:40", { by: "HQ-2" })])).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "0640 3 a day, 0600 to 1800 by HQ-2",
    ]);
  });

  test("says Ended and the end when the copy ended the card as it was written", () => {
    expect(
      said([
        quotaCopy("06:12"),
        quotaCopy("09:30", { end: sec("2026-12-18T09:00:00+02:00") }),
        quotaCopy("09:40", { end: sec("2026-12-18T09:40:00+02:00"), perDay: 4 }),
      ]),
    ).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "0930 3 a day, Ended 0900 by HQ-1",
      "0940 4 a day, Ended 0940 by HQ-1",
    ]);
  });

  test("keeps one line for copies that say the same, and compares with the line kept before", () => {
    expect(
      said([
        quotaCopy("06:12"),
        quotaCopy("06:20"),
        quotaCopy("06:30", { perDay: 5 }),
        quotaCopy("06:40"),
      ]),
    ).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "0630 5 a day, 0600 to 1800 by HQ-1",
      "0640 3 a day, 0600 to 1800 by HQ-1",
    ]);
  });

  test("orders the copies by their last change, then by the time of their events", () => {
    const a = quotaCopy("06:00", { by: "FIRST" }, ms("2026-12-18T06:00:10+02:00"));
    const b = quotaCopy("06:00", { by: "SECOND" }, ms("2026-12-18T06:00:40+02:00"));
    const c = quotaCopy("05:00", { by: "EARLIER" });
    const expected = [
      "0500 3 a day, 0600 to 1800 by EARLIER",
      "0600 3 a day, 0600 to 1800 by FIRST",
      "0600 3 a day, 0600 to 1800 by SECOND",
    ];
    expect(said([b, c, a])).toEqual(expected);
    expect(said([a, b, c])).toEqual(expected);
  });

  test("drops a copy more than an hour ahead of the clock, and keeps one exactly an hour ahead", () => {
    const ahead = (seconds: number) => quotaCopy("06:30", { modified: NOW_S + seconds, perDay: 9 });
    expect(said([quotaCopy("06:12"), ahead(HOUR + 1)])).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
    ]);
    expect(said([quotaCopy("06:12"), ahead(HOUR)])).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "1500 9 a day, 0600 to 1800 by HQ-1",
    ]);
  });

  test("a line of an earlier day carries its date", () => {
    expect(said([quotaCopy("23:58", { modified: sec("2026-12-17T23:58:00+02:00") })])).toEqual([
      "17.12. 2358 3 a day, 0600 to 1800 by HQ-1",
    ]);
  });

  test("shows at most the newest 50 lines", () => {
    const copies = Array.from({ length: 60 }, (_, i) =>
      quotaCopy("05:00", { modified: sec("2026-12-18T05:00:00+02:00") + i * 60, by: `CALL-${i}` }),
    );
    const shown = said(copies);
    expect(shown).toHaveLength(50);
    expect(shown[0]).toBe("0510 3 a day, 0600 to 1800 by CALL-10");
    expect(shown.at(-1)).toBe("0559 3 a day, 0600 to 1800 by CALL-59");
  });

  test("counts the cap in lines, not copies", () => {
    // 60 distinct changes, then 70 re-sends of the last one's words a minute apart: the cap goes on the 60 lines the
    // collapse leaves, not on the 130 copies, so the re-sends cannot push the older lines out.
    const changes = Array.from({ length: 60 }, (_, i) =>
      quotaCopy("05:00", { modified: sec("2026-12-18T05:00:00+02:00") + i * 60, by: `CALL-${i}` }),
    );
    const resends = Array.from({ length: 70 }, (_, i) =>
      quotaCopy("06:00", { modified: sec("2026-12-18T06:00:00+02:00") + i * 60, by: "CALL-59" }),
    );
    const shown = said([...changes, ...resends]);
    expect(shown).toHaveLength(50);
    expect(shown[0]).toBe("0510 3 a day, 0600 to 1800 by CALL-10");
    expect(shown.at(-1)).toBe("0559 3 a day, 0600 to 1800 by CALL-59");
  });

  test("gives every line a key, unique among them and the same for the same copies", () => {
    const copies = [
      quotaCopy("06:00", { by: "A" }),
      quotaCopy("06:00", { by: "B" }, ms("2026-12-18T06:00:50+02:00")),
      quotaCopy("06:10", { by: "C" }),
    ];
    const keys = linesOf("quota", copies, READY, NOW).map(({ key }) => key);
    expect(new Set(keys).size).toBe(3);
    expect(linesOf("quota", [...copies].reverse(), READY, NOW).map(({ key }) => key)).toEqual(keys);
  });

  describe("the hours carry their day", () => {
    test("hours on the day of the clock read plain", () => {
      expect(
        said([
          quotaCopy("06:12", {
            start: sec("2026-12-18T00:30:00+02:00"),
            end: sec("2026-12-18T23:45:00+02:00"),
          }),
        ]),
      ).toEqual(["0612 3 a day, 0030 to 2345 by HQ-1"]);
    });

    test("hours on another day carry the date, each end its own", () => {
      const on = (start: string, end: string) =>
        said([quotaCopy("06:12", { start: sec(start), end: sec(end) })]);
      expect(on("2026-12-19T06:00:00+02:00", "2026-12-19T18:00:00+02:00")).toEqual([
        "0612 3 a day, 19.12. 0600 to 19.12. 1800 by HQ-1",
      ]);
      expect(on("2026-12-17T22:00:00+02:00", "2026-12-18T07:00:00+02:00")).toEqual([
        "0612 3 a day, 17.12. 2200 to 0700 by HQ-1",
      ]);
      expect(on("2026-12-18T22:00:00+02:00", "2026-12-19T02:00:00+02:00")).toEqual([
        "0612 3 a day, 2200 to 19.12. 0200 by HQ-1",
      ]);
    });

    test("the same clock hours moved by one day add a line", () => {
      const moved = (days: number) => ({
        start: SIX + days * 86_400,
        end: EIGHTEEN + days * 86_400,
      });
      expect(
        said([
          quotaCopy("06:12"),
          quotaCopy("06:40", moved(1)),
          quotaCopy("06:50", moved(1)),
          quotaCopy("07:00", moved(2)),
        ]),
      ).toEqual([
        "0612 3 a day, 0600 to 1800 by HQ-1",
        "0640 3 a day, 19.12. 0600 to 19.12. 1800 by HQ-1",
        "0700 3 a day, 20.12. 0600 to 20.12. 1800 by HQ-1",
      ]);
    });

    test("an ending on another day carries its date", () => {
      const ended = (day: string) =>
        quotaCopy("23:58", {
          modified: sec(`2026-12-${day}T23:58:00+02:00`),
          end: sec(`2026-12-${day}T21:00:00+02:00`),
        });
      expect(said([ended("17")])).toEqual(["17.12. 2358 3 a day, Ended 17.12. 2100 by HQ-1"]);
      expect(said([ended("16"), ended("17")])).toEqual([
        "16.12. 2358 3 a day, Ended 16.12. 2100 by HQ-1",
        "17.12. 2358 3 a day, Ended 17.12. 2100 by HQ-1",
      ]);
    });
  });

  test("passes hostile text on as it came, for the screen to draw as text", () => {
    const by = "<img src=x onerror=a()>";
    expect(said([quotaCopy("06:12", { by })])).toEqual([`0612 3 a day, 0600 to 1800 by ${by}`]);
  });
});

describe("linesOf", () => {
  const mixed: Copy[] = [
    copy("04:58", "acc"),
    corridorCopy("06:12"),
    quotaCopy("06:12"),
    copy("05:05", "exe"),
  ];

  test("picks the words of the kind it is asked for, and the copies of that kind only", () => {
    const of = (kind: "mission" | "corridor" | "quota") =>
      linesOf(kind, mixed, READY, NOW).map(({ text }) => text);
    expect(of("mission")).toEqual(["0458 Accepted", "0505 Flying"]);
    expect(of("corridor")).toEqual(["0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
    expect(of("quota")).toEqual(["0612 3 a day, 0600 to 1800 by HQ-1"]);
  });

  test("gives a mission the lines historyOf gives it, whatever the setup", () => {
    const copies = [copy("04:58", "acc"), copy("05:05", "exe", { changedBy: "CHARLIE-3" })];
    expect(linesOf("mission", copies, READY, NOW)).toEqual(historyOf(copies, NOW));
    expect(linesOf("mission", copies, NO_SETUP, NOW)).toEqual(historyOf(copies, NOW));
  });

  test("gives a corridor and a quota the lines cardHistoryOf gives them", () => {
    const corridors = [corridorCopy("06:12"), corridorCopy("06:40", { name: "Suo" })];
    const quotas = [quotaCopy("06:12"), quotaCopy("06:40", { perDay: 5 })];
    expect(linesOf("corridor", corridors, READY, NOW)).toEqual(
      cardHistoryOf(corridors, READY, NOW),
    );
    expect(linesOf("quota", quotas, READY, NOW)).toEqual(cardHistoryOf(quotas, READY, NOW));
    expect(cardHistoryOf(quotas, READY, NOW).map(({ text }) => text)).toEqual([
      "0612 3 a day, 0600 to 1800 by HQ-1",
      "0640 5 a day, 0600 to 1800 by HQ-1",
    ]);
  });

  test("is empty for no copy, and for copies of no such kind", () => {
    for (const kind of ["mission", "corridor", "quota"] as const) {
      expect(linesOf(kind, [], READY, NOW)).toEqual([]);
    }
    expect(linesOf("corridor", [copy("04:58", "acc"), quotaCopy("06:12")], READY, NOW)).toEqual([]);
    expect(linesOf("mission", [corridorCopy("06:12")], READY, NOW)).toEqual([]);
  });
});

describe("readHistory of a corridor and a quota", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const iso = (at: number): string => new Date(at).toISOString();

  const point = (lat: number, lon: number) => `<link point="${lat},${lon}"/>`;
  /** A closed shape of 3 corners, as the phones draw a corridor; `lat` moves it. */
  const shape = (lat: number) =>
    [point(lat, 24.9), point(lat + 0.01, 24.9), point(lat, 25), point(lat, 24.9)].join("");

  /** One stored copy of a card as TAK's archive writes it; `shaped` adds the closed shape a corridor has. */
  const cardXml = ({
    uid,
    type,
    at,
    name,
    attributes,
    shaped = false,
  }: {
    uid: string;
    type: string;
    at: string;
    name: string;
    attributes: string;
    shaped?: boolean;
  }): string => {
    const time = ms(`2026-12-18T${at}:00+02:00`);
    return `<event version="2.0" uid="${uid}" type="${type}" how="h-e" time="${iso(time)}" start="${iso(time)}" stale="${iso(time + 86_400_000)}"><point lat="60.17" lon="24.94" hae="9999999" ce="9999999" le="9999999"/><detail><contact callsign="${name}"/>${shaped ? shape(60) : ""}<__uavops v="1" ${attributes} mod="${time / 1000}"/></detail></event>`;
  };

  const corridorXml = (at: string, uid = CORRIDOR, name = "Lehto"): string =>
    cardXml({
      uid,
      type: "u-d-f",
      at,
      name,
      attributes: `k="cor" on="1j-2" t0="${SIX}" t1="${EIGHTEEN}" by="HQ-1"`,
      shaped: true,
    });

  const quotaXml = (at: string, uid = QUOTA): string =>
    cardXml({
      uid,
      type: "b-m-p-s-m",
      at,
      name: "Quota KILO-4 on 2R/1J",
      attributes: `k="quo" to="KILO-4" on="1j-2" n="3" t0="${SIX}" t1="${EIGHTEEN}" by="HQ-1"`,
    });

  const missionXml = (at: string, uid = MISSION): string => {
    const time = ms(`2026-12-18T${at}:00+02:00`);
    return `<event version="2.0" uid="${uid}" type="b-m-r" how="h-e" time="${iso(time)}" start="${iso(time)}" stale="${iso(time + 86_400_000)}"><point lat="60.17" lon="24.94" hae="9999999" ce="9999999" le="9999999"/><detail><contact callsign="Recon 4"/><__uavops v="1" k="mis" n="4" kind="recon" st="acc" t0="${sec("2026-12-18T04:00:00+02:00")}" t1="${sec("2026-12-18T08:00:00+02:00")}" mod="${time / 1000}"/></detail></event>`;
  };

  const answer = (xml: string) => vi.fn<typeof fetch>(async () => new Response(xml));

  const OTHER_CORRIDOR = `uavops.cor.${(2).toString(16).padStart(32, "0")}`;

  /** One copy of each kind, and copies of other uids of each kind. */
  const everything = (): string =>
    `<events>${[
      missionXml("04:58"),
      corridorXml("06:12"),
      quotaXml("06:13"),
      missionXml("04:00", uidOf(9)),
      corridorXml("06:00", OTHER_CORRIDOR),
      corridorXml("06:14"),
    ].join("")}</events>`;

  test("asks TAK for the card's copies as for a mission's: the uid in the path, the same window and credentials", async () => {
    for (const [uid, kind] of [
      [CORRIDOR, "corridor"],
      [QUOTA, "quota"],
    ] as const) {
      const fetch = answer("");
      vi.stubGlobal("fetch", fetch);
      const controller = new AbortController();
      await readHistory({ kind, uid }, controller.signal);
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0] ?? [];
      expect(urlText(url)).toMatch(
        new RegExp(`:8443/Marti/api/cot/xml/${uid}/all\\?secago=${LOOK_BACK_S}$`),
      );
      expect(init).toEqual({ credentials: "include", signal: controller.signal });
    }
  });

  test("keeps only the copies of the asked kind and uid, for each of the three kinds", async () => {
    vi.stubGlobal("fetch", answer(everything()));
    const mission = await readHistory({ kind: "mission", uid: MISSION });
    expect(mission.map(({ item }) => [item.k, item.uid])).toEqual([["mis", MISSION]]);
    const corridor = await readHistory({ kind: "corridor", uid: CORRIDOR });
    expect(corridor.map(({ item }) => [item.k, item.uid])).toEqual([
      ["cor", CORRIDOR],
      ["cor", CORRIDOR],
    ]);
    const quota = await readHistory({ kind: "quota", uid: QUOTA });
    expect(quota.map(({ item }) => [item.k, item.uid])).toEqual([["quo", QUOTA]]);
  });

  test("gives each copy its event's time and type", async () => {
    vi.stubGlobal("fetch", answer(everything()));
    const corridor = await readHistory({ kind: "corridor", uid: CORRIDOR });
    expect(corridor.map(({ time, type }) => [time, type])).toEqual([
      [ms("2026-12-18T06:12:00+02:00"), "u-d-f"],
      [ms("2026-12-18T06:14:00+02:00"), "u-d-f"],
    ]);
    const quota = await readHistory({ kind: "quota", uid: QUOTA });
    expect(quota.map(({ time, type }) => [time, type])).toEqual([
      [ms("2026-12-18T06:13:00+02:00"), "b-m-p-s-m"],
    ]);
  });

  test("keeps nothing of a uid that is asked for as another kind", async () => {
    vi.stubGlobal("fetch", answer(everything()));
    for (const [uid, kind] of [
      [MISSION, "corridor"],
      [MISSION, "quota"],
      [CORRIDOR, "mission"],
      [CORRIDOR, "quota"],
      [QUOTA, "mission"],
      [QUOTA, "corridor"],
    ] as const) {
      await expect(readHistory({ kind, uid }), `${uid} as ${kind}`).resolves.toEqual([]);
    }
  });

  test("leaves out a quota whose uid is not the hash of its holder and its unit, as the readers do", async () => {
    const forged = `uavops.quo.${"0".repeat(32)}`;
    vi.stubGlobal("fetch", answer(`<events>${quotaXml("06:13", forged)}</events>`));
    await expect(readHistory({ kind: "quota", uid: forged })).resolves.toEqual([]);
  });

  test("is empty when TAK answers 404, and rejects when it fails, for a card as for a mission", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(readHistory({ kind: "corridor", uid: CORRIDOR })).resolves.toEqual([]);
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(readHistory({ kind: "quota", uid: QUOTA })).rejects.toMatchObject({ status: 500 });
  });
  describe("a corridor's copies are read by BattleLog's own corridor reader", () => {
    /** A stored copy of the corridor, `element` being its whole `<__uavops>` element; `extra` is its shape. */
    const copyXml = (
      at: string,
      element: string,
      { name = "Lehto", extra = shape(60), type = "u-d-f", uid = CORRIDOR } = {},
    ): string => {
      const time = ms(`2026-12-18T${at}:00+02:00`);
      return `<event version="2.0" uid="${uid}" type="${type}" how="h-e" time="${iso(time)}" start="${iso(time)}" stale="${iso(time + 86_400_000)}"><point lat="60.17" lon="24.94" hae="9999999" ce="9999999" le="9999999"/><detail>${name === "" ? "" : `<contact callsign="${name}"/>`}${extra}${element}</detail></event>`;
    };

    const hours = `t0="${SIX}" t1="${EIGHTEEN}" by="HQ-1"`;
    const elementAt = (at: string, attributes = hours, v = "1") =>
      `<__uavops v="${v}" k="cor" on="1j-2" ${attributes} mod="${sec(`2026-12-18T${at}:00+02:00`)}"/>`;
    const DAILY = ' typ="road" day="0600-1000,1400-1800" tz="Europe/Helsinki"';

    const history = async (...copies: string[]): Promise<Copy[]> => {
      vi.stubGlobal("fetch", answer(`<events>${copies.join("")}</events>`));
      return readHistory({ kind: "corridor", uid: CORRIDOR });
    };
    const linesOfCorridor = async (...copies: string[]): Promise<string[]> =>
      linesOf("corridor", await history(...copies), READY, NOW).map(({ text }) => text);

    test("a copy is what parseCorridor makes of its element, with the name of its contact", async () => {
      const [read] = await history(copyXml("06:12", elementAt("06:12")));
      expect(read?.item).toEqual({
        k: "cor",
        uid: CORRIDOR,
        name: "Lehto",
        on: "1j-2",
        start: SIX,
        end: EIGHTEEN,
        by: "HQ-1",
        modified: sec("2026-12-18T06:12:00+02:00"),
      });
    });

    test("a copy with daily hours is read, and its line says the corridor's hours as the others do", async () => {
      const daily = copyXml("06:40", elementAt("06:40", `${hours}${DAILY}`, "2"));
      expect(await history(daily)).toHaveLength(1);
      expect(await linesOfCorridor(daily)).toEqual(["0640 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
    });

    test("a copy that adds daily hours to the same hours adds no line, as the line says no more", async () => {
      expect(
        await linesOfCorridor(
          copyXml("06:12", elementAt("06:12")),
          copyXml("06:40", elementAt("06:40", `${hours}${DAILY}`, "2")),
        ),
      ).toEqual(["0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
    });

    test("a copy of version 2 with a type but no daily hours is read", async () => {
      expect(
        await history(copyXml("06:40", elementAt("06:40", `${hours} typ="water"`, "2"))),
      ).toHaveLength(1);
    });

    test("a corridor's whole story: a new corridor, daily hours added, hours moved, then ended", async () => {
      const lines = await linesOfCorridor(
        copyXml("06:12", elementAt("06:12")),
        copyXml("06:30", elementAt("06:30", `${hours}${DAILY}`, "2")),
        copyXml(
          "07:00",
          elementAt("07:00", `t0="${SIX}" t1="${EIGHTEEN + 3600}" by="HQ-1"${DAILY}`, "2"),
        ),
        copyXml(
          "09:00",
          elementAt("09:00", `t0="${SIX}" t1="${sec("2026-12-18T08:59:00+02:00")}" by="HQ-1"`),
        ),
      );
      expect(lines).toEqual([
        "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
        "0700 Lehto, 2R/1J, 0600 to 1900 by HQ-1",
        "0900 Lehto, 2R/1J, Ended 0859 by HQ-1",
      ]);
    });

    test("a copy that changed only the corridor's shape adds no line", async () => {
      expect(
        await linesOfCorridor(
          copyXml("06:12", elementAt("06:12"), { extra: shape(60) }),
          copyXml("06:20", elementAt("06:20"), { extra: shape(60.1) }),
          copyXml("06:30", elementAt("06:30"), { extra: shape(60.2) }),
        ),
      ).toEqual(["0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
    });

    test("leaves out a copy whose name is no text the phones take, as the corridor list does", async () => {
      // Empty, blank, 33 characters, a bar, a format character, a blank that draws nothing, outside the BMP.
      const names = ["", "   ", "x".repeat(33), "Le|hto", "Le\u200Bhto", "\u2800", "\u{1F600}"];
      for (const name of names) {
        expect(
          await history(copyXml("06:12", elementAt("06:12"), { name })),
          JSON.stringify(name),
        ).toEqual([]);
      }
      expect(
        await history(copyXml("06:12", elementAt("06:12"), { name: "x".repeat(32) })),
      ).toHaveLength(1);
    });

    test("leaves out a copy that parseCorridor refuses, and keeps the others", async () => {
      const t = (attributes: string) => elementAt("06:20", attributes);
      const refused = [
        // a version it does not know, hours that end before they start or last over 7 days, a bad unit or who
        copyXml("06:20", elementAt("06:20", hours, "3")),
        copyXml("06:20", t(`t0="${EIGHTEEN}" t1="${SIX}" by="HQ-1"`)),
        copyXml("06:20", t(`t0="${SIX}" t1="${SIX + 8 * 86_400}" by="HQ-1"`)),
        copyXml("06:20", elementAt("06:20", hours).replace('on="1j-2"', 'on="1j 2"')),
        copyXml("06:20", t(`t0="${SIX}" t1="${EIGHTEEN}" by="H|Q"`)),
        // daily hours with no zone, a zone the runtime does not know, a type it does not know
        copyXml("06:20", elementAt("06:20", `${hours} typ="road" day="0600-1800"`, "2")),
        copyXml(
          "06:20",
          elementAt("06:20", `${hours} typ="road" day="0600-1800" tz="Mars/Base"`, "2"),
        ),
        copyXml("06:20", elementAt("06:20", `${hours} typ="rail"`, "2")),
        // another kind, another carrier, no element, a mod a month away from the event
        copyXml("06:20", elementAt("06:20").replace('k="cor"', 'k="mis"')),
        copyXml("06:20", elementAt("06:20"), { type: "b-m-p-s-m" }),
        copyXml("06:20", ""),
        copyXml("06:20", elementAt("06:20").replace(/mod="\d+"/, `mod="${SIX - 40 * 86_400}"`)),
      ];
      const copies = await history(
        copyXml("06:12", elementAt("06:12")),
        ...refused,
        copyXml("06:30", elementAt("06:30")),
      );
      expect(copies.map(({ item }) => item.k)).toEqual(["cor", "cor"]);
    });

    test("leaves out a copy with no closed shape of 3 to 200 corners, as the feed does, and keeps one with 3 and with 200", async () => {
      const ring = (corners: number) => {
        const points = Array.from({ length: corners }, (_, i) => point(60 + i / 10_000, 24.9));
        return [...points, points[0]].join("");
      };
      // 2 corners: three links, the last the first. Open: the last is not the first. None: no link at all.
      const open = [point(60, 24.9), point(60.01, 24.9), point(60, 25)].join("");
      const copies = await history(
        copyXml("06:10", elementAt("06:10"), { extra: ring(2) }),
        copyXml("06:11", elementAt("06:11"), { extra: "" }),
        copyXml("06:12", elementAt("06:12"), { extra: open }),
        copyXml("06:13", elementAt("06:13"), { extra: ring(201) }),
        copyXml("06:14", elementAt("06:14"), { extra: ring(3) }),
        copyXml("06:15", elementAt("06:15"), { extra: ring(200) }),
      );
      expect(copies.map(({ item }) => item.modified)).toEqual([
        sec("2026-12-18T06:14:00+02:00"),
        sec("2026-12-18T06:15:00+02:00"),
      ]);
    });

    test("a copy with 2 corners and a copy with no shape give no line, beside a copy that gives one", async () => {
      const twoCorners = [point(60, 24.9), point(60.01, 24.9), point(60, 24.9)].join("");
      expect(
        await linesOfCorridor(
          copyXml("06:10", elementAt("06:10"), { extra: twoCorners }),
          copyXml("06:11", elementAt("06:11"), { extra: "" }),
          copyXml("06:12", elementAt("06:12")),
        ),
      ).toEqual(["0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1"]);
      expect(
        await linesOfCorridor(
          copyXml("06:10", elementAt("06:10"), { extra: twoCorners }),
          copyXml("06:11", elementAt("06:11"), { extra: "" }),
        ),
      ).toEqual([]);
    });

    test("a copy whose event time differs from its mod gives a line timed by the mod", async () => {
      expect(await linesOfCorridor(copyXml("06:30", elementAt("06:12")))).toEqual([
        "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      ]);
    });

    test("the lines are ordered by the mods, whatever the times of the events", async () => {
      const seven = `t0="${sec("2026-12-18T07:00:00+02:00")}" t1="${EIGHTEEN}" by="HQ-1"`;
      expect(
        await linesOfCorridor(
          copyXml("06:40", elementAt("06:12")),
          copyXml("06:20", elementAt("06:30", seven)),
        ),
      ).toEqual([
        "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
        "0630 Lehto, 2R/1J, 0700 to 1800 by HQ-1",
      ]);
    });

    test("leaves out the copies of another uid, as it does for a mission", async () => {
      const copies = await history(
        copyXml("06:00", elementAt("06:00"), { uid: OTHER_CORRIDOR }),
        copyXml("06:12", elementAt("06:12")),
      );
      expect(copies).toHaveLength(1);
      expect(copies[0]?.item.uid).toBe(CORRIDOR);
    });

    test("leaves out a copy whose uid is no corridor uid, even when it is the uid asked for", async () => {
      const bad = "uavops.cor.XYZ";
      vi.stubGlobal(
        "fetch",
        answer(`<events>${copyXml("06:12", elementAt("06:12"), { uid: bad })}</events>`),
      );
      await expect(readHistory({ kind: "corridor", uid: bad })).resolves.toEqual([]);
    });

    test("a copy that is a mission or a quota is no corridor, and a corridor is no mission or quota", async () => {
      vi.stubGlobal("fetch", answer(`<events>${copyXml("06:12", elementAt("06:12"))}</events>`));
      await expect(readHistory({ kind: "mission", uid: CORRIDOR })).resolves.toEqual([]);
      await expect(readHistory({ kind: "quota", uid: CORRIDOR })).resolves.toEqual([]);
    });

    test("corridorCardOf never throws: an event with no detail, broken XML or odd values is no corridor", () => {
      const base: CotEvent = {
        uid: CORRIDOR,
        type: "u-d-f",
        how: "h-e",
        time: ms("2026-12-18T06:12:00+02:00"),
        start: 0,
        stale: 0,
        lat: 60.17,
        lon: 24.94,
        hae: 9_999_999,
        ce: 9_999_999,
        le: 9_999_999,
        detail: "",
      };
      expect(corridorCardOf(base)).toBeUndefined();
      expect(corridorCardOf({ ...base, detail: "<__uavops" })).toBeUndefined();
      expect(corridorCardOf({ ...base, detail: '<contact callsign="Lehto"/>' })).toBeUndefined();
      const good = `<contact callsign="Lehto"/>${shape(60)}${elementAt("06:12")}`;
      expect(corridorCardOf({ ...base, detail: good })).toMatchObject({ k: "cor", name: "Lehto" });
      for (const time of [Number.NaN, 0, -1, 1.5]) {
        expect(corridorCardOf({ ...base, detail: good, time })).toBeUndefined();
      }
    });
  });
});
