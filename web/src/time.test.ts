import { expect, test } from "vitest";
import { formatClockHhmm } from "./time.ts";

test("a clock time is four digits without a colon, in the browser's zone", () => {
  expect(formatClockHhmm(new Date(2026, 9, 30, 14, 5).getTime())).toBe("1405");
  expect(formatClockHhmm(new Date(2026, 9, 30, 0, 7).toISOString())).toBe("0007");
  expect(formatClockHhmm(new Date(2026, 9, 30, 23, 59).getTime())).toBe("2359");
});
