// @vitest-environment happy-dom
import { crc32 } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BUILT_IN_UNITS, loadUnits, parseSetup, unitLabel } from "./units.ts";

const COMPANY = "10031000151211000000";
const PLATOON = "10031000141211000000";
const EMPTY_PALETTES =
  "odmain_palette_enemy\nodmain_palette_unknown\nodmain_palette_neutral\nodmain_palette_friendly";

const crc = (rest: string) => crc32(rest).toString(16).padStart(8, "0");

/** A published setup as ODMain writes it: meta line, then the sections its checksum covers. */
const published = (
  orbat = `k|1K|${COMPANY}|\nk-j1|1J|${PLATOON}|k\nk-j1-r1|1R|${PLATOON}|k-j1`,
  { format = "1", sum, tail = "" }: { format?: string; sum?: string; tail?: string } = {},
) => {
  const rest = `odmain_orbat\n${orbat}\n${EMPTY_PALETTES}${tail}`;
  return `${format}|14|1792245720|OMEGA|ab12cd34|${sum ?? crc(rest)}\n${rest}`;
};

const zipOf = (text: string) =>
  zipSync({ "file0/odmain-setup.txt": strToU8(text) }) as Uint8Array<ArrayBuffer>;

const answer = (status: number, body?: Uint8Array<ArrayBuffer>) =>
  vi.fn(async (_url: string) => new Response(body ?? null, { status }));

const STORED = "battlelog.tak.units";

beforeEach(() => localStorage.clear());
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
  expect(await loadUnits()).toHaveLength(3);
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
    "/Marti/api/device/profile/tool/odmain-setup",
  );
  expect(JSON.parse(localStorage.getItem(STORED) as string)).toHaveLength(3);
});

test.each([204, 404])(
  "TAK's %i means no setup is published: the built-in company",
  async (status) => {
    vi.stubGlobal("fetch", answer(status));
    expect(await loadUnits()).toEqual(BUILT_IN_UNITS);
  },
);

test("a TAK failure gives the last good list, or throws with none", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits();
  vi.stubGlobal("fetch", answer(500));
  expect(await loadUnits()).toEqual(good);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  expect(await loadUnits()).toEqual(good);
  localStorage.clear();
  await expect(loadUnits()).rejects.toThrow();
});

test("a 401 or 403 is a refusal, and still gives the last good list", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits();
  vi.stubGlobal("fetch", answer(403));
  expect(await loadUnits()).toEqual(good);
  localStorage.clear();
  await expect(loadUnits()).rejects.toMatchObject({ status: 403 });
});

test("a malformed setup from TAK is a failure, not a crash, and the stored list stays", async () => {
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  const good = await loadUnits();
  for (const body of [
    zipOf(published(undefined, { sum: "00000000" })),
    zipOf("not a setup"),
    zipSync({ "file0/other.txt": strToU8("x") }) as Uint8Array<ArrayBuffer>,
    new Uint8Array([1, 2, 3, 4, 5]),
  ]) {
    vi.stubGlobal("fetch", answer(200, body));
    expect(await loadUnits()).toEqual(good);
  }
  localStorage.clear();
  await expect(loadUnits()).rejects.toThrow();
});

test("the zip limits hold: 16 entries, 512 KiB each, and an oversize download", async () => {
  const entries = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`file${i}/x${i}.txt`, strToU8("x")] as const),
    );
  const text = strToU8(published());
  const withSetup = (extra: Record<string, Uint8Array>) =>
    zipSync({ ...extra, "file99/odmain-setup.txt": text }) as Uint8Array<ArrayBuffer>;
  vi.stubGlobal("fetch", answer(200, withSetup(entries(15))));
  expect(await loadUnits()).toHaveLength(3);
  localStorage.clear();
  vi.stubGlobal("fetch", answer(200, withSetup(entries(16))));
  await expect(loadUnits()).rejects.toThrow();
  const big = strToU8(`${published()}\n${"x".repeat(512 * 1024)}`);
  vi.stubGlobal(
    "fetch",
    answer(200, zipSync({ "file0/odmain-setup.txt": big }) as Uint8Array<ArrayBuffer>),
  );
  await expect(loadUnits()).rejects.toThrow();
  vi.stubGlobal("fetch", answer(200, new Uint8Array(4 * 1024 * 1024 + 1)));
  await expect(loadUnits()).rejects.toThrow();
});

test("a stored list that isn't a list of units is not used", async () => {
  vi.stubGlobal("fetch", answer(500));
  for (const stored of [
    "not json",
    '{"a":1}',
    '[{"id":"k","path":1}]',
    '[{"id":"a b","path":"x"}]',
    '[{"id":"c","path":"x","parent":"k"}]',
  ]) {
    localStorage.setItem(STORED, stored);
    await expect(loadUnits()).rejects.toThrow();
  }
});

test("blocked storage doesn't stop loading", async () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  vi.stubGlobal("fetch", answer(200, zipOf(published())));
  expect(await loadUnits()).toHaveLength(3);
  vi.stubGlobal("fetch", answer(500));
  await expect(loadUnits()).rejects.toThrow();
});

test("a unit shows as its path, or the raw id when unknown", () => {
  const units = parseSetup(published());
  expect(unitLabel(units, "k-j1")).toBe("1K / 1J");
  expect(unitLabel(units, "gone")).toBe("gone");
  expect(unitLabel(undefined, "k-j1")).toBe("k-j1");
});
