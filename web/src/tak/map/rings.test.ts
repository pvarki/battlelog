import { expect, test } from "vitest";
import type { Bullseye, Position } from "../cot.ts";
import { bearing, distance } from "../geo.ts";
import { declination, gridConvergence } from "../north.ts";
import { bullseyeMarks, bullseyeRadii, circleLine, ellipseLine } from "./rings.ts";

const centre: Position = [25, 60];
const bullseye: Bullseye = { radius: 1000, mils: false, edgeToCenter: false };

test("a circle is closed and every point is the radius away", () => {
  const ring = circleLine(centre, 750);
  expect(ring[0]?.[0]).toBeCloseTo(ring.at(-1)?.[0] ?? 0, 9);
  for (const p of ring) expect(distance(centre, p)).toBeCloseTo(750, 3);
});

test("a bullseye's rings sit inside its circle, innermost first", () => {
  expect(bullseyeRadii(bullseye)).toEqual([1000]);
  expect(bullseyeRadii({ ...bullseye, rings: { spacing: 300, count: 3 } })).toEqual([
    300, 600, 900, 1000,
  ]);
  expect(bullseyeRadii({ ...bullseye, rings: { spacing: 500, count: 2 } })).toEqual([500, 1000]);
});

test("spokes every 30° are labelled with their bearing, ticks fill in every 10°", () => {
  const { lines, labels } = bullseyeMarks(centre, bullseye, "T");
  expect(lines).toHaveLength(36);
  expect(labels.map((l) => l.text)).toEqual([
    "000°T",
    "030",
    "060",
    "090",
    "120",
    "150",
    "180",
    "210",
    "240",
    "270",
    "300",
    "330",
  ]);
  expect(distance(centre, labels[0]?.at ?? centre)).toBeGreaterThan(1000);
});

test("from the edge to the centre a spoke reads its back bearing, in mils if asked", () => {
  const { labels } = bullseyeMarks(centre, { ...bullseye, mils: true, edgeToCenter: true }, "T");
  expect(labels[0]?.text).toBe("30-00 T");
  expect(labels[3]?.text).toBe("45-00");
});

test("spokes turn to the chosen north, as ATAK turns its bullseye", () => {
  const spokeBearing = (northRef: "T" | "M" | "G") => {
    const north = bullseyeMarks(centre, bullseye, northRef).lines[0] as Position[];
    const angle = bearing(centre, north[1] as Position);
    return angle > 180 ? angle - 360 : angle;
  };
  expect(spokeBearing("M")).toBeCloseTo(declination(centre), 6);
  // West of zone 35's central meridian (27°E), grid north is west of true north.
  expect(gridConvergence(centre)).toBeLessThan(0);
  expect(spokeBearing("G")).toBeCloseTo(gridConvergence(centre), 6);
  expect(bullseyeMarks(centre, bullseye, "M").labels[0]?.text).toBe("000°M");
  expect(bullseyeMarks(centre, { ...bullseye, mils: true }, "G").labels[0]?.text).toBe("00-00 G");
});

test("a round ellipse is a geodesic circle; a long one points its major axis along its angle", () => {
  for (const p of ellipseLine(centre, { major: 20_000, minor: 20_000, angle: 0 }))
    expect(distance(centre, p)).toBeCloseTo(20_000, 3);
  const turned = ellipseLine(centre, { major: 1000, minor: 200, angle: 90 });
  expect(distance(centre, turned[0] as Position)).toBeCloseTo(1000, 3);
  expect(bearing(centre, turned[0] as Position)).toBeCloseTo(90, 3);
});
