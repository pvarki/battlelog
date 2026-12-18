import { expect, test } from "vitest";
import type { MissionChange } from "../missions/changes.ts";
import {
  addNotices,
  clearHandled,
  isUnreadNotice,
  markRead,
  noticeOf,
  setHandled,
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
