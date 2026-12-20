// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 from 25 October 2026.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import {
  DECLINE_REASONS,
  MISSION_KINDS,
  MISSION_RESULTS,
  MISSION_STATES,
  PRIORITIES,
} from "../wire/uavops.ts";
import {
  ago,
  AREA,
  askedAt,
  askedByAt,
  askedFor,
  asks,
  cardLine,
  clock,
  clockOn,
  corridorEndedFor,
  corridorFor,
  corridorWords,
  declinedBy,
  EMPTY_TEXTS,
  ENDED_HEADING,
  endedAt,
  endedOn,
  FACT_LABELS,
  flyingSince,
  HISTORY_HEADING,
  HISTORY_TEXTS,
  historyLine,
  historyResultLine,
  hours,
  KIND_WORDS,
  lapsesIn,
  LIST_LABELS,
  LIST_TITLES,
  liveCount,
  markNotOnFeed,
  metres,
  missionName,
  missionTitle,
  notReported,
  numbersLine,
  observedBy,
  onIt,
  PAGE_TITLES,
  perDay,
  PRIORITY_FLAG_WORDS,
  PRIORITY_WORDS,
  QUOTA_FACT_LABELS,
  quotaPageTitle,
  quotaWords,
  REASON_WORDS,
  RESULT_WORDS,
  seenAgo,
  STATE_WORDS,
  stateWithResult,
  UNIT_NOT_KNOWN,
  usedToday,
  versionCount,
  waitingCount,
  windowEnded,
  windowOn,
  windowSpan,
  WITH_A_TEAM,
  withUnit,
} from "./words.ts";

const at = (iso: string): number => Date.parse(iso);

/** 28 October 2026, 14:05 in Helsinki. */
const NOW = at("2026-10-28T14:05:00+02:00");

describe("the word maps", () => {
  test.each([
    ["kinds", KIND_WORDS, MISSION_KINDS],
    ["states", STATE_WORDS, MISSION_STATES],
    ["results", RESULT_WORDS, MISSION_RESULTS],
    ["priorities", PRIORITY_WORDS, PRIORITIES],
    ["decline reasons", REASON_WORDS, DECLINE_REASONS],
  ])("hold a word for every wire value of the %s, and no other", (_name, words, values) => {
    expect(Object.keys(words).sort()).toEqual([...values].sort());
  });

  test("kinds are the kind_* strings", () => {
    expect(KIND_WORDS).toEqual({ recon: "Recon", strike: "Strike", other: "Other" });
  });

  test("states are the state_* strings, and Executing reads Flying", () => {
    expect(STATE_WORDS).toEqual({
      plan: "Planned",
      acc: "Accepted",
      exe: "Flying",
      exp: "Expended",
      lnd: "Landed",
      lost: "Lost",
      done: "Done",
      abort: "Aborted",
      cancel: "Cancelled",
    });
  });

  test("results are the result_* and tile_* strings, and Part reads Partly done", () => {
    expect(RESULT_WORDS).toEqual({
      ahit: "Assumed hit",
      amiss: "Assumed miss",
      dest: "Destroyed",
      dmg: "Damaged",
      hit: "Hit",
      miss: "Miss",
      unk: "No info",
      full: "Done as planned",
      part: "Partly done",
      nil: "Nothing seen",
    });
  });

  test("priorities are the priority_* strings, and only High and Low have a flag", () => {
    expect(PRIORITY_WORDS).toEqual({ high: "High", normal: "Normal", low: "Low" });
    expect(PRIORITY_FLAG_WORDS).toEqual({ high: "High priority", low: "Low priority" });
  });

  test("decline reasons are the reason_* strings", () => {
    expect(REASON_WORDS).toEqual({
      wx: "Weather",
      range: "Range",
      eq: "Equipment",
      busy: "Busy",
      other: "Other",
    });
  });

  test("headings, titles and empty texts", () => {
    expect(UNIT_NOT_KNOWN).toBe("Unit not known");
    expect(WITH_A_TEAM).toBe("With a team");
    expect(ENDED_HEADING).toBe("Ended");
    expect(PAGE_TITLES).toEqual({
      requests: "Requests",
      missions: "Missions",
      corridors: "Corridors",
      quotas: "Quotas",
    });
    expect(LIST_LABELS).toEqual({ active: "Active", finished: "Finished" });
    expect(LIST_TITLES).toEqual({ active: "Active missions", finished: "Finished missions" });
    expect(EMPTY_TEXTS).toEqual({
      requests: "No requests now. A request shows here for two hours after it is asked.",
      activeMissions: "No active missions. A team's plan shows here.",
      finishedMissions: "Nothing finished yet.",
      corridors: "No corridors yet. The HQ draws one on a phone.",
      quotas: "No quotas yet. A quota needs a corridor on its team.",
    });
  });
});

describe("the clock words", () => {
  test("clock is four digits with no colon", () => {
    expect(clock(at("2026-10-28T14:05:00+02:00"))).toBe("1405");
    expect(clock(at("2026-10-28T06:07:00+02:00"))).toBe("0607");
  });

  test("clockOn is the time alone on the day of now", () => {
    expect(clockOn(at("2026-10-28T00:00:00+02:00"), NOW)).toBe("0000");
    expect(clockOn(at("2026-10-28T23:59:00+02:00"), NOW)).toBe("2359");
  });

  test("clockOn adds the day and month on another day, just outside the day on either side", () => {
    expect(clockOn(at("2026-10-27T23:59:00+02:00"), NOW)).toBe("27.10. 2359");
    expect(clockOn(at("2026-10-29T00:00:00+02:00"), NOW)).toBe("29.10. 0000");
    expect(clockOn(at("2026-10-30T14:05:00+02:00"), NOW)).toBe("30.10. 1405");
  });

  test("clockOn compares the local day, not the UTC one", () => {
    // 22:30Z on the 28th is 00:30 on the 29th in Helsinki.
    expect(clockOn(at("2026-10-28T22:30:00Z"), NOW)).toBe("29.10. 0030");
    // 22:30Z on the 27th is 00:30 on the 28th in Helsinki: today.
    expect(clockOn(at("2026-10-27T22:30:00Z"), NOW)).toBe("0030");
  });

  test("clockOn is not today a year later (still summer time on 28 October 2027)", () => {
    expect(clockOn(at("2027-10-28T14:05:00+03:00"), NOW)).toBe("28.10. 1405");
  });
});

describe("ago (Clock.ago)", () => {
  const since = (seconds: number): string => ago(NOW - seconds * 1000, NOW);

  test.each([
    [0, "0 s ago"],
    [30, "30 s ago"],
    [59, "59 s ago"],
    [60, "1 min ago"],
    [180, "3 min ago"],
    [3599, "59 min ago"],
    [3600, "1 h ago"],
    [7200, "2 h ago"],
    [86_399, "23 h ago"],
    [86_400, "1 d ago"],
    [3 * 86_400, "3 d ago"],
  ])("%i s is %s", (seconds, words) => {
    expect(since(seconds)).toBe(words);
  });

  test("counts whole seconds, as the phone does", () => {
    // 59.9 s is 59 s on the phone; formatAge alone would round it up to a minute.
    expect(ago(NOW - 59_900, NOW)).toBe("59 s ago");
    expect(ago(NOW - 119_900, NOW)).toBe("1 min ago");
  });

  test("is never negative: a time ahead of now is 0 s ago", () => {
    expect(ago(NOW + 5000, NOW)).toBe("0 s ago");
  });
});

describe("the request row phrases", () => {
  test("missionName is the kind word and the number", () => {
    expect(missionName("strike", 7)).toBe("Strike 7");
    expect(missionName("recon", 12)).toBe("Recon 12");
    expect(missionName("other", 1)).toBe("Other 1");
  });

  test("markNotOnFeed says mark or area", () => {
    expect(markNotOnFeed(false)).toBe("Mark not on the feed");
    expect(markNotOnFeed(true)).toBe("Area not on the feed");
  });

  test("withUnit and askedFor take the unit as shown", () => {
    expect(withUnit("2R/1J")).toBe("With 2R/1J, no plan yet");
    expect(withUnit(UNIT_NOT_KNOWN)).toBe("With Unit not known, no plan yet");
    expect(askedFor(UNIT_NOT_KNOWN)).toBe("for Unit not known");
  });

  test("declinedBy names the unit as shown and the reason in lower case", () => {
    expect(declinedBy("2R/1J", "busy")).toBe("Declined by 2R/1J: busy");
    expect(declinedBy(UNIT_NOT_KNOWN, REASON_WORDS.wx.toLowerCase())).toBe(
      "Declined by Unit not known: weather",
    );
  });

  test("AREA is the part of an area request", () => {
    expect(AREA).toBe("area");
  });

  test("askedAt names who asked when it is known", () => {
    const asked = at("2026-10-28T14:05:00+02:00");
    expect(askedAt(asked, NOW, "KILO-4")).toBe("asked by KILO-4 at 1405");
    expect(askedAt(asked, NOW)).toBe("asked at 1405");
  });

  test("askedAt names the day when the request was asked on another day", () => {
    expect(askedAt(at("2026-10-27T23:50:00+02:00"), NOW, "KILO-4")).toBe(
      "asked by KILO-4 at 27.10. 2350",
    );
    expect(askedAt(at("2026-10-27T23:50:00+02:00"), NOW)).toBe("asked at 27.10. 2350");
  });

  test("seenAgo is the age of the mark", () => {
    expect(seenAgo(NOW - 25 * 60_000, NOW)).toBe("mark seen 25 min ago");
    expect(seenAgo(NOW - 121_000, NOW)).toBe("mark seen 2 min ago");
  });

  test("lapsesIn, onIt and observedBy", () => {
    expect(lapsesIn(18)).toBe("lapses in 18 min");
    expect(lapsesIn(1)).toBe("lapses in 1 min");
    expect(onIt("Strike 7")).toBe("Strike 7 already on this target");
    expect(observedBy("KOIRA12")).toBe("observed by KOIRA12");
  });
});

describe("the mission row phrases", () => {
  test("flyingSince is the time of the copy's last change", () => {
    expect(flyingSince(at("2026-10-28T13:33:00+02:00"))).toBe("Flying since 1333");
  });

  test("notReported is the state word and not reported", () => {
    expect(notReported("lnd")).toBe("Landed, not reported");
    expect(notReported("exp")).toBe("Expended, not reported");
    expect(notReported("lost")).toBe("Lost, not reported");
  });

  test("stateWithResult puts the result in lower case, as the phone does", () => {
    expect(stateWithResult("lnd", "hit")).toBe("Landed, hit");
    expect(stateWithResult("lost", "dest")).toBe("Lost, destroyed");
    expect(stateWithResult("exp", "full")).toBe("Expended, done as planned");
    expect(stateWithResult("lnd", "nil")).toBe("Landed, nothing seen");
  });

  test("windowEnded is the hour the window ended, with no date", () => {
    expect(windowEnded(at("2026-10-28T13:47:00+02:00"))).toBe("window ended 1347");
    expect(windowEnded(at("2026-10-27T13:47:00+02:00"))).toBe("window ended 1347");
  });

  test("windowOn is the hours, with the date of its start when that is not today", () => {
    const start = at("2026-10-28T19:55:00+02:00");
    const end = at("2026-10-28T20:10:00+02:00");
    expect(windowOn(start, end, NOW)).toBe("1955 to 2010");
    expect(windowOn(start, end, at("2026-10-29T08:00:00+02:00"))).toBe("28.10. 1955 to 2010");
  });

  test("windowOn gives the end no date, as Clock.windowOn does", () => {
    const start = at("2026-10-28T23:30:00+02:00");
    const end = at("2026-10-29T00:20:00+02:00");
    expect(windowOn(start, end, NOW)).toBe("2330 to 0020");
  });

  test("numbersLine says all three, also at 0", () => {
    expect(numbersLine(3, 2, 1)).toBe("This week: 3 launched, 2 hit, 1 lost");
    expect(numbersLine(0, 0, 0)).toBe("This week: 0 launched, 0 hit, 0 lost");
  });
});

describe("the count words and the card row phrases", () => {
  test("waitingCount and liveCount", () => {
    expect(waitingCount(2)).toBe("2 waiting");
    expect(waitingCount(1)).toBe("1 waiting");
    expect(liveCount(1)).toBe("1 live");
    expect(liveCount(0)).toBe("0 live");
  });

  test("hours never carry a date", () => {
    expect(hours(at("2026-10-27T06:00:00+02:00"), at("2026-10-29T18:00:00+02:00"))).toBe(
      "0600 to 1800",
    );
  });

  test("endedAt is the hour the card ended", () => {
    expect(endedAt(at("2026-10-28T18:18:00+02:00"))).toBe("Ended 1818");
  });

  test("endedOn is the hour the card ended, with its date when that is not today", () => {
    expect(endedOn(at("2026-10-28T18:18:00+02:00"), NOW)).toBe("Ended 1818");
    expect(endedOn(at("2026-10-27T18:18:00+02:00"), NOW)).toBe("Ended 27.10. 1818");
    expect(endedOn(at("2026-10-29T00:05:00+02:00"), NOW)).toBe("Ended 29.10. 0005");
  });

  test("a quota row's parts", () => {
    expect(asks("1J/2")).toBe("asks 1J/2");
    expect(perDay(3)).toBe("3 a day");
    expect(usedToday(1)).toBe("1 used today");
    expect(usedToday(0)).toBe("0 used today");
  });
});

describe("the mission panel's words", () => {
  test("the eight fact labels, in the panel's order", () => {
    expect(Object.values(FACT_LABELS)).toEqual([
      "State",
      "Team",
      "Window",
      "Height",
      "Corridor",
      "Asked by",
      "Result",
      "Comment",
    ]);
  });

  test("a window that starts and ends today is its hours", () => {
    expect(windowSpan(at("2026-10-28T05:03:00+02:00"), at("2026-10-28T07:00:00+02:00"), NOW)).toBe(
      "0503 to 0700",
    );
  });

  test("a window across midnight gives the end of another day its date", () => {
    expect(windowSpan(at("2026-10-28T23:30:00+02:00"), at("2026-10-29T00:30:00+02:00"), NOW)).toBe(
      "2330 to 29.10. 0030",
    );
    expect(windowSpan(at("2026-10-27T23:30:00+02:00"), at("2026-10-28T00:30:00+02:00"), NOW)).toBe(
      "27.10. 2330 to 0030",
    );
  });

  test("a window on another day than today has the date on both ends", () => {
    expect(windowSpan(at("2026-10-27T10:00:00+02:00"), at("2026-10-27T11:00:00+02:00"), NOW)).toBe(
      "27.10. 1000 to 27.10. 1100",
    );
  });

  test("a height is metres", () => {
    expect(metres(120)).toBe("120 m");
    expect(metres(0)).toBe("0 m");
  });

  test("the requester alone, or with the time the request was asked", () => {
    expect(askedByAt("ALPHA-1", undefined, NOW)).toBe("ALPHA-1");
    expect(askedByAt("ALPHA-1", at("2026-10-28T04:51:00+02:00"), NOW)).toBe("ALPHA-1 at 0451");
    expect(askedByAt("ALPHA-1", at("2026-10-27T04:51:00+02:00"), NOW)).toBe(
      "ALPHA-1 at 27.10. 0451",
    );
  });

  test("the history's heading and its three texts", () => {
    expect(HISTORY_HEADING).toBe("History from TAK");
    expect(HISTORY_TEXTS).toEqual({
      reading: "Reading the history",
      failed: "TAK did not answer. The history is not shown.",
      empty: "TAK holds no earlier versions.",
    });
  });

  test("the version count is singular for one", () => {
    expect(versionCount(1)).toBe("1 version");
    expect(versionCount(4)).toBe("4 versions");
    expect(versionCount(50)).toBe("50 versions");
  });

  test("a history line: the time, the word, and who changed it when it says", () => {
    const time = at("2026-10-28T04:58:00+02:00");
    expect(historyLine(time, NOW, "Accepted")).toBe("0458 Accepted");
    expect(historyLine(time, NOW, "Accepted", "CHARLIE-3")).toBe("0458 Accepted by CHARLIE-3");
  });

  test("a history line is the word as it is given, with no result added", () => {
    const time = at("2026-10-28T05:52:00+02:00");
    expect(historyLine(time, NOW, "Done", "CHARLIE-3")).toBe("0552 Done by CHARLIE-3");
    expect(historyLine(time, NOW, "Hit")).toBe("0552 Hit");
  });

  test("a history line of a result: the time, the word, and who reported it when it says", () => {
    const time = at("2026-10-28T05:53:00+02:00");
    expect(historyResultLine(time, NOW, "Destroyed")).toBe("0553 Destroyed");
    expect(historyResultLine(time, NOW, "Destroyed", "DELTA-4")).toBe(
      "0553 Destroyed, reported by DELTA-4",
    );
  });

  test("a history line of a result of another day carries its date", () => {
    expect(historyResultLine(at("2026-10-27T23:58:00+02:00"), NOW, "Hit", "DELTA-4")).toBe(
      "27.10. 2358 Hit, reported by DELTA-4",
    );
  });

  test("a history line of another day carries its date", () => {
    expect(historyLine(at("2026-10-27T23:58:00+02:00"), NOW, "Planned")).toBe(
      "27.10. 2358 Planned",
    );
  });

  test("a panel's title is the mission's name and its target", () => {
    expect(missionTitle("recon", 4, "Truck")).toBe("Recon 4 on Truck");
    expect(missionTitle("strike", 12, "Bunker")).toBe("Strike 12 on Bunker");
  });

  test("a panel's title is the name alone when the row's title already is the name", () => {
    expect(missionTitle("recon", 4, "Recon 4")).toBe("Recon 4");
    expect(missionTitle("other", 7, missionName("other", 7))).toBe("Other 7");
    expect(missionTitle("recon", 4, "Recon 40")).toBe("Recon 4 on Recon 40");
    expect(missionTitle("recon", 4, "Strike 4")).toBe("Recon 4 on Strike 4");
  });
});

describe("the corridor and quota panels' words", () => {
  // The phone's own texts (`strings_pages.xml`): `corridor_for`, `corridor_ended_for`, `quota_page_title`, `asker`,
  // `team`, `requests_a_day`, `valid_from` and `valid_until`.

  test("corridor_for: whom the corridor is for and its hours, plain on the day of now", () => {
    expect(
      corridorFor("2R/1J", at("2026-10-28T06:00:00+02:00"), at("2026-10-28T18:00:00+02:00"), NOW),
    ).toBe("For 2R/1J, 0600 to 1800");
    expect(
      corridorFor(
        "Unit not known",
        at("2026-10-28T00:05:00+02:00"),
        at("2026-10-28T09:07:00+02:00"),
        NOW,
      ),
    ).toBe("For Unit not known, 0005 to 0907");
  });

  test("corridor_for writes each time with its date when it is not on the day of now", () => {
    const from = (start: string, end: string) => corridorFor("2R/1J", at(start), at(end), NOW);
    expect(from("2026-10-27T06:00:00+02:00", "2026-10-29T18:00:00+02:00")).toBe(
      "For 2R/1J, 27.10. 0600 to 29.10. 1800",
    );
    expect(from("2026-10-28T06:00:00+02:00", "2026-10-29T18:00:00+02:00")).toBe(
      "For 2R/1J, 0600 to 29.10. 1800",
    );
    expect(from("2026-10-27T06:00:00+02:00", "2026-10-28T18:00:00+02:00")).toBe(
      "For 2R/1J, 27.10. 0600 to 1800",
    );
    expect(from("2026-10-29T06:00:00+02:00", "2026-10-30T18:00:00+02:00")).toBe(
      "For 2R/1J, 29.10. 0600 to 30.10. 1800",
    );
  });

  test("corridor_ended_for: whom the corridor was for and when it ended, with its date on another day", () => {
    expect(corridorEndedFor("2R/1J", at("2026-10-28T01:47:00+02:00"), NOW)).toBe(
      "For 2R/1J, ended 0147",
    );
    expect(corridorEndedFor("2R/1J", at("2026-10-27T23:59:00+02:00"), NOW)).toBe(
      "For 2R/1J, ended 27.10. 2359",
    );
  });

  test("quota_page_title: the holder and the team's unit", () => {
    expect(quotaPageTitle("KILO-4", "2R/1J")).toBe("Quota KILO-4 on 2R/1J");
    expect(quotaPageTitle("2J", "Unit not known")).toBe("Quota 2J on Unit not known");
  });

  test("the quota panel's five labels are asker, team, requests_a_day, valid_from and valid_until", () => {
    expect(QUOTA_FACT_LABELS).toEqual({
      asker: "Who may ask",
      team: "Team that flies",
      perDay: "Requests a day",
      validFrom: "Valid from",
      validUntil: "Valid until",
    });
    expect(Object.values(QUOTA_FACT_LABELS)).toEqual([
      "Who may ask",
      "Team that flies",
      "Requests a day",
      "Valid from",
      "Valid until",
    ]);
  });

  test("a corridor's history words: the name, the unit, the hours and who wrote it", () => {
    expect(corridorWords("Lehto", "2R/1J", "0600 to 1800", "HQ-1")).toBe(
      "Lehto, 2R/1J, 0600 to 1800 by HQ-1",
    );
    expect(corridorWords("Lehto", "2R/1J", endedAt(at("2026-10-28T09:00:00+02:00")), "HQ-1")).toBe(
      "Lehto, 2R/1J, Ended 0900 by HQ-1",
    );
  });

  test("a quota's history words: the number a day, the hours and who wrote it", () => {
    expect(quotaWords(3, "0600 to 1800", "HQ-1")).toBe("3 a day, 0600 to 1800 by HQ-1");
    expect(quotaWords(1, "Ended 0900", "HQ-2")).toBe("1 a day, Ended 0900 by HQ-2");
  });

  test("a card's history line is the time, then the words", () => {
    const words = "3 a day, 0600 to 1800 by HQ-1";
    expect(cardLine(at("2026-10-28T06:12:00+02:00"), NOW, words)).toBe(`0612 ${words}`);
  });

  test("a card's history line of another day carries its date", () => {
    expect(cardLine(at("2026-10-27T23:58:00+02:00"), NOW, "3 a day")).toBe("27.10. 2358 3 a day");
  });
});
