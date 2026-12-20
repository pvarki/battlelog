import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import type { MissionChange } from "../missions/changes.ts";
import {
  addNotices,
  chipKey,
  clearHandled,
  describeBurst,
  inChip,
  inviteNoticeOf,
  isUnreadNotice,
  markRead,
  newItemNoticeOf,
  newNotices,
  noticeChips,
  noticeOf,
  packageNoticeOf,
  setHandled,
  stepNotice,
} from "./notices.ts";

const add = (over: Partial<MissionChange> = {}): MissionChange => ({
  mission: "RECON",
  type: "ADD_CONTENT",
  uid: "m1",
  callsign: "Obs 1",
  itemType: "a-h-G",
  creatorUid: "ANDROID-1",
  time: 1000,
  ...over,
});

test("only someone else's additions become notices", () => {
  expect(noticeOf(add(), "BattleOps-me")).toMatchObject({
    id: "feed:RECON:m1",
    feed: "RECON",
    uid: "m1",
    name: "Obs 1",
    time: 1000,
  });
  expect(noticeOf(add({ creatorUid: "BattleOps-me" }), "BattleOps-me")).toBeUndefined();
  expect(noticeOf(add({ type: "REMOVE_CONTENT" }), "BattleOps-me")).toBeUndefined();
  expect(noticeOf(add({ uid: undefined }), "BattleOps-me")).toBeUndefined();
});

test("a file is named by its file name and keyed by its hash", () => {
  const file = noticeOf(
    add({ uid: undefined, callsign: undefined, hash: "h", fileName: "a.jpg" }),
    undefined,
  );
  expect(file).toMatchObject({ id: "feed:RECON:h", name: "a.jpg", hash: "h" });
});

test("a changed item comes back to the top unread", () => {
  const first = noticeOf(add(), undefined)!;
  const other = noticeOf(add({ uid: "m2", time: 2000 }), undefined)!;
  let notices = addNotices([], [first, other]);
  notices = setHandled(notices, first.id, true, 5000);
  expect(notices.find((n) => n.id === first.id)).toMatchObject({ read: true, handled: 5000 });
  notices = addNotices(notices, [noticeOf(add({ time: 3000 }), undefined)!], 6000);
  expect(notices.map((n) => n.id)).toEqual([first.id, other.id]);
  expect(isUnreadNotice(notices[0]!)).toBe(true);
});

test("read, handled and cleared", () => {
  const a = noticeOf(add(), undefined)!;
  const b = noticeOf(add({ uid: "m2" }), undefined)!;
  let notices = markRead(addNotices([], [a, b]), (n) => n.uid === "m1");
  expect(notices.filter(isUnreadNotice).map((n) => n.uid)).toEqual(["m2"]);
  notices = setHandled(notices, b.id, true);
  notices = setHandled(notices, b.id, false);
  expect(notices.find((n) => n.id === b.id)).toEqual({ ...b, read: true });
  notices = clearHandled(setHandled(notices, a.id, true));
  expect(notices.map((n) => n.id)).toEqual([b.id]);
});

test("handled notices are dropped after eight days", () => {
  const a = noticeOf(add(), undefined)!;
  const handled = setHandled([a], a.id, true, 0);
  expect(addNotices(handled, [], 7 * 86_400_000)).toHaveLength(1);
  expect(addNotices(handled, [], 9 * 86_400_000)).toHaveLength(0);
});

test("an unattributed addition counts before the own uid is known", () => {
  expect(noticeOf(add({ creatorUid: undefined }), undefined)).toBeDefined();
});

test("a repeated or older delivery keeps the review state", () => {
  const a = noticeOf(add({ time: 2000 }), undefined)!;
  const handled = setHandled(addNotices([], [a, a]), a.id, true, 3000);
  expect(handled).toHaveLength(1);
  const again = addNotices(handled, [a, noticeOf(add({ time: 1000 }), undefined)!], 4000);
  expect(again[0]).toMatchObject({ handled: 3000 });
});

const item = (over: Partial<TakItem> = {}): TakItem => ({
  uid: "m-unk-1",
  type: "a-u-G",
  time: 5000,
  stale: 9000,
  geometry: { type: "Point", coordinates: [24.4, 61] },
  callsign: "Tuntematon ajoneuvo",
  creator: "KETTU-2",
  event: {
    uid: "m-unk-1",
    type: "a-u-G",
    how: "h-g-i-g-o",
    time: 5000,
    start: 5000,
    stale: 9000,
    lat: 61,
    lon: 24.4,
    hae: 0,
    ce: 9,
    le: 9,
    detail: "",
  },
  ...over,
});

test("a map item someone else made is news the first time its uid arrives", () => {
  expect(newItemNoticeOf(item(), "a-u-G", false, "KOTKA-1-BO")).toEqual({
    id: "received:m-unk-1",
    source: "received",
    uid: "m-unk-1",
    name: "Tuntematon ajoneuvo",
    itemType: "a-u-G",
    by: "KETTU-2",
    time: 5000,
  });
  expect(newItemNoticeOf(item(), "a-u-G", true, "KOTKA-1-BO")).toBeUndefined();
});

test("a new item that is also feed content is listed once, as the feed's", () => {
  const received = newItemNoticeOf(item({ uid: "m1" }), "a-u-G", false, undefined)!;
  const feed = noticeOf(add(), undefined)!;
  expect(addNotices([received], [feed]).map((n) => n.id)).toEqual([feed.id]);
  expect(addNotices([feed], [received]).map((n) => n.id)).toEqual([feed.id]);
});

test("TAK users, own items, emergencies and non-items are not new map items", () => {
  expect(newItemNoticeOf(item({ team: "Cyan" }), "a-f-G-U-C", false, undefined)).toBeUndefined();
  expect(
    newItemNoticeOf(item({ creator: "KOTKA-1-BO" }), "a-u-G", false, "KOTKA-1-BO"),
  ).toBeUndefined();
  for (const type of ["b-a-o-tbl", "b-t-f", "t-x-m-c", "b-f-t-r"])
    expect(newItemNoticeOf(item({ type }), type, false, undefined)).toBeUndefined();
});

test("a received package is one notice per hash", () => {
  const share = {
    id: "fs-1",
    hash: "a".repeat(64),
    name: "Kuvat_silta",
    size: 1_200_000,
    senderUrl: "https://tak/Marti/sync/content",
    senderCallsign: "SUSI-1",
    time: 10,
  };
  expect(packageNoticeOf(share)).toMatchObject({
    id: `package:${"a".repeat(64)}`,
    source: "package",
    by: "SUSI-1",
    size: 1_200_000,
  });
  expect(packageNoticeOf({ ...share, id: "fs-2", time: 20 }).id).toBe(packageNoticeOf(share).id);
});

test("only what is unknown or newer is news", () => {
  const a = noticeOf(add({ time: 2000 }), undefined)!;
  const b = inviteNoticeOf("HUOLTO", 3000);
  expect(newNotices([a], [a, b])).toEqual([b]);
  expect(newNotices([a], [{ ...a, time: 2500 }])).toHaveLength(1);
});

test("chips: all, to me, one per feed, then the other kinds, counting what is left to handle", () => {
  const recon = noticeOf(add(), undefined)!;
  const huolto = noticeOf(add({ mission: "HUOLTO", uid: "m9" }), undefined)!;
  const received = { ...recon, id: "received:x", source: "received" as const, feed: undefined };
  const invite = inviteNoticeOf("KOMENTO", 1);
  const notices = setHandled([recon, huolto, received, invite], huolto.id, true);
  const chips = noticeChips(notices);
  expect(chips.map((c) => [chipKey(c.chip), c.count])).toEqual([
    ["all", 3],
    ["received", 1],
    ["feed:HUOLTO", 0],
    ["feed:RECON", 1],
    ["invite", 1],
  ]);
  expect(notices.filter((n) => inChip({ kind: "feed", feed: "RECON" }, n))).toEqual([recon]);
});

test("J and K step through the list and stop at its ends", () => {
  const list = ["a", "b", "c"].map((id) => inviteNoticeOf(id));
  expect(stepNotice(list, undefined, 1)?.id).toBe("invite:a");
  expect(stepNotice(list, undefined, -1)?.id).toBe("invite:c");
  expect(stepNotice(list, "invite:a", 1)?.id).toBe("invite:b");
  expect(stepNotice(list, "invite:c", 1)?.id).toBe("invite:c");
  expect(stepNotice(list, "invite:a", -1)?.id).toBe("invite:a");
  expect(stepNotice([], undefined, 1)).toBeUndefined();
});

test("a toast tells one notice in full and counts a burst by kind", () => {
  const received = { id: "d", source: "received" as const, name: "BTR", by: "KETTU-2", time: 1 };
  expect(describeBurst([received])).toEqual({ title: "New: BTR", message: "From KETTU-2" });
  const recon = noticeOf(add(), undefined)!;
  const recon2 = noticeOf(add({ uid: "m2" }), undefined)!;
  expect(describeBurst([recon])).toEqual({ title: "RECON", message: "New: Obs 1" });
  expect(describeBurst([received, recon, recon2, inviteNoticeOf("X")])).toEqual({
    title: "4 updates",
    message: "1 new on the map, 2 new in RECON, 1 invitation",
  });
});
