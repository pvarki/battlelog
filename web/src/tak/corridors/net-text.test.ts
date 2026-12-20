import { describe, expect, test } from "vitest";
import { fold, isFeedName, isWhitespace, mixesScripts, reserved } from "./net-text.ts";

// Characters by code unit, so the cases cannot hide in the source.
const c = (...codes: number[]) => String.fromCharCode(...codes);
const cyrillicO = c(0x041e);
const cyrillicVe = c(0x0412);
const greekAlpha = c(0x0391);
const greekBeta = c(0x0392);
const acute = c(0x0301);
const nbsp = c(0x00a0);

describe("what a feed name may be", () => {
  test.each([
    "RECON",
    "PLAN FRAGO3",
    "recon",
    " padded ",
    "Directorate",
    "Local ops",
    "Suoraan 2",
    "Paikallinen ryhmä",
    "A".repeat(64),
    // Cyrillic or Greek alone, and the combining marks Vietnamese needs.
    c(0x0420, 0x041e, 0x0422, 0x0410),
    c(0x0391, 0x039b, 0x03a6, 0x0391),
    `a${c(0x0323, 0x0302)}`,
  ])("%s is shown", (name) => {
    expect(isFeedName(name)).toBe(true);
  });

  test.each([
    ["nothing", ""],
    ["only blanks", "   "],
    ["only a no-break space", nbsp],
    ["65 characters", "A".repeat(65)],
    ["a bar", "A|B"],
    ["a control character", "OB\nS"],
    ["a line separator", `OBS${c(0x2028)}`],
    ["a paragraph separator", `A${c(0x2029)}B`],
    ["a zero-width space", `OB${c(0x200b)}S`],
    ["a bidi override", `OBS${c(0x202e)}`],
    ["a private-use character", `OBS${c(0xe000)}`],
    ["a noncharacter", `OBS${c(0xfdd0)}`],
    ["an unassigned character", `OB${c(0x0378)}S`],
    ["a character outside the Basic Multilingual Plane", c(0xd83d, 0xde00)],
    ["three combining marks in a row", `a${acute.repeat(3)}`],
    ["a combining mark first", `${acute}CP`],
    ["Cyrillic beside Latin", `${cyrillicO}${cyrillicVe}S`],
    ["Greek beside Latin", `${greekAlpha}${greekBeta}C`],
    ["Cyrillic beside a fullwidth letter", `${cyrillicO}${cyrillicVe}${c(0xff33)}`],
    ["Cyrillic beside a phonetic small capital", `${cyrillicO}${cyrillicVe}${c(0x1d04)}`],
  ])("%s is refused", (_why, name) => {
    expect(isFeedName(name)).toBe(false);
  });

  test.each([0x034f, 0x115f, 0x1160, 0x17b4, 0x180b, 0x2800, 0x3164, 0xfe0f, 0xffa0, 0xfffc])(
    "the character U+%s that draws nothing is refused anywhere in it",
    (code) => {
      const hidden = c(code);
      for (const name of [hidden, `RECON${hidden}`, `RE${hidden}CON`, `${hidden}RECON`])
        expect(isFeedName(name)).toBe(false);
    },
  );

  test.each([
    "Direct",
    "DIRECT",
    "direct",
    "Suoraan",
    "LOCAL",
    "Paikallinen",
    "Pai kallinen",
    "Direct.",
    "D i r e c t",
    "Suo-raan",
    "L_O_C_A_L",
    "DlRECT",
    "L0CAL",
    "Loca1",
    "PAlKALLINEN",
    // An accented, dotted or dotless i, composed and taken apart.
    `D${c(0x00ed)}rect`,
    `Di${acute}rect`,
    `D${c(0x0130)}RECT`,
    `D${c(0x0131)}rect`,
    `P${c(0x00e4)}ikallinen`,
    // Fullwidth.
    c(0xff24, 0xff49, 0xff52, 0xff45, 0xff43, 0xff54),
    c(0xff4c, 0xff4f, 0xff43, 0xff41, 0xff4c),
    // Letters drawn as punctuation around it.
    `${c(0x00b7)}Direct${c(0x00b7)}`,
    `Direct${c(0x02bc)}`,
  ])("a name that reads like one of the plugin's own source words (%s) is refused", (name) => {
    expect(isFeedName(name)).toBe(false);
  });
});

describe("the reserved reading", () => {
  test("takes case, accents, i, lookalikes, spacing and punctuation as alike", () => {
    for (const name of [
      "Direct",
      "Direct.",
      `D${c(0x00ed)}rect`,
      `D${c(0x0130)}RECT`,
      "D i r e c t",
      `D${c(0x0456)}rect`,
      c(0xff24, 0xff29, 0xff52, 0xff45, 0xff43, 0xff54),
      `Direct${c(0x200b)}`,
      "DlRECT",
      "D1RECT",
    ])
      expect(reserved(name)).toBe("direct");
  });

  test("keeps a longer name apart, and reads l as i and 0 as o", () => {
    expect(reserved("Directorate")).toBe("directorate");
    expect(reserved("Local ops")).toBe("iocaiops");
    expect(reserved("L0CA1")).toBe(reserved("Local"));
    expect(reserved(`${c(0x00b7)}.${acute}`)).toBe("");
  });
});

describe("the fold of lookalikes", () => {
  test("drops spaces and hidden characters and lower-cases", () => {
    expect(fold(" RECON ")).toBe("recon");
    expect(fold("RE CON")).toBe("recon");
    expect(fold(`RE${c(0x180b)}CON`)).toBe("recon");
    expect(fold(`RECON${c(0x034f)}`)).toBe("recon");
  });

  test("reads a letter drawn like a Latin one as that letter", () => {
    expect(fold(c(0x041e, 0x0412, 0x0405))).toBe("obs");
    expect(fold(c(0x039d, 0x0391, 0x03a4, 0x039f))).toBe("nato");
    expect(fold(c(0xff2f, 0xff42, 0xff53))).toBe("obs");
    expect(fold(`${c(0x212a)}ILO`)).toBe("kilo");
    expect(fold(c(0x212b))).toBe(c(0x00e5));
  });

  test("leaves what looks like no Latin letter, accents and punctuation", () => {
    expect(fold(c(0x0432))).toBe(c(0x0432));
    expect(fold(`D${c(0x00ed)}rect.`)).toBe(`d${c(0x00ed)}rect.`);
  });

  test("whitespace is Kotlin's: the separators, the controls 9 to 13 and 28 to 31, not U+FEFF", () => {
    for (const code of [0x20, 0xa0, 0x2007, 0x3000, 0x09, 0x0d, 0x1c, 0x1f])
      expect(isWhitespace(c(code))).toBe(true);
    for (const code of [0x41, 0xfeff, 0x200b, 0x0e, 0x1b])
      expect(isWhitespace(c(code))).toBe(false);
  });
});

describe("letters of two scripts", () => {
  test("Latin beside Cyrillic or Greek, or those two together, is mixed", () => {
    expect(mixesScripts(`${cyrillicO}${cyrillicVe}S`)).toBe(true);
    expect(mixesScripts(`${greekAlpha}${greekBeta}C`)).toBe(true);
    expect(mixesScripts(`${cyrillicO}${c(0x03a9)}`)).toBe(true);
    expect(mixesScripts(`Ä${c(0x0416)}`)).toBe(true);
    expect(mixesScripts(c(0x1f00, 0x1e00))).toBe(true);
    expect(mixesScripts(`OHM${c(0x2126)}`)).toBe(true);
  });

  test.each([0xff33, 0xa731, 0x2c64, 0x1d9c, 0x212a, 0xab30])(
    "Cyrillic beside the Latin letter U+%s outside the basic blocks is mixed",
    (code) => {
      expect(mixesScripts(cyrillicO + cyrillicVe + c(code))).toBe(true);
    },
  );

  test("one script, digits, punctuation and other scripts are not", () => {
    expect(mixesScripts("RECON 2")).toBe(false);
    expect(mixesScripts(`${c(0x0420)}-1 ·`)).toBe(false);
    expect(mixesScripts(c(0x0395, 0x03bb, 0x03ac, 0x1f00))).toBe(false);
    expect(mixesScripts(`${c(0x5075, 0x5bdf)} A`)).toBe(false);
    expect(mixesScripts(c(0xff32, 0xff25, 0xff23))).toBe(false);
    expect(mixesScripts(`RECO${c(0xff2e)}`)).toBe(false);
    expect(mixesScripts("")).toBe(false);
  });
});
