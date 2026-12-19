import { expect, test } from "vitest";
import { overlayLocale } from "./overlay.ts";

test("translated strings replace English ones and the rest stay", () => {
  const base = {
    sheet: { menu: { copy: "Copy", paste: "Paste" }, title: "Sheet" },
    other: "Other",
  };
  expect(overlayLocale(base, { sheet: { menu: { copy: "Kopioi" } } })).toEqual({
    sheet: { menu: { copy: "Kopioi", paste: "Paste" }, title: "Sheet" },
    other: "Other",
  });
  expect(base.sheet.menu.copy).toBe("Copy");
});
