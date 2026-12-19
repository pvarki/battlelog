import { expect, test } from "vitest";
import type { Notice } from "../notifications/notices.ts";
import {
  asHashtags,
  expirationOf,
  feedSections,
  notifiesByDefault,
  readFeedNotify,
  splitFiles,
  unreadByFeed,
  unreadIn,
} from "./dashboard.ts";
import type { Mission, MissionFile } from "./missions.ts";

const mission = (name: string, changedAt: number, extra: Partial<Mission> = {}): Mission => ({
  name,
  createTime: 0,
  keywords: [],
  passwordProtected: false,
  inviteOnly: false,
  itemUids: [],
  files: [],
  changedAt,
  version: "",
  mapLayers: [],
  ...extra,
});

test("feeds I'm subscribed to come first, each section newest first, filtered by the search", () => {
  const missions = [
    mission("HUOLTO", 1),
    mission("RECON 19.12", 3),
    mission("PLAN", 2, { keywords: ["#frago3"] }),
    mission("KOMENTO", 4),
  ];
  const subs = new Map([
    ["RECON 19.12", { token: "t" }],
    ["PLAN", { token: "t" }],
    ["KOMENTO", null],
  ]);
  const names = (ms: Mission[]) => ms.map((m) => m.name);
  const all = feedSections(missions, subs, "");
  expect(names(all.subscribed)).toEqual(["RECON 19.12", "PLAN"]);
  expect(names(all.available)).toEqual(["KOMENTO", "HUOLTO"]);
  expect(names(feedSections(missions, subs, " frago").subscribed)).toEqual(["PLAN"]);
  expect(names(feedSections(missions, subs, "huol").available)).toEqual(["HUOLTO"]);
});

test("photos are the feed's image files; the tiles count the rest as files", () => {
  const file = (name: string): MissionFile => ({
    uid: name,
    name,
    hash: name,
    size: 1,
    keywords: [],
    time: 0,
  });
  const { photos, others } = splitFiles([file("IMG_2231.JPG"), file("käsky.pdf"), file("a.heic")]);
  expect(photos.map((f) => f.name)).toEqual(["IMG_2231.JPG", "a.heic"]);
  expect(others.map((f) => f.name)).toEqual(["käsky.pdf"]);
});

test("unread feed notices are counted per feed and listed newest first", () => {
  const notice = (id: string, feed: string, time: number, extra: Partial<Notice> = {}): Notice => ({
    id,
    source: "feed",
    feed,
    name: id,
    time,
    ...extra,
  });
  const notices = [
    notice("a", "RECON", 1),
    notice("b", "RECON", 3),
    notice("c", "RECON", 2, { read: true }),
    notice("d", "PLAN", 1),
    { ...notice("e", "", 1), source: "received" as const, feed: undefined },
  ];
  expect([...unreadByFeed(notices)]).toEqual([
    ["RECON", 2],
    ["PLAN", 1],
  ]);
  expect(unreadIn(notices, "RECON").map((n) => n.id)).toEqual(["b", "a"]);
});

test("RECON and PLAN feeds notify unless turned off; others only when turned on", () => {
  expect(notifiesByDefault("RECON 19.12")).toBe(true);
  expect(notifiesByDefault("recon_2012")).toBe(true);
  expect(notifiesByDefault("PLAN")).toBe(true);
  expect(notifiesByDefault("PLANNING")).toBe(false);
  expect(notifiesByDefault("HUOLTO")).toBe(false);
  const stored = JSON.stringify({ RECON: false, HUOLTO: true });
  expect(readFeedNotify(stored, "RECON")).toBe(false);
  expect(readFeedNotify(stored, "HUOLTO")).toBe(true);
  expect(readFeedNotify(stored, "PLAN")).toBe(true);
  expect(readFeedNotify("[1]", "PLAN")).toBe(true);
});

test("a lifetime in days is TAK's expiration in epoch seconds; none keeps the feed", () => {
  expect(expirationOf("30", 1_000_000_000_500)).toBe(1_000_000_000 + 30 * 86_400);
  expect(expirationOf("", 0)).toBeUndefined();
});

test("hashtags are one word each, with their #, without duplicates", () => {
  expect(asHashtags(["recon 2012", "#recon_2012", " ", "#BLUFOR"])).toEqual([
    "#recon_2012",
    "#BLUFOR",
  ]);
});
