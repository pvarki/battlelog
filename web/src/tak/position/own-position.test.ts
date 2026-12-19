import { expect, test } from "vitest";
import { fixValues, positionSharing, positionSource } from "./own-position.ts";
import { manualFix } from "./self-sa.ts";

const NOW = Date.UTC(2026, 11, 19, 12);
const gps = { position: [25, 61] as [number, number], accuracy: 7.6, time: NOW - 5000 };
const manual = manualFix([25, 61], NOW - 12 * 60_000);

test("the chip has four states while sharing, and off without it", () => {
  const state = (o: Partial<Parameters<typeof positionSharing>[0]>) =>
    positionSharing({ sharing: true, hidden: false, gpsFix: undefined, fix: undefined, ...o });
  expect(state({ sharing: false, gpsFix: gps, fix: gps })).toBe("off");
  expect(state({ hidden: true, gpsFix: gps, fix: gps })).toBe("hidden");
  expect(state({ gpsFix: gps, fix: gps })).toBe("gps");
  expect(state({ fix: manual })).toBe("manual");
  expect(state({})).toBe("none");
});

test("the source names GPS, manual or NO GPS with the age", () => {
  expect(positionSource(gps, undefined, undefined, NOW)).toEqual({
    kind: "gps",
    text: "GPS · ±8 m · 5 s ago",
  });
  // A real fix wins over a manual one, as ATAK's manual provider has the lowest priority.
  expect(positionSource(gps, manual, undefined, NOW).kind).toBe("gps");
  expect(positionSource(undefined, manual, undefined, NOW).text).toBe(
    "Manual position · set 12 min ago",
  );
  expect(positionSource(undefined, undefined, NOW - 14 * 60_000, NOW).text).toBe(
    "NO GPS · last fix 14 min ago",
  );
  expect(positionSource(undefined, undefined, undefined, NOW).text).toBe("NO GPS");
});

test("tiles read the fix, with a dash for what the device doesn't know", () => {
  const heading = (c: number) => `${c}°M`;
  expect(fixValues({ ...gps, hae: 112.4, course: 41, speed: 1.1 }, heading)).toEqual({
    elevation: "112 m",
    heading: "41°M",
    speed: "4 km/h",
    accuracy: "±8 m",
  });
  expect(fixValues(manual, heading)).toEqual({
    elevation: "–",
    heading: "–",
    speed: "–",
    accuracy: "Manual",
  });
  expect(fixValues(undefined, heading).accuracy).toBe("–");
});
