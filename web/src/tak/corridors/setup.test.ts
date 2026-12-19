import { strToU8 } from "fflate";
import { describe, expect, test } from "vitest";
import { labelled, readSetup, setupFrom } from "./setup.ts";
import {
  code,
  COMPANY,
  crc,
  EMPTY_PALETTES,
  ORBAT,
  PLATOON,
  published,
  signed,
  zipOf,
  zipWith,
} from "./test-setup.ts";

const UAVOPS = "fi.opendefence.atak.uavops";

test("the checksum is pinned to the main plugin's own", () => {
  // SetupTest's `the canonical text and its checksum are pinned`
  const rest = `odmain_orbat\nk|1K|${COMPANY}|\n${EMPTY_PALETTES}`;
  expect(crc(rest)).toBe("f601cbec");
  expect(readSetup(`1|1|1|OMEGA|ab12cd34|f601cbec\n${rest}`).units).toEqual([
    { id: "k", path: "1K" },
  ]);
});

test("a published setup gives its units as the plugin labels them, and its meta", () => {
  const setup = readSetup(published());
  expect(setup.units).toEqual([
    { id: "k", path: "1K" },
    { id: "k-j1", path: "1J", parent: "k" },
    { id: "k-j1-r1", path: "1R/1J", parent: "k-j1" },
  ]);
  expect(setup.meta).toMatchObject({ version: "14", setupId: "ab12cd34", publisher: "OMEGA" });
  expect(setup.areasOn).toBe(true);
});

describe("a unit's label, as the plugin's Orbat.label gives it", () => {
  const row = (id: string, designation: string, parent?: string) =>
    parent === undefined ? { id, designation } : { id, designation, parent };
  const pathOf = (rows: ReturnType<typeof row>[], id: string) =>
    labelled(rows).find((u) => u.id === id)?.path;

  test("the unit first, then each unit above it, joined by a slash, the one top unit left out", () => {
    const rows = [
      row("k", "1K"),
      row("k-j1", "1J", "k"),
      row("k-j1-r1", "1R", "k-j1"),
      row("k-j1-r2", "2R", "k-j1"),
    ];
    expect(pathOf(rows, "k-j1-r2")).toBe("2R/1J");
    expect(pathOf(rows, "k-j1")).toBe("1J");
    expect(pathOf(rows, "k")).toBe("1K");
  });

  test("with several units at the top every label names its whole chain", () => {
    const rows = [
      row("coy2", "2K"),
      row("coy2-p1", "1J", "coy2"),
      row("coy2-p1-s1", "1R", "coy2-p1"),
      row("coy3", "3K"),
    ];
    expect(pathOf(rows, "coy2-p1-s1")).toBe("1R/1J/2K");
    expect(pathOf(rows, "coy2-p1")).toBe("1J/2K");
    expect(pathOf(rows, "coy3")).toBe("3K");
  });

  test("the units keep their order and parents", () => {
    expect(labelled([row("k", "1K"), row("a", "1J", "k")])).toEqual([
      { id: "k", path: "1K" },
      { id: "a", path: "1J", parent: "k" },
    ]);
  });
});

describe("the setup is read as strictly as the plugin reads it", () => {
  const rest = (orbat: string, middle = EMPTY_PALETTES, tail = "") =>
    `odmain_orbat\n${orbat}\n${middle}${tail}`;
  const refused = (text: string) => expect(() => readSetup(text)).toThrow();

  test.each([
    ["a wrong checksum", published(undefined, { sum: "00000000" })],
    ["format 2", published(undefined, { format: "2" })],
    ["no meta line", rest(ORBAT)],
    ["a version with a leading zero", published(undefined, { version: "01" })],
    ["a version of 19 digits", published(undefined, { version: "1000000000000000000" })],
    ["a setup id of 7 characters", published(undefined, { setupId: "ab12cd3" })],
    ["a parent listed after its child", published(`c|1J|${PLATOON}|k\nk|1K|${COMPANY}|`)],
    ["a duplicate id", published(`k|1K|${COMPANY}|\nk|2K|${COMPANY}|`)],
    ["no ORBAT", signed(EMPTY_PALETTES)],
    ["an empty ORBAT", published("")],
    [
      "501 units",
      published(Array.from({ length: 501 }, (_, i) => `u${i}|U${i}|${COMPANY}|`).join("\n")),
    ],
    ["a slash in a designation", published(`k|1/K|${COMPANY}|`)],
    ["a designation over 24 characters", published(`k|${"x".repeat(25)}|${COMPANY}|`)],
    ["a bad id", published(`k k|1K|${COMPANY}|`)],
    ["a line that skips a field", published("k|1K|")],
    ["a line over 256 characters", published(`k|1K|${COMPANY}|${"p".repeat(300)}`)],
    ["a blank around a field", published(`k | 1K|${COMPANY}|`)],
    ["a text over 136 Ki characters", `${published()}${"x".repeat(136 * 1024)}`],
  ])("%s is refused", (_why, text) => {
    refused(text);
  });

  test("500 units are fine", () => {
    const units = Array.from({ length: 500 }, (_, i) => `u${i}|U${i}|${COMPANY}|`).join("\n");
    expect(readSetup(published(units)).units).toHaveLength(500);
  });

  test.each([
    ["an unknown section", "\nodmain_future\nanything|goes"],
    ["a section twice", "\nodmain_plugins\nfi.a.b|x|y\nodmain_plugins\nfi.a.b|x|y"],
    ["a section out of order", "\nodmain_feeds\n*|UAV\nodmain_send_to\n*|feed|UAV"],
    ["an optional section with no line", "\nodmain_send_to"],
    ["a settings section with no line", "\nodmain_settings"],
    ["a blank line after the sections", "\n"],
    ["a trailing blank line", "\nodmain_plugins\nfi.a.b|x|y\n"],
  ])("%s is refused", (_why, tail) => {
    refused(published(undefined, { tail }));
  });

  test("a line before the first key is refused", () => {
    refused(signed(`x|y\n${rest(ORBAT)}`));
  });

  test("a key out of place is refused: palettes swapped, one missing, one before the ORBAT", () => {
    const swapped =
      "odmain_palette_unknown\nodmain_palette_enemy\nodmain_palette_neutral\nodmain_palette_friendly";
    refused(signed(rest(ORBAT, swapped)));
    refused(signed(rest(ORBAT, EMPTY_PALETTES.replace("odmain_palette_neutral\n", ""))));
    refused(signed(`${EMPTY_PALETTES}\nodmain_orbat\n${ORBAT}`));
  });

  test("a blank line inside the ORBAT refuses the whole setup, not the units after it", () => {
    refused(published(`${ORBAT.split("\n")[0]}\n\n${ORBAT.split("\n").slice(1).join("\n")}`));
  });

  test("units listed other than depth first are refused: the plugin writes them back in that order", () => {
    refused(
      published(
        `k|1K|${COMPANY}|\nk-j1|1J|${PLATOON}|k\nk-j2|2J|${PLATOON}|k\nk-j1-r1|1R|${PLATOON}|k-j1`,
      ),
    );
    expect(
      readSetup(
        published(
          `k|1K|${COMPANY}|\nk-j1|1J|${PLATOON}|k\nk-j1-r1|1R|${PLATOON}|k-j1\nk-j2|2J|${PLATOON}|k`,
        ),
      ).units,
    ).toHaveLength(4);
  });

  test.each([
    ["version 11", code({ version: "11" })],
    ["another version", code({ version: "12" })],
    ["a context that is not reality", code({ context: "1" })],
    ["an enemy", code({ identity: "6" })],
    ["an unknown side", code({ identity: "1" })],
    ["an air symbol", code({ set: "01", size: "00" })],
    ["a civilian", code({ set: "11" })],
    ["a status the plugin doesn't draw", code({ status: "2" })],
    ["more than the three indicator bits", code({ bits: "8" })],
    ["a size the plugin doesn't draw", code({ size: "19" })],
    ["a size of 10", code({ size: "10" })],
    ["a sector modifier it doesn't know", code({ s1: "99" })],
    ["a sector modifier in the wrong sector", code({ s2: "58" })],
    ["19 digits", code().slice(1)],
    ["21 digits", `${code()}0`],
    ["letters", code({ entity: "12110a" })],
  ])("a unit code with %s is refused", (_why, unit) => {
    refused(published(`k|1K|${unit}|`));
  });

  test("a unit code with an indicator, a size and sector modifiers is read", () => {
    const unit = code({ bits: "6", size: "16", s1: "58", s2: "77" });
    expect(readSetup(published(`k|1K|${unit}|`)).units).toEqual([{ id: "k", path: "1K" }]);
  });

  test("favourites are read: their codes carry their side's identity", () => {
    const enemy = `odmain_palette_enemy\n${code({ identity: "6" })}|Enemy`;
    const palettes = EMPTY_PALETTES.replace("odmain_palette_enemy", enemy);
    expect(readSetup(signed(rest(ORBAT, palettes))).units).toHaveLength(3);
    const wrong = EMPTY_PALETTES.replace(
      "odmain_palette_enemy",
      `odmain_palette_enemy\n${code({ identity: "3" })}|Enemy`,
    );
    refused(signed(rest(ORBAT, wrong)));
    refused(
      signed(
        rest(
          ORBAT,
          EMPTY_PALETTES.replace(
            "odmain_palette_enemy",
            `odmain_palette_enemy\n${Array.from({ length: 13 }, () => `${code({ identity: "6" })}|E`).join("\n")}`,
          ),
        ),
      ),
    );
    refused(
      signed(
        rest(
          ORBAT,
          EMPTY_PALETTES.replace(
            "odmain_palette_enemy",
            `odmain_palette_enemy\n${code({ identity: "6" })}|`,
          ),
        ),
      ),
    );
  });

  test("the settings, usual targets, feeds and plugin settings after the favourites are read", () => {
    const tail =
      "\nodmain_settings\nstale_hours|48" +
      "\nodmain_send_to\n*|feed|UAV\nk-j1|role|Medic" +
      "\nodmain_feeds\n*|UAV\nk-j1|FIRES" +
      `\nodmain_plugins\n${UAVOPS}|quotas|on\nfi.opendefence.atak.voice|ptt|hold`;
    expect(readSetup(published(undefined, { tail })).units).toHaveLength(3);
  });

  describe("feed and role names are the plugin's: Target.of, no two alike, none like a usual target", () => {
    const cyrillicObs = "\u041E\u0412\u0405"; // OBS in Cyrillic letters alone
    const targets = (...lines: string[]) => `\nodmain_send_to\n${lines.join("\n")}`;
    const feeds = (...lines: string[]) => `\nodmain_feeds\n${lines.join("\n")}`;
    const ok = (tail: string) => readSetup(published(undefined, { tail })).units.length;

    test("names the plugin shows are read, with every role it offers", () => {
      const roles = ["HQ", "Team Lead", "Forward Observer", "RTO", "Sniper", "Medic", "K9"];
      expect(ok(targets(...roles.map((role) => `*|role|${role}`)))).toBe(3);
      expect(
        ok(targets("*|feed|PLAN FRAGO3", "k|feed|Directorate", `k-j1|feed|${"x".repeat(64)}`)),
      ).toBe(3);
      expect(ok(feeds("*|RECON", "k|1K INT", "k-j1|Local ops"))).toBe(3);
    });

    test("the same feed for two units is one name, not two alike", () => {
      expect(ok(feeds("*|OBS", "k|OBS"))).toBe(3);
    });

    test("usual targets may look alike each other: nothing in the plugin keeps them apart", () => {
      expect(ok(targets("*|feed|OBS", "*|feed|obs"))).toBe(3);
    });

    test.each([
      ["a role the plugin does not offer", "*|role|Team Member"],
      ["a role in the wrong case", "*|role|hq"],
      ["a role nobody has", "*|role|Everyone"],
      ["a role with no name", "*|role|"],
      ["a feed with no name", "*|feed|"],
      ["a feed of 65 characters", `*|feed|${"x".repeat(65)}`],
      ["a feed with Cyrillic beside Latin", "*|feed|\u041EBS"],
      ["a feed with a line separator", "*|feed|OBS\u2028"],
      ["a feed with a letter that draws nothing", "*|feed|OB\u3164S"],
      ["a feed with a zero-width space", "*|feed|OB\u200BS"],
      ["a feed named like a source word", "*|feed|Direct"],
      ["a feed named like a source word by lookalike", "*|feed|DlRECT"],
      ["a feed named Local in Finnish", "*|feed|Paikallinen"],
    ])("a usual target with %s is refused", (_why, line) => {
      refused(published(undefined, { tail: targets(line) }));
    });

    test.each([
      ["a feed with no name", "*|"],
      ["a feed of 65 characters", `*|${"x".repeat(65)}`],
      ["a feed with Cyrillic beside Latin", "*|\u041EBS"],
      ["a feed with a line separator", "*|OBS\u2028"],
      ["a feed with a letter that draws nothing", "*|OB\u3164S"],
      ["a feed named like a source word", "k|Local"],
      ["a feed named like a source word by lookalike", "k|L0CAL"],
    ])("a feed to follow with %s is refused", (_why, line) => {
      refused(published(undefined, { tail: feeds(line) }));
    });

    test.each([
      ["a case", ["*|OBS", "k|obs"]],
      ["spaces", ["*|OBS", "k|O B S"]],
      ["Cyrillic letters", ["*|OBS", `k|${cyrillicObs}`]],
      ["a fullwidth letter", ["*|OBS", "k|OB\uFF33"]],
    ])("two feeds to follow that look alike (%s) are refused", (_why, lines) => {
      refused(published(undefined, { tail: feeds(...lines) }));
    });

    test("a feed to follow that is a usual target's feed exactly is read, with others about", () => {
      expect(ok(targets("k|feed|OBS", "*|feed|PLAN") + feeds("k|OBS", "*|RECON"))).toBe(3);
    });

    test.each([
      ["a case", "k|obs"],
      ["spaces", "k|O B S"],
      ["Cyrillic letters", `k|${cyrillicObs}`],
    ])(
      "a feed to follow that looks like a usual target's (%s) but is not it is refused",
      (_why, line) => {
        refused(published(undefined, { tail: targets("*|feed|OBS") + feeds(line) }));
      },
    );

    test("of a usual pair that look alike, a feed to follow like them is refused, even one of the two exactly", () => {
      const pair = targets("*|feed|OBS", "*|feed|obs");
      refused(published(undefined, { tail: pair + feeds("k|OBS") }));
      refused(published(undefined, { tail: pair + feeds("k|Obs") }));
      expect(ok(pair + feeds("k|PLAN"))).toBe(3);
    });

    test("a role is no usual feed, so a feed to follow may read like one", () => {
      expect(ok(targets("*|role|Medic") + feeds("*|medic"))).toBe(3);
    });
  });

  test.each([
    ["stale hours of 24, the default", "\nodmain_settings\nstale_hours|24"],
    ["stale hours of 721", "\nodmain_settings\nstale_hours|721"],
    ["stale hours of 0", "\nodmain_settings\nstale_hours|0"],
    ["another setting", "\nodmain_settings\nfresh_hours|48"],
    ["a usual target for a unit that isn't there", "\nodmain_send_to\ngone|feed|UAV"],
    ["a usual target that is neither feed nor role", "\nodmain_send_to\n*|team|UAV"],
    ["a usual target twice", "\nodmain_send_to\n*|feed|UAV\n*|feed|UAV"],
    [
      "21 usual targets",
      `\nodmain_send_to\n${Array.from({ length: 21 }, (_, i) => `*|feed|F${i}`).join("\n")}`,
    ],
    ["a feed to follow for a unit that isn't there", "\nodmain_feeds\ngone|UAV"],
    ["a feed to follow with no name", "\nodmain_feeds\n*|"],
    [
      "65 feeds to follow",
      `\nodmain_feeds\n${Array.from({ length: 65 }, (_, i) => `*|F${i}`).join("\n")}`,
    ],
    ["a plugin setting with a bad provider", "\nodmain_plugins\nuavops|quotas|on"],
    ["a plugin setting with a bad setting", "\nodmain_plugins\nfi.a.b|Quotas|on"],
    ["a plugin setting with a bad value", "\nodmain_plugins\nfi.a.b|quotas|ON"],
    ["a plugin setting twice", "\nodmain_plugins\nfi.a.b|quotas|on\nfi.a.b|quotas|off"],
    ["plugin settings out of order", "\nodmain_plugins\nfi.b.c|x|on\nfi.a.b|x|on"],
    ["plugin settings of one provider out of order", "\nodmain_plugins\nfi.a.b|y|on\nfi.a.b|x|on"],
    ["a plugin setting with blanks around it", "\nodmain_plugins\nfi.a.b|quotas| on"],
    [
      "33 plugin settings",
      `\nodmain_plugins\n${Array.from({ length: 33 }, (_, i) => `fi.a.p${String(i).padStart(2, "0")}|x|on`).join("\n")}`,
    ],
  ])("%s is refused", (_why, tail) => {
    refused(published(undefined, { tail }));
  });

  test("a byte order mark in front of the meta line is refused, as it is on the phone", () => {
    refused(`\uFEFF${published()}`);
  });

  test("blanks around a meta field are trimmed as the plugin trims them, no more", () => {
    // Kotlin's trim takes U+001C and a no-break space; JavaScript's would also take U+FEFF.
    expect(readSetup(published().replace("|OMEGA|", "|\u001c OMEGA\u00a0|")).units).toHaveLength(3);
    refused(published().replace("|ab12cd34|", "|ab12cd34\uFEFF|"));
  });
});

describe("the drone plugin's Quotas and corridors setting", () => {
  const areas = (lines: string) =>
    readSetup(published(undefined, { tail: lines && `\nodmain_plugins\n${lines}` })).areasOn;

  test("is On when no line names it", () => {
    expect(areas("")).toBe(true);
    expect(areas("fi.opendefence.atak.voice|quotas|off")).toBe(true);
    expect(areas(`${UAVOPS}|ranges|off`)).toBe(true);
  });

  test("is Off when the drone plugin's line says off", () => {
    expect(areas(`${UAVOPS}|quotas|off`)).toBe(false);
    expect(areas(`${UAVOPS}|quotas|on`)).toBe(true);
  });

  test("a value the plugin doesn't know leaves it On, as the plugin ignores it", () => {
    expect(areas(`${UAVOPS}|quotas|maybe`)).toBe(true);
  });

  test("other plugins' settings may sit around it", () => {
    expect(areas(`fi.a.b|x|y\n${UAVOPS}|quotas|off\nfi.z.y|a|b`)).toBe(false);
  });
});

describe("a download of every setup ever published", () => {
  const one = (id: string, extra = {}) => published(`k|${id}|${COMPANY}|`, extra);
  const download = (files: Record<string, string>) =>
    zipWith(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
  const pathOf = (files: Record<string, string>) => setupFrom(download(files)).units[0]?.path;

  test("an old unreadable entry first doesn't hide the good one after it", () => {
    expect(
      pathOf({ "file0/odmain-setup.txt": "garbage", "file1/odmain-setup.txt": one("A") }),
    ).toBe("A");
  });

  test("an entry that isn't UTF-8 is skipped too", () => {
    const zip = zipWith({
      "file0/odmain-setup.txt": new Uint8Array([0x4a, 0xe4]),
      "file1/odmain-setup.txt": strToU8(one("A")),
    });
    expect(setupFrom(zip).units[0]?.path).toBe("A");
  });

  test("an old good setup is used when the newest has a byte order mark the phones refuse", () => {
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...strToU8(one("V7", { version: "7" }))]);
    const zip = zipWith({
      "file0/odmain-setup.txt": strToU8(one("V6", { version: "6" })),
      "file1/odmain-setup.txt": bom,
    });
    expect(setupFrom(zip).units[0]?.path).toBe("V6");
  });

  test("the same bytes without the mark are the newest, so the mark is what decides", () => {
    const zip = zipWith({
      "file0/odmain-setup.txt": strToU8(one("V6", { version: "6" })),
      "file1/odmain-setup.txt": strToU8(one("V7", { version: "7" })),
    });
    expect(setupFrom(zip).units[0]?.path).toBe("V7");
  });

  test("the higher version wins, in either order", () => {
    const lo = one("LOW", { version: "9" });
    const hi = one("HIGH", { version: "10" });
    expect(pathOf({ "file0/odmain-setup.txt": lo, "file1/odmain-setup.txt": hi })).toBe("HIGH");
    expect(pathOf({ "file0/odmain-setup.txt": hi, "file1/odmain-setup.txt": lo })).toBe("HIGH");
  });

  test("versions of 18 digits are compared exactly", () => {
    const a = one("A", { version: "999999999999999998" });
    const b = one("B", { version: "999999999999999999" });
    expect(pathOf({ "file0/odmain-setup.txt": b, "file1/odmain-setup.txt": a })).toBe("B");
  });

  test("equal versions fall back to published", () => {
    const old = one("OLD", { at: "100" });
    const late = one("LATE", { at: "200" });
    expect(pathOf({ "file0/odmain-setup.txt": late, "file1/odmain-setup.txt": old })).toBe("LATE");
    expect(pathOf({ "file0/odmain-setup.txt": old, "file1/odmain-setup.txt": late })).toBe("LATE");
  });

  test("a tie in the meta line falls to the checksum, in either order", () => {
    const a = one("A");
    const b = one("B");
    const first = pathOf({ "file0/odmain-setup.txt": a, "file1/odmain-setup.txt": b });
    expect(pathOf({ "file0/odmain-setup.txt": b, "file1/odmain-setup.txt": a })).toBe(first);
  });

  test("with none readable it fails and says how many", () => {
    expect(() =>
      setupFrom(download({ "file0/odmain-setup.txt": "x", "file1/odmain-setup.txt": "y" })),
    ).toThrow(/2 found, 2 couldn't be read/);
  });

  test("an entry not named file<N>/odmain-setup.txt is ignored", () => {
    const newest = one("NEWEST", { version: "99" });
    expect(
      pathOf({
        "odmain-setup.txt": newest,
        "file1/odmain-setup.txt/": "",
        "file2/other.txt": newest,
        "file1234567890/odmain-setup.txt": newest,
        "file3/odmain-setup.txt": one("A"),
      }),
    ).toBe("A");
  });

  test("a zip with none of the plugin's files fails", () => {
    expect(() => setupFrom(download({ "file0/other.txt": "x" }))).toThrow(/no odmain-setup/);
  });
});

describe("every entry counts against the caps, whatever it is", () => {
  const setup = { "file99/odmain-setup.txt": strToU8(published()) };
  const filler = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`file${i}/x${i}.txt`, strToU8("x")] as const),
    );

  test("a zip of 16 entries is read, 17 is refused, the 17th whatever it is", () => {
    expect(setupFrom(zipWith({ ...filler(15), ...setup })).units).toHaveLength(3);
    expect(() => setupFrom(zipWith({ ...filler(16), ...setup }))).toThrow(/too many entries/);
  });

  test("an entry that inflates past 512 KiB refuses the download, even one that isn't a setup", () => {
    const big = new Uint8Array(513 * 1024);
    expect(() => setupFrom(zipWith({ ...setup, "file1/other.bin": big }))).toThrow(
      /expands too large/,
    );
    expect(() =>
      setupFrom(
        zipWith({ "file0/odmain-setup.txt": strToU8(`${published()}\n${"x".repeat(513 * 1024)}`) }),
      ),
    ).toThrow(/expands too large/);
  });

  test("entries that unpack past 4 MiB together refuse the download, setup or not", () => {
    const chunk = new Uint8Array(480 * 1024);
    const others = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`file${i}/other${i}.bin`, chunk] as const),
    );
    expect(() => setupFrom(zipWith({ ...setup, ...others }))).toThrow(/expands too large/);
    const fewer = Object.fromEntries(Object.entries(others).slice(0, 8));
    expect(setupFrom(zipWith({ ...setup, ...fewer })).units).toHaveLength(3);
  });

  test("bytes that aren't a zip are refused", () => {
    expect(() => setupFrom(new Uint8Array([1, 2, 3, 4, 5]))).toThrow();
  });

  test("a zip with only a setup of someone else's format is refused", () => {
    expect(() => setupFrom(zipOf("not a setup"))).toThrow(/no readable setup/);
  });
});
