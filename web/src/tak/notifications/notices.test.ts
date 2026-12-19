// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, toChange } from "../cot.ts";
import type { MissionChange } from "../missions/changes.ts";
import {
  addNotices,
  chipKey,
  clearHandled,
  describeBurst,
  destsOf,
  directNoticeOf,
  inChip,
  inviteNoticeOf,
  isUnreadNotice,
  markRead,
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
  expect(noticeOf(add(), "BattleLog-me")).toMatchObject({
    id: "feed:RECON:m1",
    feed: "RECON",
    uid: "m1",
    name: "Obs 1",
    time: 1000,
  });
  expect(noticeOf(add({ creatorUid: "BattleLog-me" }), "BattleLog-me")).toBeUndefined();
  expect(noticeOf(add({ type: "REMOVE_CONTENT" }), "BattleLog-me")).toBeUndefined();
  expect(noticeOf(add({ uid: undefined }), "BattleLog-me")).toBeUndefined();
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

const self = { uid: "BattleLog-KOTKA-1", callsign: "KOTKA-1-BL" };

const sent = (detail: string, type = "a-u-G"): CotEvent => ({
  uid: "m-unk-1",
  type,
  how: "h-g-i-g-o",
  time: 5000,
  start: 5000,
  stale: Date.now() + 60_000,
  lat: 61,
  lon: 24.4,
  hae: 0,
  ce: 9,
  le: 9,
  detail: `<contact callsign="Tuntematon ajoneuvo"/><link uid="ANDROID-kettu2" relation="p-p" type="a-f-G-U-C" parent_callsign="KETTU-2"/>${detail}`,
});

const directOf = (event: CotEvent) => {
  const change = toChange(event);
  return change?.kind === "upsert" ? directNoticeOf(event, change.item, self) : undefined;
};

test("an item addressed to this browser is sent to me, by the sender's callsign", () => {
  const event = sent('<marti><dest callsign="KARHU-HQ"/><dest callsign="KOTKA-1-BL"/></marti>');
  expect(destsOf(event)).toEqual({ callsigns: ["KARHU-HQ", "KOTKA-1-BL"], uids: [] });
  expect(directOf(event)).toMatchObject({
    id: "direct:m-unk-1",
    source: "direct",
    uid: "m-unk-1",
    name: "Tuntematon ajoneuvo",
    by: "KETTU-2",
    time: 5000,
  });
  expect(directOf(sent('<marti><dest uid="BattleLog-KOTKA-1"/></marti>'))).toBeDefined();
});

test("broadcasts, others' sends and chat are not sent to me", () => {
  expect(directOf(sent(""))).toBeUndefined();
  expect(directOf(sent('<marti><dest callsign="KARHU-HQ"/></marti>'))).toBeUndefined();
  expect(directOf(sent('<marti><dest mission="RECON"/></marti>'))).toBeUndefined();
  expect(directOf(sent('<marti><dest callsign="KOTKA-1-BL"/></marti>', "b-t-f"))).toBeUndefined();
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
  const direct = { ...recon, id: "direct:x", source: "direct" as const, feed: undefined };
  const invite = inviteNoticeOf("KOMENTO", 1);
  const notices = setHandled([recon, huolto, direct, invite], huolto.id, true);
  const chips = noticeChips(notices);
  expect(chips.map((c) => [chipKey(c.chip), c.count])).toEqual([
    ["all", 3],
    ["direct", 1],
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
  const direct = { id: "d", source: "direct" as const, name: "BTR", by: "KETTU-2", time: 1 };
  expect(describeBurst([direct]).title).toBe("KETTU-2 sent you BTR");
  const recon = noticeOf(add(), undefined)!;
  const recon2 = noticeOf(add({ uid: "m2" }), undefined)!;
  expect(describeBurst([recon])).toEqual({ title: "RECON", message: "New: Obs 1" });
  expect(describeBurst([direct, recon, recon2, inviteNoticeOf("X")])).toEqual({
    title: "4 updates",
    message: "1 sent to you, 2 new in RECON, 1 invitation",
  });
});
