import ms from "milsymbol";
import { expect, test } from "vitest";
import {
  choiceOf,
  cotTypeOf,
  cotTypeWithAffiliation,
  QUICK_SYMBOLS,
  retyped,
  searchSymbols,
  sidcOf,
  SYMBOL_CATALOGUE,
  type SymbolChoice,
  withAffiliation,
} from "./symbol-catalogue.ts";

const infantry = SYMBOL_CATALOGUE.find((s) => s.id === "10121100");
if (!infantry) throw new Error("infantry missing");

const choice = (overrides: Partial<SymbolChoice> = {}): SymbolChoice => ({
  symbol: infantry,
  affiliation: "f",
  echelon: "none",
  status: "present",
  headquarters: false,
  ...overrides,
});

test("friendly infantry is written as ATAK's 2525 point dropper writes it", () => {
  expect(sidcOf(choice())).toBe("10031000001211000000");
  expect(cotTypeOf(choice())).toBe("a-f-G-U-C-I");
  expect(cotTypeOf(choice({ affiliation: "h" }))).toBe("a-h-G-U-C-I");
});

test("affiliation, status, HQ and echelon land in their 2525D digits", () => {
  expect(
    sidcOf(
      choice({ affiliation: "h", status: "destroyed", headquarters: true, echelon: "platoon" }),
    ),
  ).toBe("10061042141211000000");
});

test("echelon and HQ apply to land units only", () => {
  const vehicle = SYMBOL_CATALOGUE.find((s) => s.id === "15120000");
  if (!vehicle) throw new Error("vehicle missing");
  const code = sidcOf(choice({ symbol: vehicle, echelon: "company", headquarters: true }));
  expect(code).toBe("10031500001200000000");
  expect(cotTypeOf(choice({ symbol: vehicle, affiliation: "h" }))).toBe("a-h-G-E-V");
});

test("UAVs keep ATAK's air types", () => {
  const types = QUICK_SYMBOLS.filter((q) => q.label.startsWith("UAV,")).map((q) =>
    cotTypeOf(choice({ symbol: q.symbol })),
  );
  expect(types).toEqual(["a-f-A-M-F-Q", "a-f-A-M-H-Q"]);
});

test("search matches every word in name or group", () => {
  expect(searchSymbols("tank heavy").map((s) => s.name)).toContain("Tank – Heavy");
  expect(searchSymbols("  ")).toEqual([]);
});

test("every catalogue symbol has a unique id and draws in milsymbol", () => {
  expect(new Set(SYMBOL_CATALOGUE.map((s) => s.id)).size).toBe(SYMBOL_CATALOGUE.length);
  const invalid = SYMBOL_CATALOGUE.filter(
    (symbol) => !new ms.Symbol(sidcOf(choice({ symbol }))).isValid(),
  );
  expect(invalid).toEqual([]);
});

test("changing affiliation re-frames the CoT type and both kinds of 2525 code", () => {
  expect(cotTypeWithAffiliation("a-u-G", "h")).toBe("a-h-G");
  expect(cotTypeWithAffiliation("a-f-G-U-C-I", "n")).toBe("a-n-G-U-C-I");
  expect(withAffiliation("10031000001211000000", "h")).toBe("10061000001211000000");
  expect(withAffiliation("SUGP-----------", "h")).toBe("SHGP-----------");
});

test("a catalogued 2525D code reads back as the choice that wrote it", () => {
  const written = choice({
    affiliation: "h",
    echelon: "platoon",
    status: "damaged",
    headquarters: true,
  });
  expect(choiceOf(sidcOf(written))).toEqual(written);
  expect(choiceOf("SHGPUCI--------")).toBeUndefined();
  expect(choiceOf("10061000009999990000")).toBeUndefined();
});

test("an edit re-types the CoT and the 2525 code together", () => {
  const observed = { type: "a-u-G", sidc: "SUGP-----------" };
  expect(retyped(observed, {})).toEqual(observed);
  expect(retyped(observed, { affiliation: "h", status: "destroyed" })).toEqual({
    type: "a-h-G",
    sidc: "SHGX-----------",
  });
  expect(retyped(observed, { picked: choice({ affiliation: "h" }) })).toEqual({
    type: "a-h-G-U-C-I",
    sidc: "10061000001211000000",
  });
});
