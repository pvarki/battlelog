import { expect, test } from "vitest";
import { bearing, distance } from "../geo.ts";
import type { Units } from "../units.ts";
import { formatArea, legsOf, perimeter, sketchReadout, totalDistance } from "./measure.ts";

const TRUE_DEGREES: Units = { northRef: "T", angle: "degrees", distance: "metric" };

test("bearings are degrees true from the first point", () => {
  expect(bearing([25, 60], [25, 61])).toBeCloseTo(0);
  expect(bearing([25, 60], [26, 60])).toBeCloseTo(89.57, 1);
  expect(bearing([25, 60], [25, 59])).toBeCloseTo(180);
  expect(bearing([25, 60], [24, 60])).toBeCloseTo(270.43, 1);
});

// WGS84 meridian arc, as ATAK measures it; the mean-radius sphere would say 111 195 m.
test("a degree of latitude from 60°N is 111.42 km", () => {
  expect(distance([25, 60], [25, 61])).toBeCloseTo(111_420.7, 0);
});

test("legs measure each segment and the total adds them up", () => {
  const legs = legsOf([
    [25, 60],
    [25, 61],
    [25, 60],
  ]);
  expect(legs.map((l) => Math.round(l.bearing))).toEqual([0, 180]);
  expect(totalDistance(legs)).toBeCloseTo(2 * 111_420.7, 0);
  expect(legsOf([[25, 60]])).toEqual([]);
});

test("the perimeter closes back to the first point", () => {
  const triangle = perimeter([
    [25, 60],
    [25, 61],
    [26, 60],
  ]);
  expect(triangle).toBeCloseTo(
    distance([25, 60], [25, 61]) + distance([25, 61], [26, 60]) + distance([26, 60], [25, 60]),
  );
});

test("areas read in square metres, hectares or square kilometres", () => {
  expect(formatArea(9_999.4)).toBe("9999 m²");
  expect(formatArea(12_345)).toBe("1.23 ha");
  expect(formatArea(2_500_000)).toBe("2.50 km²");
});

test("while drawing a line the readout is the leg to the pointer, with the total once there are two", () => {
  expect(sketchReadout({ kind: "line", points: [[25, 60]] }, TRUE_DEGREES)).toEqual({});
  expect(
    sketchReadout(
      {
        kind: "line",
        points: [
          [25, 60],
          [25, 60.001],
        ],
      },
      TRUE_DEGREES,
    ),
  ).toEqual({ leg: { at: [25, 60.001], text: "111 m · 0°T" } });
  expect(
    sketchReadout(
      {
        kind: "route",
        points: [
          [25, 60],
          [25, 60.001],
          [25, 60],
        ],
      },
      TRUE_DEGREES,
    ).leg?.text,
  ).toBe("111 m · 180°T · total 223 m");
});

test("an area being drawn reads its area and perimeter in the middle", () => {
  const { leg, summary } = sketchReadout(
    {
      kind: "polygon",
      points: [
        [25, 60],
        [25.002, 60],
        [25.002, 60.001],
      ],
    },
    TRUE_DEGREES,
  );
  expect(leg?.text).toBe("111 m · 0°T");
  expect(summary?.text).toMatch(/^Area \d+ m² · perimeter \d+ m$/);
  expect(summary?.at[0]).toBeCloseTo(25.00133, 4);
});

test("a rectangle reads its sides and area, a circle its radius and area", () => {
  const rectangle = sketchReadout(
    {
      kind: "rectangle",
      points: [
        [25, 60],
        [25.002, 60],
        [25.002, 60.001],
        [25, 60.001],
      ],
    },
    TRUE_DEGREES,
  );
  expect(rectangle.summary?.text).toMatch(/^112 m × 111 m · 1\.\d\d ha$/);
  expect(
    sketchReadout({ kind: "circle", centre: [25, 60], radius: 100 }, TRUE_DEGREES).summary,
  ).toEqual({
    at: [25, 60],
    text: "Radius 100 m · 3.14 ha",
  });
});
