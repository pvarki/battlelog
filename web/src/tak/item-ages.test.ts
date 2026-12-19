import { expect, test } from "vitest";
import type { TakItem } from "./cot.ts";
import { withAges } from "./item-ages.ts";

const NOW = 1_800_000_000_000;
const at = (callsign: string | undefined, ageMs: number, type = "Point"): TakItem =>
  ({
    uid: callsign ?? "x",
    type: "a-f-G",
    time: NOW - ageMs,
    stale: NOW,
    callsign,
    geometry:
      type === "Point"
        ? { type: "Point", coordinates: [25, 60] }
        : {
            type: "LineString",
            coordinates: [
              [25, 60],
              [26, 61],
            ],
          },
  }) as TakItem;

test("a point's name carries its age, at least a minute", () => {
  const [recent, old] = withAges([at("KETTU-1", 5_000), at("SUSI-2", 3 * 3_600_000)], NOW);
  expect(recent?.callsign).toBe("KETTU-1 · 1 min");
  expect(old?.callsign).toBe("SUSI-2 · 3 h");
});

test("lines and unnamed points are left as they are", () => {
  const line = at("Route", 600_000, "LineString");
  const unnamed = at(undefined, 600_000);
  expect(withAges([line, unnamed], NOW)).toEqual([line, unnamed]);
});
