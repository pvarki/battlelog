import { expect, test } from "vitest";
import { task } from "./fixtures.ts";
import {
  readTime,
  resolveClock,
  sentTime,
  startMs,
  taskLater,
  taskStart,
  taskTimeRange,
  timeText,
  uuidTime,
} from "./times.ts";

const local = (h: number, m: number, day = 20) => new Date(2026, 11, day, h, m);
const sentAt = (h: number, m: number) => ({ eventTime: local(h, m).toISOString() });

test("resolveClock keeps the older Tehtävä widget's rules", () => {
  const now = local(18, 0);
  expect(resolveClock("19:30", now)).toEqual(local(19, 30));
  expect(resolveClock("1930", now)).toEqual(local(19, 30));
  expect(resolveClock("19.30", now)).toEqual(local(19, 30));
  // Over 12 hours gone: tomorrow.
  expect(resolveClock("01:00", now)).toEqual(local(1, 0, 21));
  expect(resolveClock("17:30", now)).toEqual(local(17, 30));
  expect(resolveClock("00:15", now, local(23, 0))).toEqual(local(0, 15, 21));
  expect(resolveClock("24:00", now)).toBeUndefined();
  expect(resolveClock("7", now)).toBeUndefined();
});

test("the send time: event time, else the UUIDv7 id's time, else createdAt", () => {
  const ms = Date.UTC(2026, 11, 20, 12, 0);
  const hex = ms.toString(16).padStart(12, "0");
  const v7 = `${hex.slice(0, 8)}-${hex.slice(8)}-7abc-8000-000000000001`;
  expect(uuidTime(v7)).toBe(ms);
  expect(uuidTime("00000000-0000-4000-8000-000000000001")).toBeUndefined();
  expect(uuidTime(undefined)).toBeUndefined();
  const createdAt = "2026-12-20T15:00:00.000Z";
  expect(sentTime({ eventTime: "2026-12-20T10:00:00.000Z", eventId: v7, createdAt })).toBe(
    Date.parse("2026-12-20T10:00:00.000Z"),
  );
  // A Form task has no event time; a later version's createdAt is when it was changed.
  expect(sentTime({ eventTime: null, eventId: v7, createdAt })).toBe(ms);
  expect(sentTime({ eventTime: null, eventId: "x", createdAt })).toBe(Date.parse(createdAt));
  expect(sentTime({ eventTime: "rubbish", createdAt: "rubbish" })).toBeUndefined();
});

test("readTime takes ISO, hh:mm against the send time, and leaves other text as typed", () => {
  const sent = local(13, 0).getTime();
  expect(readTime("2026-12-20T19:00:00Z", sent)).toEqual({ at: new Date("2026-12-20T19:00:00Z") });
  expect(readTime("14:30", sent)).toEqual({ at: local(14, 30) });
  expect(readTime(" 1430 ", sent)).toEqual({ at: local(14, 30) });
  // Not the year 1430, and not a time without a send time to read it against.
  expect(readTime("1430", undefined)).toEqual({ text: "1430" });
  expect(readTime("heti kun voi", sent)).toEqual({ text: "heti kun voi" });
  expect(readTime("2026-13-45T99:99", sent)).toEqual({ text: "2026-13-45T99:99" });
  expect(readTime("", sent)).toBeUndefined();
  expect(readTime("  ", sent)).toBeUndefined();
  expect(readTime(42, sent)).toBeUndefined();
  expect(readTime(null, sent)).toBeUndefined();
});

test("a typed task's start, end and TOT follow the send day; garbage shows as typed", () => {
  const t = task({ alkaa: "22:00", paattyy: "01:00", tot: "23:15" }, sentAt(21, 0));
  expect(taskStart(t)).toEqual({ at: local(22, 0) });
  expect(taskLater(t, "paattyy")).toEqual({ at: local(1, 0, 21) });
  expect(taskLater(t, "tot")).toEqual({ at: local(23, 15) });
  expect(taskTimeRange(t)).toBe("22:00–01:00");
  expect(timeText(taskLater(t, "tot"))).toBe("23:15");

  // Ordering 01:00 at 23:00 means tonight.
  expect(taskStart(task({ alkaa: "01:00" }, sentAt(23, 0)))).toEqual({ at: local(1, 0, 21) });

  // Without Alkaa it starts when sent, and Päättyy counts from then.
  const noStart = task({ paattyy: "12:00" }, sentAt(13, 0));
  expect(taskStart(noStart)).toEqual({ at: local(13, 0) });
  expect(taskLater(noStart, "paattyy")).toEqual({ at: local(12, 0, 21) });

  const garbage = task({ alkaa: "aamulla", paattyy: "??", tot: "kun valmis" }, sentAt(13, 0));
  expect(taskTimeRange(garbage)).toBe("aamulla–??");
  expect(timeText(taskLater(garbage, "tot"))).toBe("kun valmis");
  expect(startMs(garbage)).toBe(local(13, 0).getTime());
  expect(taskTimeRange(garbage)).not.toContain("Invalid");
});

test("ISO times from the older widget read as before", () => {
  const t = task(
    { alkaa: local(19, 0).toISOString(), paattyy: local(20, 0).toISOString() },
    sentAt(16, 0),
  );
  expect(taskTimeRange(t)).toBe("19:00–20:00");
  expect(startMs(t)).toBe(local(19, 0).getTime());
  expect(timeText(taskLater(t, "tot"))).toBe("");
  // No times at all and no readable send time: empty, and ordered first.
  const none = task({}, { eventTime: null, createdAt: "rubbish" });
  expect(taskTimeRange(none)).toBe("");
  expect(startMs(none)).toBe(0);
});
