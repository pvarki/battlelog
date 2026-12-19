// @vitest-environment happy-dom
import { crc32 } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  BUILT_IN_UNITS,
  loadUnits,
  parseSetup,
  unitLabel,
  UNITS_WAIT_MS,
  useUnits,
} from "./units.ts";

const COMPANY = "10031000151211000000";
const PLATOON = "10031000141211000000";
const EMPTY_PALETTES =
  "odmain_palette_enemy\nodmain_palette_unknown\nodmain_palette_neutral\nodmain_palette_friendly";

const crc = (rest: string) => crc32(rest).toString(16).padStart(8, "0");

/** A published setup as ODMain writes it: meta line, then the sections its checksum covers. */
const published = (
  orbat = `k|1K|${COMPANY}|\nk-j1|1J|${PLATOON}|k\nk-j1-r1|1R|${PLATOON}|k-j1`,
  {
    format = "1",
    sum,
    tail = "",
    version = "14",
    at = "1792245720",
  }: { format?: string; sum?: string; tail?: string; version?: string; at?: string } = {},
) => {
  const rest = `odmain_orbat\n${orbat}\n${EMPTY_PALETTES}${tail}`;
  return `${format}|${version}|${at}|OMEGA|ab12cd34|${sum ?? crc(rest)}\n${rest}`;
};

const zipOf = (text: string) =>
  zipSync({ "file0/odmain-setup.txt": strToU8(text) }) as Uint8Array<ArrayBuffer>;

const answer = (status: number, body?: Uint8Array<ArrayBuffer>) =>
  vi.fn<(url: string) => Promise<Response>>(async () => new Response(body ?? null, { status }));

const STORED = "battlelog.tak.units";
const UID = "BattleLog-Alpha 1";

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

test("the checksum is pinned to the main plugin's own", () => {
  // SetupTest's `the canonical text and its checksum are pinned`
  const rest = `odmain_orbat\nk|1K|${COMPANY}|\n${EMPTY_PALETTES}`;
  expect(crc(rest)).toBe("f601cbec");
  expect(parseSetup(`1|1|1|OMEGA|ab12cd34|f601cbec\n${rest}`)).toEqual([{ id: "k", path: "1K" }]);
});

test("a published setup gives its units, each with its path", () => {
  expect(parseSetup(published())).toEqual([
    { id: "k", path: "1K" },
    { id: "k-j1", path: "1K / 1J", parent: "k" },
    { id: "k-j1-r1", path: "1K / 1J / 1R", parent: "k-j1" },
  ]);
});

test("sections after the ORBAT that BattleLog doesn't know don't refuse the setup", () => {
  const tail = "\nodmain_settings\nstale_hours|48\nodmain_future\nanything|goes";
  expect(parseSetup(published(undefined, { tail }))).toHaveLength(3);
});

test.each([
  ["a wrong checksum", published(undefined, { sum: "00000000" })],
  ["format 2", published(undefined, { format: "2" })],
  ["no meta line", `odmain_orbat\nk|1K|${COMPANY}|\n${EMPTY_PALETTES}`],
  ["a parent listed after its child", published(`c|1J|${PLATOON}|k\nk|1K|${COMPANY}|`)],
  ["a duplicate id", published(`k|1K|${COMPANY}|\nk|2K|${COMPANY}|`)],
  ["no ORBAT", published("").replace("odmain_orbat\n", "")],
  ["an empty ORBAT", published("")],
  [
    "501 units",
    published(Array.from({ length: 501 }, (_, i) => `u${i}|U${i}|${COMPANY}|`).join("\n")),
  ],
  ["a slash in a designation", published(`k|1/K|${COMPANY}|`)],
  ["a designation over 24 characters", published(`k|${"x".repeat(25)}|${COMPANY}|`)],
  ["a bad id", published(`k k|1K|${COMPANY}|`)],
  ["an enemy symbol", published("k|1K|10061000151211000000|")],
  ["a line that skips a field", published("k|1K|")],
])("%s is refused", (_why, text) => {
  expect(() => parseSetup(text)).toThrow();
});

test("500 units are fine", () => {
  const units = Array.from({ length: 500 }, (_, i) => `u${i}|U${i}|${COMPANY}|`).join("\n");
  expect(parseSetup(published(units))).toHaveLength(500);
});

test("the built-in company has the main plugin's units", () => {
  expect(BUILT_IN_UNITS.find((u) => u.id === "k-j1")).toEqual({
    id: "k-j1",
    path: "1K / 1J",
    parent: "k",
  });
  expect(BUILT_IN_UNITS[0]).toEqual({ id: "k", path: "1K" });
  expect(BUILT_IN_UNITS.find((u) => u.id === "k-huol-tayd2")?.path).toBe("1K / HUOLJ / 2TÄYDR");
  expect(BUILT_IN_UNITS).toHaveLength(46);
});

test("a published list is loaded and kept as the last good one", async () => {
  const fetchMock = answer(200, zipOf(published()));
  vi.stubGlobal("fetch", fetchMock);
  expect(await loadUnits(UID)).toHaveLength(3);
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
    "/Marti/api/device/profile/tool/odmain-setup",
  );
  expect(JSON.parse(localStorage.getItem(STORED) as string)).toHaveLength(3);
});

test("the request carries the uid BattleLog speaks as, URL-encoded", async () => {
  const fetchMock = answer(200, zipOf(published()));
  vi.stubGlobal("fetch", fetchMock);
  await loadUnits("BattleLog-Ä & 1/2");
  expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
    /\/Marti\/api\/device\/profile\/tool\/odmain-setup\?clientUid=BattleLog-%C3%84\+%26\+1%2F2$/,
  );
});

test("useUnits asks with the uid made from the callsign", async () => {
  const fetchMock = answer(200, zipOf(published()));
  vi.stubGlobal("fetch", fetchMock);
  await mount();
  await settled();
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
    `?clientUid=${new URLSearchParams({ clientUid: UID }).get("clientUid")?.replace(" ", "+")}`,
  );
});

test("useUnits sends nothing without a callsign, and is not failed", async () => {
  const fetchMock = answer(200, zipOf(published()));
  vi.stubGlobal("fetch", fetchMock);
  for (const callsign of [undefined, null]) {
    who.callsign = callsign;
    await mount();
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    expect(latest).toMatchObject({ failed: false, refused: false });
    expect(latest?.units).toBeUndefined();
    await act(async () => root?.unmount());
  }
});

test("useUnits loads once the callsign arrives, with one request", async () => {
  const fetchMock = answer(200, zipOf(published()));
  vi.stubGlobal("fetch", fetchMock);
  who.callsign = undefined;
  await mount();
  expect(fetchMock).not.toHaveBeenCalled();
  who.callsign = "Alpha 1";
  await act(async () => root?.render(createElement(Probe)));
  await vi.waitFor(() => expect(latest?.units).toHaveLength(3));
  await act(async () => root?.render(createElement(Probe)));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test.each([204, 404])(
  "TAK's %i means no setup is published: the built-in company",
  async (status) => {
    vi.stubGlobal("fetch", answer(status));
    expect(await loadUnits(UID)).toEqual(BUILT_IN_UNITS);
  },
);

test("a TAK failure gives the last good list, or throws with none", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits(UID);
  vi.stubGlobal("fetch", answer(500));
  expect(await loadUnits(UID)).toEqual(good);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  expect(await loadUnits(UID)).toEqual(good);
  localStorage.clear();
  await expect(loadUnits(UID)).rejects.toThrow();
});

test("TAK that doesn't answer in time is a failure: the last good list, or throws with none", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits(UID);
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
    expect(await stored).toEqual(good);
    localStorage.clear();
    const none = loadUnits(UID);
    const failed = expect(none).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(UNITS_WAIT_MS);
    await failed;
  } finally {
    vi.useRealTimers();
  }
});

test("a 401 or 403 is a refusal, and still gives the last good list", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits(UID);
  vi.stubGlobal("fetch", answer(403));
  expect(await loadUnits(UID)).toEqual(good);
  localStorage.clear();
  await expect(loadUnits(UID)).rejects.toMatchObject({ status: 403 });
});

test("a malformed setup from TAK is a failure, not a crash, and the stored list stays", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits(UID);
  for (const body of [
    zipOf(published(undefined, { sum: "00000000" })),
    zipOf("not a setup"),
    zipSync({ "file0/other.txt": strToU8("x") }) as Uint8Array<ArrayBuffer>,
    new Uint8Array([1, 2, 3, 4, 5]),
  ]) {
    vi.stubGlobal("fetch", answer(200, body));
    expect(await loadUnits(UID)).toEqual(good);
  }
  localStorage.clear();
  await expect(loadUnits(UID)).rejects.toThrow();
});

const zipWith = (files: Record<string, Uint8Array>) => zipSync(files) as Uint8Array<ArrayBuffer>;

test("a zip of 16 entries is read, 17 is refused", async () => {
  const entries = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`file${i}/x${i}.txt`, strToU8("x")] as const),
    );
  const setup = { "file99/odmain-setup.txt": strToU8(published()) };
  vi.stubGlobal("fetch", answer(200, zipWith({ ...entries(15), ...setup })));
  expect(await loadUnits(UID)).toHaveLength(3);
  localStorage.clear();
  vi.stubGlobal("fetch", answer(200, zipWith({ ...entries(16), ...setup })));
  await expect(loadUnits(UID)).rejects.toThrow();
});

test("an entry that inflates past 512 KiB is stopped by the zip limit", async () => {
  // The refusal's message tells the zip limit ("expands too large") from the 136 KiB text cap ("too long").
  const entry = strToU8(`${published()}\n${"x".repeat(513 * 1024)}`);
  vi.stubGlobal("fetch", answer(200, zipWith({ "file0/odmain-setup.txt": entry })));
  await expect(loadUnits(UID)).rejects.toThrow(/expands too large/);
});

test("a download over 4 MiB is refused", async () => {
  vi.stubGlobal("fetch", answer(200, new Uint8Array(4 * 1024 * 1024 + 1)));
  await expect(loadUnits(UID)).rejects.toThrow(/over/);
});

test("a stored list that isn't a list of units is not used", async () => {
  vi.stubGlobal("fetch", answer(500));
  for (const stored of [
    "not json",
    '{"a":1}',
    '[{"id":"k","path":1}]',
    '[{"id":"a b","path":"x"}]',
    '[{"id":"c","path":"x","parent":"k"}]',
    '[{"id":"k","path":"1K\\u0007"}]',
  ]) {
    localStorage.setItem(STORED, stored);
    await expect(loadUnits(UID)).rejects.toThrow();
  }
});

test("blocked storage doesn't stop loading", async () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  expect(await loadUnits(UID)).toHaveLength(3);
  vi.stubGlobal("fetch", answer(500));
  await expect(loadUnits(UID)).rejects.toThrow();
});

test("a unit shows as its path, or the raw id when unknown", () => {
  const units = parseSetup(published());
  expect(unitLabel(units, "k-j1")).toBe("1K / 1J");
  expect(unitLabel(units, "gone")).toBe("gone");
  expect(unitLabel(undefined, "k-j1")).toBe("k-j1");
});

test("stored units come back as clean objects without extra fields", async () => {
  vi.stubGlobal("fetch", answer(500));
  localStorage.setItem(STORED, JSON.stringify([{ id: "k", path: "1K", evil: "x" }]));
  expect(await loadUnits(UID)).toEqual([{ id: "k", path: "1K" }]);
});

test("the built-in list handed out can't be changed for the next caller", async () => {
  vi.stubGlobal("fetch", answer(404));
  (await loadUnits(UID)).pop();
  expect(await loadUnits(UID)).toEqual(BUILT_IN_UNITS);
  expect(BUILT_IN_UNITS).toHaveLength(46);
});

type Hook = ReturnType<typeof useUnits>;
let root: Root | undefined;
let latest: Hook | undefined;
const Probe = () => {
  latest = useUnits();
  return null;
};
const mount = async () => {
  latest = undefined;
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
};
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settled = () => vi.waitFor(() => expect(latest?.units || latest?.failed).toBeTruthy());

test("useUnits gives the units, not failed, not refused", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  await mount();
  await settled();
  expect(latest).toMatchObject({ failed: false, refused: false });
  expect(latest?.units).toHaveLength(3);
});

test("useUnits: a refusal with nothing stored is failed and refused", async () => {
  vi.stubGlobal("fetch", answer(403));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await mount();
  await settled();
  expect(latest).toMatchObject({ failed: true, refused: true });
  expect(latest?.units).toBeUndefined();
});

test("useUnits: a refusal with a stored list uses it and says refused", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  await loadUnits(UID);
  vi.stubGlobal("fetch", answer(401));
  await mount();
  await settled();
  expect(latest).toMatchObject({ failed: false, refused: true });
  expect(latest?.units).toHaveLength(3);
});

test("useUnits: another failure is failed but not refused", async () => {
  vi.stubGlobal("fetch", answer(500));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await mount();
  await settled();
  expect(latest).toMatchObject({ failed: true, refused: false });
});

test("useUnits: retry asks again and recovers", async () => {
  vi.stubGlobal("fetch", answer(403));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await mount();
  await settled();
  expect(latest?.failed).toBe(true);
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  await act(async () => latest?.retry());
  await vi.waitFor(() => expect(latest?.units).toHaveLength(3));
  expect(latest).toMatchObject({ failed: false, refused: false });
});

test("useUnits: unmounting aborts the request", async () => {
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    }),
  );
  await mount();
  expect(signal?.aborted).toBe(false);
  await act(async () => root?.unmount());
  expect(signal?.aborted).toBe(true);
});

describe("a download of every setup ever published", () => {
  const one = (id: string, extra = {}) => published(`k|${id}|${COMPANY}|`, extra);
  const download = (files: Record<string, string>) =>
    zipWith(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
  const pathOf = async (files: Record<string, string>) => {
    vi.stubGlobal("fetch", answer(200, download(files)));
    return (await loadUnits(UID))[0]?.path;
  };

  test("an old unreadable entry first doesn't hide the good one after it", async () => {
    expect(
      await pathOf({ "file0/odmain-setup.txt": "garbage", "file1/odmain-setup.txt": one("A") }),
    ).toBe("A");
  });

  test("an entry that isn't UTF-8 is skipped too", async () => {
    vi.stubGlobal(
      "fetch",
      answer(
        200,
        zipWith({
          "file0/odmain-setup.txt": new Uint8Array([0x4a, 0xe4]),
          "file1/odmain-setup.txt": strToU8(one("A")),
        }),
      ),
    );
    expect((await loadUnits(UID))[0]?.path).toBe("A");
  });

  test("the higher version wins, in either order", async () => {
    const lo = one("LOW", { version: "9" });
    const hi = one("HIGH", { version: "10" });
    expect(await pathOf({ "file0/odmain-setup.txt": lo, "file1/odmain-setup.txt": hi })).toBe(
      "HIGH",
    );
    expect(await pathOf({ "file0/odmain-setup.txt": hi, "file1/odmain-setup.txt": lo })).toBe(
      "HIGH",
    );
  });

  test("versions of 18 digits are compared exactly", async () => {
    const a = one("A", { version: "999999999999999998" });
    const b = one("B", { version: "999999999999999999" });
    expect(await pathOf({ "file0/odmain-setup.txt": b, "file1/odmain-setup.txt": a })).toBe("B");
  });

  test("equal versions fall back to published", async () => {
    const old = one("OLD", { at: "100" });
    const late = one("LATE", { at: "200" });
    expect(await pathOf({ "file0/odmain-setup.txt": late, "file1/odmain-setup.txt": old })).toBe(
      "LATE",
    );
    expect(await pathOf({ "file0/odmain-setup.txt": old, "file1/odmain-setup.txt": late })).toBe(
      "LATE",
    );
  });

  test("a tie in the meta line falls to the checksum, in either order", async () => {
    const a = one("A");
    const b = one("B");
    const first = await pathOf({ "file0/odmain-setup.txt": a, "file1/odmain-setup.txt": b });
    expect(await pathOf({ "file0/odmain-setup.txt": b, "file1/odmain-setup.txt": a })).toBe(first);
  });

  test("with none readable it fails and says how many", async () => {
    vi.stubGlobal(
      "fetch",
      answer(200, download({ "file0/odmain-setup.txt": "x", "file1/odmain-setup.txt": "y" })),
    );
    await expect(loadUnits(UID)).rejects.toThrow(/2 found, 2 couldn't be read/);
  });

  test("an entry not named file<N>/odmain-setup.txt is ignored", async () => {
    const newest = one("NEWEST", { version: "99" });
    expect(
      await pathOf({
        "odmain-setup.txt": newest,
        "file1/odmain-setup.txt/": "",
        "file2/other.txt": newest,
        "file3/odmain-setup.txt": one("A"),
      }),
    ).toBe("A");
  });
});

test("useUnits logs why the list failed", async () => {
  vi.stubGlobal("fetch", answer(200, zipWith({ "file0/odmain-setup.txt": strToU8("x") })));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await mount();
  await settled();
  expect(String(warn.mock.calls[0]?.[0])).toMatch(/no readable setup/);
});
