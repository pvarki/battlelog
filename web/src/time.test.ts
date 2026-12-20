// The zone is fixed, as the functions read the local time of the machine they run on.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import {
  formatClockHhmm,
  formatClockTime,
  formatShortDateHhmm,
  formatShortDateTime,
} from "./time.ts";

test("a clock time is four digits without a colon, in the browser's zone", () => {
  expect(formatClockHhmm(new Date(2026, 9, 30, 14, 5).getTime())).toBe("1405");
  expect(formatClockHhmm(new Date(2026, 9, 30, 0, 7).toISOString())).toBe("0007");
  expect(formatClockHhmm(new Date(2026, 9, 30, 23, 59).getTime())).toBe("2359");
});

describe("formatClockHhmm", () => {
  test("reads midnight as 0000 and the last minute as 2359", () => {
    expect(formatClockHhmm(Date.parse("2026-12-18T22:00:00Z"))).toBe("0000");
    expect(formatClockHhmm(Date.parse("2026-12-18T21:59:00Z"))).toBe("2359");
  });

  test("is formatClockTime without its colon", () => {
    const at = Date.parse("2026-08-22T11:35:00Z");
    expect(formatClockHhmm(at)).toBe(formatClockTime(at).replace(":", ""));
  });
});

describe("formatShortDateHhmm", () => {
  test("writes the day and month, then four digits, as UAVOps's Clock.on does", () => {
    // Helsinki is UTC+3 in summer time until 25 October, then UTC+2.
    expect(formatShortDateHhmm(Date.parse("2026-10-20T12:05:00Z"))).toBe("20.10. 1505");
    expect(formatShortDateHhmm(Date.parse("2026-10-30T12:05:00Z"))).toBe("30.10. 1405");
  });

  test("pads the day and the month", () => {
    expect(formatShortDateHhmm(Date.parse("2026-01-05T04:07:00Z"))).toBe("05.01. 0607");
  });

  test("names the local day, not the UTC one", () => {
    // 22:30Z on the 18th is 00:30 on the 19th in Helsinki.
    expect(formatShortDateHhmm(Date.parse("2026-12-18T22:30:00Z"))).toBe("19.12. 0030");
  });

  test("takes an ISO string as well as epoch milliseconds", () => {
    expect(formatShortDateHhmm("2026-10-30T12:05:00Z")).toBe("30.10. 1405");
  });

  test("is formatShortDateTime without the colon", () => {
    const at = Date.parse("2026-08-22T11:35:00Z");
    expect(formatShortDateHhmm(at)).toBe(formatShortDateTime(at).replace(":", ""));
  });
});
