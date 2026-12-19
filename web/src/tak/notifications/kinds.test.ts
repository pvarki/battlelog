import { expect, test } from "vitest";
import { DEFAULT_NOTICE_KINDS, readNoticeKinds } from "./kinds.ts";

test("stored kind choices lay over the defaults; bad ones read as the default", () => {
  expect(readNoticeKinds(null)).toEqual(DEFAULT_NOTICE_KINDS);
  expect(readNoticeKinds("not json")).toEqual(DEFAULT_NOTICE_KINDS);
  expect(readNoticeKinds("[]")).toEqual(DEFAULT_NOTICE_KINDS);
  const kinds = readNoticeKinds(
    JSON.stringify({ feed: { shown: false, sound: true }, direct: { sound: "yes" } }),
  );
  expect(kinds.feed).toEqual({ shown: false, sound: true });
  expect(kinds.direct).toEqual(DEFAULT_NOTICE_KINDS.direct);
  expect(kinds.geofence).toEqual(DEFAULT_NOTICE_KINDS.geofence);
});
