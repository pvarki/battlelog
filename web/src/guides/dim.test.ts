import { expect, test } from "vitest";
import { DIM_OPACITY } from "./dim.ts";

// WCAG 2 relative luminance and contrast ratio.
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** `hex` under the guide's black overlay. */
const dimmed = (hex: string) =>
  `#${[1, 3, 5]
    .map((i) =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - DIM_OPACITY))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

// theme.ts: text, muted text and the page background; a light basemap tile.
const TEXT = "#f6f7f9";
const MUTED = "#a0a8b3";
const BG = "#111418";
const MAP = "#efeae0";

test("the lit part stands apart from the dimmed page by at least 4.5:1", () => {
  for (const colour of [TEXT, MUTED, MAP]) {
    expect(contrast(colour, dimmed(colour)), colour).toBeGreaterThanOrEqual(4.5);
  }
});

test("text outside the lit part recedes below 3:1 but stays faintly legible", () => {
  const outside = contrast(dimmed(TEXT), dimmed(BG));
  expect(outside).toBeLessThan(3);
  expect(outside).toBeGreaterThan(1.5);
});
