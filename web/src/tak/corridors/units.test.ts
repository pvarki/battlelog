// @vitest-environment happy-dom
import { strToU8, zipSync } from "fflate";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { takBaseUrl } from "../rest.ts";
import { published, zipOf, zipWith } from "./test-setup.ts";
import {
  BUILT_IN_UNITS,
  loadUnits,
  type Unit,
  UNIT_NOT_KNOWN,
  unitLabel,
  UNITS_MAX_AGE_MS,
  UNITS_WAIT_MS,
  unitsForNaming,
  unitsNote,
  useUnits,
} from "./units.ts";

const UAVOPS_OFF = "\nodmain_plugins\nfi.opendefence.atak.uavops|quotas|off";

const answer = (status: number, body?: Uint8Array<ArrayBuffer>) =>
  vi.fn<(url: string) => Promise<Response>>(async () => new Response(body ?? null, { status }));

const STORED = "battleops.tak.units";
const UID = "BattleOps-Alpha 1";
const KEPT_AT = new Date(2026, 11, 17, 9, 5).getTime();

/** What this browser kept of a TAK's list, as the page writes it. */
const keep = (units: Unit[], over: Record<string, unknown> = {}) =>
  localStorage.setItem(
    STORED,
    JSON.stringify({
      tak: takBaseUrl(),
      setupId: "ab12cd34",
      version: "14",
      at: KEPT_AT,
      areasOn: true,
      units,
      ...over,
    }),
  );
const KEPT: Unit[] = [
  { id: "k", path: "1K" },
  { id: "k-j1", path: "KEPT", parent: "k" },
];

// Who the page says it is; `undefined` while that is still being found out.
const who = vi.hoisted(() => ({ callsign: "Alpha 1" as string | null | undefined }));
vi.mock("../identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../identity.ts")>()),
  useCallsign: () => who.callsign,
}));

beforeEach(() => {
  localStorage.clear();
  who.callsign = "Alpha 1";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the built-in company has the main plugin's units, labelled as the plugin labels them", () => {
  const label = (id: string) => BUILT_IN_UNITS.find((u) => u.id === id);
  expect(label("k")).toEqual({ id: "k", path: "1K" });
  expect(label("k-j1")).toEqual({ id: "k-j1", path: "1J", parent: "k" });
  expect(label("k-j1-r2")?.path).toBe("2R/1J");
  expect(label("k-huol-tayd2")?.path).toBe("2TÄYDR/HUOLJ");
  expect(BUILT_IN_UNITS).toHaveLength(46);
  // The plugin's own test: no two units read alike.
  expect(new Set(BUILT_IN_UNITS.map((u) => u.path)).size).toBe(46);
});

describe("a unit's name", () => {
  const units = [{ id: "k-j1", path: "1J" }];

  test("is its label, or 'Unit not known', never its id", () => {
    expect(unitLabel(units, "k-j1")).toBe("1J");
    expect(unitLabel(units, "gone")).toBe(UNIT_NOT_KNOWN);
    expect(unitLabel(undefined, "k-j1")).toBe(UNIT_NOT_KNOWN);
    expect(UNIT_NOT_KNOWN).toBe("Unit not known");
  });

  test("comes, where nobody can wait for TAK, from the list the page loaded", () => {
    keep(KEPT);
    expect(unitsForNaming(units)).toBe(units);
  });

  test("then from the list this browser kept of this TAK", () => {
    keep(KEPT);
    expect(unitsForNaming(undefined)).toEqual(KEPT);
  });

  test("then from the built-in company, so there is always a list", () => {
    expect(unitsForNaming(undefined)).toBe(BUILT_IN_UNITS);
    keep(KEPT, { tak: "https://tak.elsewhere.test:8443" });
    expect(unitsForNaming(undefined)).toBe(BUILT_IN_UNITS);
  });
});

describe("loading the list", () => {
  test("a published list is loaded, with its setting, and kept with where and when it came from", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(KEPT_AT);
    const loaded = await loadUnits(UID);
    expect(loaded).toMatchObject({ areasOn: true, refused: false, builtIn: false });
    expect(loaded.units).toHaveLength(3);
    expect(loaded.storedAt).toBeUndefined();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "/Marti/api/device/profile/tool/odmain-setup",
    );
    expect(JSON.parse(localStorage.getItem(STORED) as string)).toEqual({
      tak: takBaseUrl(),
      setupId: "ab12cd34",
      version: "14",
      at: KEPT_AT,
      areasOn: true,
      units: loaded.units,
    });
    vi.useRealTimers();
  });

  test("the setup's Quotas and corridors setting comes with it, and is kept", async () => {
    vi.stubGlobal("fetch", answer(200, zipOf(published(undefined, { tail: UAVOPS_OFF }))));
    expect((await loadUnits(UID)).areasOn).toBe(false);
    vi.stubGlobal("fetch", answer(500));
    expect(await loadUnits(UID)).toMatchObject({ areasOn: false, storedAt: expect.any(Number) });
  });

  test("the request carries the uid BattleOps speaks as, URL-encoded", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    await loadUnits("BattleOps-Ä & 1/2");
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /\/Marti\/api\/device\/profile\/tool\/odmain-setup\?clientUid=BattleOps-%C3%84\+%26\+1%2F2$/,
    );
  });

  test("TAK's 204 means no setup is published: the built-in company, and nothing is kept", async () => {
    vi.stubGlobal("fetch", answer(204));
    expect(await loadUnits(UID)).toEqual({
      units: BUILT_IN_UNITS,
      areasOn: true,
      refused: false,
      damaged: false,
      builtIn: true,
    });
    expect(localStorage.getItem(STORED)).toBeNull();
  });

  test("a 204 gives the built-in company even where a list was kept: the setup is gone", async () => {
    keep(KEPT);
    vi.stubGlobal("fetch", answer(204));
    expect((await loadUnits(UID)).builtIn).toBe(true);
  });

  test("a 404 is a failure, not 'nothing published': the kept list stands in, or it throws", async () => {
    vi.stubGlobal("fetch", answer(404));
    await expect(loadUnits(UID)).rejects.toMatchObject({ status: 404 });
    keep(KEPT);
    expect(await loadUnits(UID)).toMatchObject({ units: KEPT, builtIn: false, storedAt: KEPT_AT });
  });

  test("the built-in list handed out can't be changed for the next caller", async () => {
    vi.stubGlobal("fetch", answer(204));
    (await loadUnits(UID)).units.pop();
    expect((await loadUnits(UID)).units).toEqual(BUILT_IN_UNITS);
    expect(BUILT_IN_UNITS).toHaveLength(46);
  });

  test("a TAK failure gives the list kept of it, saying when it was read, or throws with none", async () => {
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    const good = await loadUnits(UID);
    vi.stubGlobal("fetch", answer(500));
    expect(await loadUnits(UID)).toMatchObject({ units: good.units, storedAt: expect.any(Number) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect((await loadUnits(UID)).units).toEqual(good.units);
    localStorage.clear();
    await expect(loadUnits(UID)).rejects.toThrow();
  });

  test("TAK that doesn't answer in time is a failure: the kept list, or throws with none", async () => {
    keep(KEPT);
    // A request that hangs until it is aborted, as a stalled TAK does.
    const hang = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        ),
    );
    vi.stubGlobal("fetch", hang);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const stored = loadUnits(UID);
      await vi.advanceTimersByTimeAsync(UNITS_WAIT_MS);
      expect((await stored).units).toEqual(KEPT);
      localStorage.clear();
      const none = loadUnits(UID);
      const failed = expect(none).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(UNITS_WAIT_MS);
      await failed;
    } finally {
      vi.useRealTimers();
    }
  });

  test("a 401 or 403 is a refusal, and still gives the kept list", async () => {
    keep(KEPT);
    vi.stubGlobal("fetch", answer(403));
    expect(await loadUnits(UID)).toMatchObject({ units: KEPT, refused: true, damaged: false });
    localStorage.clear();
    await expect(loadUnits(UID)).rejects.toMatchObject({ status: 403 });
  });

  test("a malformed setup from TAK is a failure, not a crash, and the kept list stays", async () => {
    keep(KEPT);
    for (const body of [
      zipOf(published(undefined, { sum: "00000000" })),
      zipOf("not a setup"),
      zipSync({ "file0/other.txt": strToU8("x") }) as Uint8Array<ArrayBuffer>,
      new Uint8Array([1, 2, 3, 4, 5]),
    ]) {
      vi.stubGlobal("fetch", answer(200, body as Uint8Array<ArrayBuffer>));
      // TAK answered, but with a setup nothing can use: said apart from an answer that never came.
      expect(await loadUnits(UID)).toMatchObject({ units: KEPT, damaged: true, refused: false });
    }
    localStorage.clear();
    await expect(loadUnits(UID)).rejects.toThrow();
  });

  test("a failure that is no setup is not a damaged one", async () => {
    keep(KEPT);
    vi.stubGlobal("fetch", answer(500));
    expect(await loadUnits(UID)).toMatchObject({ damaged: false, refused: false });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect(await loadUnits(UID)).toMatchObject({ damaged: false, refused: false });
  });

  test("a download with an entry over 512 KiB is a failure the kept list covers", async () => {
    keep(KEPT);
    const setup = { "file99/odmain-setup.txt": strToU8(published()) };
    vi.stubGlobal(
      "fetch",
      answer(200, zipWith({ ...setup, "file1/other.bin": new Uint8Array(513 * 1024) })),
    );
    expect((await loadUnits(UID)).units).toEqual(KEPT);
  });

  test("a download over 4 MiB is refused", async () => {
    vi.stubGlobal("fetch", answer(200, new Uint8Array(4 * 1024 * 1024 + 1)));
    await expect(loadUnits(UID)).rejects.toThrow(/over/);
  });

  test("blocked storage doesn't stop loading", async () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    expect((await loadUnits(UID)).units).toHaveLength(3);
    vi.stubGlobal("fetch", answer(500));
    await expect(loadUnits(UID)).rejects.toThrow();
  });
});

describe("the note on where the list comes from", () => {
  const now = new Date(2026, 11, 17, 12, 7).getTime();
  const state = { builtIn: false, refused: false, damaged: false };

  test("a list kept today says its time, with a date when it was kept on another day", () => {
    const today = new Date(2026, 11, 17, 9, 5).getTime();
    const before = new Date(2026, 11, 16, 23, 59).getTime();
    expect(unitsNote({ ...state, storedAt: today }, now)).toBe(
      "Units from 0905. TAK did not answer.",
    );
    expect(unitsNote({ ...state, storedAt: before }, now)).toBe(
      "Units from 16.12. 2359. TAK did not answer.",
    );
  });

  test("a refused or damaged answer says the list could not be used, not that TAK did not answer", () => {
    const storedAt = new Date(2026, 11, 17, 9, 5).getTime();
    for (const why of [{ refused: true }, { damaged: true }]) {
      expect(unitsNote({ ...state, ...why, storedAt }, now)).toBe(
        "Units from 0905. TAK's unit list could not be used.",
      );
    }
  });

  test("the built-in company is said, and TAK's own list has no note", () => {
    expect(unitsNote({ ...state, builtIn: true }, now)).toBe(
      "No unit list published. Built-in units in use.",
    );
    expect(unitsNote(state, now)).toBeUndefined();
    // A refusal that no kept list stands in for is the form's to say, not a note.
    expect(unitsNote({ ...state, refused: true }, now)).toBeUndefined();
  });
});

describe("a kept list is used only when it is this TAK's and whole", () => {
  const used = async (stored: unknown) => {
    vi.stubGlobal("fetch", answer(500));
    localStorage.setItem(STORED, typeof stored === "string" ? stored : JSON.stringify(stored));
    return loadUnits(UID).then(
      (loaded) => loaded.units,
      () => undefined,
    );
  };
  const record = (over: Record<string, unknown> = {}) => ({
    tak: takBaseUrl(),
    setupId: "ab12cd34",
    version: "14",
    at: KEPT_AT,
    areasOn: true,
    units: KEPT,
    ...over,
  });

  test("the whole record is used", async () => {
    expect(await used(record())).toEqual(KEPT);
  });

  test.each([
    ["another TAK's", { tak: "https://tak.elsewhere.test:8443" }],
    ["one with no address", { tak: undefined }],
    ["one with no setup id", { setupId: undefined }],
    ["one with a setup id that is none", { setupId: "AB12CD34" }],
    ["one with no version", { version: undefined }],
    ["one with a version that is none", { version: "01" }],
    ["one with no time", { at: undefined }],
    ["one with a time that is none", { at: "yesterday" }],
    ["one with no setting", { areasOn: undefined }],
    ["one with no units", { units: undefined }],
  ])("%s is not", async (_why, over) => {
    expect(await used(record(over))).toBeUndefined();
  });

  test("a list from before the setup id and address were kept is not", async () => {
    expect(await used(KEPT)).toBeUndefined();
  });

  test.each([
    ["not json", "not json"],
    ["an object with a list that is not a list", record({ units: { a: 1 } })],
    ["a unit with a path that is not text", record({ units: [{ id: "k", path: 1 }] })],
    ["a unit with a bad id", record({ units: [{ id: "a b", path: "x" }] })],
    [
      "a unit whose parent isn't kept before it",
      record({ units: [{ id: "c", path: "x", parent: "k" }] }),
    ],
    ["a path with a control character", record({ units: [{ id: "k", path: "1K\u0007" }] })],
    ["no units", record({ units: [] })],
  ])("a record with %s is not", async (_why, stored) => {
    expect(await used(stored)).toBeUndefined();
  });

  test("units come back as clean objects without extra fields", async () => {
    expect(await used(record({ units: [{ id: "k", path: "1K", evil: "x" }] }))).toEqual([
      { id: "k", path: "1K" },
    ]);
  });
});

type Hook = ReturnType<typeof useUnits>;
const roots: Root[] = [];
const seen = new Map<string, Hook>();
const Probe = ({ name, enabled }: { name: string; enabled: boolean }) => {
  seen.set(name, useUnits(enabled));
  return null;
};
const mount = async (name = "a", enabled = true) => {
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  await act(async () => root.render(createElement(Probe, { name, enabled })));
  return root;
};
const latest = (name = "a") => seen.get(name) as Hook;
afterEach(async () => {
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  roots.length = 0;
  seen.clear();
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settled = (name = "a") =>
  vi.waitFor(() => expect(latest(name)?.units || latest(name)?.failed).toBeTruthy());

describe("the hook", () => {
  test("asks with the uid made from the callsign", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await settled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("?clientUid=BattleOps-Alpha+1");
  });

  test("sends nothing without a callsign, and is not failed", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    for (const callsign of [undefined, null]) {
      who.callsign = callsign;
      const root = await mount();
      await act(async () => {});
      expect(fetchMock).not.toHaveBeenCalled();
      expect(latest()).toMatchObject({ failed: false, refused: false, areasOn: true });
      expect(latest().units).toBeUndefined();
      await act(async () => root.unmount());
    }
  });

  test("sends nothing while it isn't enabled, and asks once it is", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    const root = await mount("a", false);
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    expect(latest()).toMatchObject({ failed: false, areasOn: true });
    await act(async () => root.render(createElement(Probe, { name: "a", enabled: true })));
    await settled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test("loads once the callsign arrives, with one request", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    who.callsign = undefined;
    const root = await mount();
    expect(fetchMock).not.toHaveBeenCalled();
    who.callsign = "Alpha 1";
    await act(async () => root.render(createElement(Probe, { name: "a", enabled: true })));
    await vi.waitFor(() => expect(latest().units).toHaveLength(3));
    await act(async () => root.render(createElement(Probe, { name: "a", enabled: true })));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("gives the units, not failed, not refused, with the setting On", async () => {
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    await mount();
    await settled();
    expect(latest()).toMatchObject({
      failed: false,
      refused: false,
      areasOn: true,
      builtIn: false,
    });
    expect(latest().storedAt).toBeUndefined();
    expect(latest().units).toHaveLength(3);
  });

  test("gives the setting Off when the setup says so", async () => {
    vi.stubGlobal("fetch", answer(200, zipOf(published(undefined, { tail: UAVOPS_OFF }))));
    await mount();
    await settled();
    expect(latest().areasOn).toBe(false);
  });

  test("with no setup published says so, with the built-in company", async () => {
    vi.stubGlobal("fetch", answer(204));
    await mount();
    await settled();
    expect(latest()).toMatchObject({ builtIn: true, failed: false, areasOn: true });
    expect(latest().units).toHaveLength(46);
  });

  test("a refusal with nothing kept is failed and refused", async () => {
    vi.stubGlobal("fetch", answer(403));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await settled();
    expect(latest()).toMatchObject({ failed: true, refused: true });
    expect(latest().units).toBeUndefined();
  });

  test("a refusal with a kept list uses it, says refused, and says when it was read", async () => {
    keep(KEPT);
    vi.stubGlobal("fetch", answer(401));
    await mount();
    await settled();
    expect(latest()).toMatchObject({ failed: false, refused: true, storedAt: KEPT_AT });
    expect(latest().units).toEqual(KEPT);
  });

  test("a setup that does not read, with a kept list, uses the list and says damaged", async () => {
    keep(KEPT);
    vi.stubGlobal("fetch", answer(200, zipOf("not a setup")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await settled();
    expect(latest()).toMatchObject({
      failed: false,
      damaged: true,
      refused: false,
      storedAt: KEPT_AT,
    });
    expect(latest().units).toEqual(KEPT);
  });

  test("another failure is failed but not refused", async () => {
    vi.stubGlobal("fetch", answer(500));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await settled();
    expect(latest()).toMatchObject({ failed: true, refused: false });
  });

  test("retry asks again and recovers", async () => {
    vi.stubGlobal("fetch", answer(403));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await settled();
    expect(latest().failed).toBe(true);
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    await act(async () => latest().retry());
    await vi.waitFor(() => expect(latest().units).toHaveLength(3));
    expect(latest()).toMatchObject({ failed: false, refused: false });
  });

  test("unmounting the last part to need the list aborts the request, and the next one asks afresh", async () => {
    let signal: AbortSignal | undefined;
    const hang = vi.fn(async (_url: string, init?: RequestInit) => {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    });
    vi.stubGlobal("fetch", hang);
    const root = await mount();
    expect(signal?.aborted).toBe(false);
    await act(async () => root.unmount());
    expect(signal?.aborted).toBe(true);
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    await mount("b");
    await settled("b");
    expect(latest("b").units).toHaveLength(3);
  });

  test("logs why the list failed", async () => {
    vi.stubGlobal("fetch", answer(200, zipWith({ "file0/odmain-setup.txt": strToU8("x") })));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await settled();
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/no readable setup/);
  });
});

describe("one list for the whole page", () => {
  test("two parts that need the units share one ask and one list", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    await mount("a");
    await mount("b");
    await settled("a");
    await settled("b");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(latest("b").units).toBe(latest("a").units);
  });

  test("a part that doesn't ask itself sees the list another asked for", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    await mount("asks");
    await mount("reads", false);
    await settled("reads");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(latest("reads").units).toHaveLength(3);
  });

  test("a part opened later uses the list, until it is five minutes old, then asks again", async () => {
    const fetchMock = answer(200, zipOf(published()));
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(KEPT_AT);
      await mount("a");
      await settled("a");
      vi.setSystemTime(KEPT_AT + UNITS_MAX_AGE_MS - 1);
      await mount("b");
      await act(async () => {});
      expect(fetchMock).toHaveBeenCalledOnce();
      vi.setSystemTime(KEPT_AT + UNITS_MAX_AGE_MS);
      await mount("c");
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });

  test("a list that failed is asked for again by the next part to need it", async () => {
    vi.stubGlobal("fetch", answer(500));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount("a");
    await settled("a");
    expect(latest("a").failed).toBe(true);
    vi.stubGlobal("fetch", answer(200, zipOf(published())));
    await mount("b");
    await vi.waitFor(() => expect(latest("b").units).toHaveLength(3));
    expect(latest("a")).toMatchObject({ failed: false });
  });
});
