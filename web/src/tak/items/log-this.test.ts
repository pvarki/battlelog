import { describe, expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import { chatRoomFor, chatText, formatDiaryNumber, prefill, reportText } from "./log-this.ts";

const user = (uid: string, team: string, role: string) =>
  ({
    uid,
    type: "a-f-G-U-C",
    time: 0,
    stale: 0,
    geometry: { type: "Point", coordinates: [24, 60] },
    callsign: uid.toUpperCase(),
    team,
    role,
  }) as TakItem;

describe("prefill", () => {
  test("an observation takes the item's place, time and remarks", () => {
    expect(
      prefill("observation", { location: "35V LH 1 2", time: "19.12. 14:06", remarks: " halted " }),
    ).toEqual({ location: "35V LH 1 2", time: "19.12. 14:06", activity: "halted" });
  });

  test("blank remarks fill nothing", () => {
    expect(prefill("free", { time: "t", remarks: "  " })).toEqual({});
    expect(prefill("situation", { time: "t" })).toEqual({});
  });
});

describe("reportText", () => {
  test("lists the filled fields in template order", () => {
    expect(reportText("observation", { equipment: "BTR-80", size: "1 vehicle", unit: " " })).toBe(
      "Size: 1 vehicle\nEquipment: BTR-80",
    );
  });

  test("free text is the text as written", () => {
    expect(reportText("free", { text: " Bridge is down \n" })).toBe("Bridge is down");
  });
});

describe("chatText", () => {
  test("an immediate report is flagged and numbered", () => {
    expect(chatText({ header: "BTR-80", text: "Size: 1", diaryNumber: 147, immediate: true })).toBe(
      "IMMEDIATE REPORT #0147: BTR-80\nSize: 1",
    );
  });

  test("without a diary entry there is no number", () => {
    expect(chatText({ header: "BTR-80", text: "", diaryNumber: null, immediate: false })).toBe(
      "Report: BTR-80",
    );
  });

  test("numbers keep growing past four digits", () => {
    expect(formatDiaryNumber(12345)).toBe("#12345");
  });
});

describe("chatRoomFor", () => {
  const items = [
    user("hq1", "Cyan", "HQ"),
    user("me", "Cyan", "HQ"),
    user("tl", "Cyan", "Team Lead"),
    user("red", "Red", "Team Member"),
    { ...user("marker", "", ""), team: undefined },
  ];
  const ctx = { items, team: "Cyan", selfUid: "me" };

  test("HQ is ATAK's role group, without me", () => {
    expect(chatRoomFor("hq", ctx)).toEqual({
      kind: "group",
      id: "HQ",
      name: "HQ",
      members: [{ uid: "hq1", callsign: "HQ1" }],
    });
  });

  test("my team is the team room with its members now", () => {
    expect(chatRoomFor("team", ctx)?.members.map((m) => m.uid)).toEqual(["hq1", "tl"]);
  });

  test("no one with the role means no room", () => {
    expect(chatRoomFor("hq", { ...ctx, items: items.slice(2) })).toBeUndefined();
    expect(chatRoomFor("all", ctx)?.kind).toBe("all");
  });
});
