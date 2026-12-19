import { expect, test } from "vitest";
import { isText } from "./corridor-text.ts";

// The cases of the UAVOps plugin's TextTest, plus the spaces its isWhitespace counts.

test("texts are short, plain and visible", () => {
  expect(isText("Foxhole, 2 soldiers", 24)).toBe(true);
  expect(isText("Täh 1", 24)).toBe(true);
  expect(isText("1J/1", 12)).toBe(true);
  expect(isText("", 24)).toBe(false);
  expect(isText("x".repeat(25), 24)).toBe(false);
  expect(isText("a|b", 24)).toBe(false);
  expect(isText("a\u0007b", 24)).toBe(false);
  expect(isText("a\u200Eb", 24)).toBe(false);
  expect(isText("\u{1F600}", 24)).toBe(false);
  expect(isText("   ", 24)).toBe(false);
});

test("combining marks come after a letter and at most two in a row", () => {
  expect(isText("\u0301a", 24)).toBe(false);
  expect(isText("a\u0301\u0302", 24)).toBe(true);
  expect(isText("a\u0301\u0302\u0303", 24)).toBe(false);
  expect(isText("\u0301", 24)).toBe(false);
});

test("what draws nothing or breaks a line is refused", () => {
  const refused: [string, string][] = [
    ["Two\u2028lines", "line separator"],
    ["Two\u2029lines", "paragraph separator"],
    ["a\uE000b", "private use"],
    ["a\u0378b", "unassigned"],
    ["a\uFDD0b", "noncharacter"],
    ["a\uFFFFb", "noncharacter"],
    ["Look\u3164here", "Hangul filler"],
    ["a\u034Fb", "combining grapheme joiner"],
    ["a\u2800b", "blank Braille"],
    ["a\uFE0Fb", "variation selector"],
    ["a\uFFFCb", "object replacement"],
  ];
  for (const [text, why] of refused) expect(isText(text, 24), why).toBe(false);
  expect(isText("Ääkköset ja кириллица", 24)).toBe(true);
});

test("every space separator is no visible character, the no-break ones too", () => {
  const spaces = ["\u0020", "\u00A0", "\u1680", "\u2000", "\u2007", "\u2009", "\u202F", "\u3000"];
  for (const space of spaces) {
    const hex = space.charCodeAt(0).toString(16);
    expect(isText(space, 24), `only U+${hex}`).toBe(false);
    expect(isText(space.repeat(5), 24), `only U+${hex} repeated`).toBe(false);
    // Between visible characters a space is as good as any other.
    expect(isText(`a${space}b`, 24), `a U+${hex} b`).toBe(true);
  }
});
