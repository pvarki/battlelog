import { expect, test } from "vitest";
import type { CotEvent } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";
import { addToFeeds, feedsHolding, replaceCorridor, sendCorridor } from "./send.ts";

const event = (uid: string): CotEvent => ({
  uid,
  type: "u-d-r",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat: 60,
  lon: 22,
  hae: 0,
  ce: 0,
  le: 0,
  detail: "",
});

/** A fake TAK: records what it was asked, confirms what `confirm` allows, fails the feeds in `bad`. */
const fakeIo = ({
  confirm = () => true,
  bad = [],
}: { confirm?: (uid: string) => boolean; bad?: string[] } = {}) => {
  const calls: string[] = [];
  return {
    calls,
    publish: async (e: CotEvent) => {
      calls.push(`publish ${e.uid}`);
      return confirm(e.uid);
    },
    addItem: async (feed: string, uid: string) => {
      calls.push(`add ${uid} to ${feed}`);
      if (bad.includes(feed)) throw new Error("refused");
    },
  };
};

test("a confirmed corridor is stored and added to every feed", async () => {
  const io = fakeIo();
  expect(await sendCorridor(event("c"), ["a", "b"], io)).toEqual({
    stored: true,
    missingFeeds: [],
  });
  expect(io.calls).toEqual(["publish c", "add c to a", "add c to b"]);
});

test("an unconfirmed corridor is added to no feed", async () => {
  const io = fakeIo({ confirm: () => false });
  expect(await sendCorridor(event("c"), ["a"], io)).toEqual({ stored: false, missingFeeds: [] });
  expect(io.calls).toEqual(["publish c"]);
});

test("a publish that rejects counts as not stored", async () => {
  const io = {
    ...fakeIo(),
    publish: async () => {
      throw new Error("down");
    },
  };
  expect(await sendCorridor(event("c"), ["a"], io)).toEqual({ stored: false, missingFeeds: [] });
});

test("a failing feed is named while the others are still tried", async () => {
  const io = fakeIo({ bad: ["a"] });
  expect(await addToFeeds("c", ["a", "b"], io)).toEqual(["a"]);
  expect(io.calls).toEqual(["add c to a", "add c to b"]);
  expect(await sendCorridor(event("c"), ["a", "b"], fakeIo({ bad: ["a"] }))).toEqual({
    stored: true,
    missingFeeds: ["a"],
  });
});

test("replacing ends the old corridor first, then sends the new one to the feeds", async () => {
  const io = fakeIo();
  expect(await replaceCorridor(event("old"), event("new"), ["a"], io)).toEqual({
    stored: true,
    missingFeeds: [],
    endedOld: true,
  });
  expect(io.calls).toEqual(["publish old", "publish new", "add new to a"]);
});

test("replacing never sends the new corridor when the end is not confirmed", async () => {
  const io = fakeIo({ confirm: (uid) => uid !== "old" });
  expect(await replaceCorridor(event("old"), event("new"), ["a"], io)).toEqual({
    stored: false,
    missingFeeds: [],
    endedOld: false,
  });
  expect(io.calls).toEqual(["publish old"]);
});

test("a new corridor that fails leaves the old one ended and reports it", async () => {
  const io = fakeIo({ confirm: (uid) => uid !== "new" });
  expect(await replaceCorridor(event("old"), event("new"), ["a"], io)).toEqual({
    stored: false,
    missingFeeds: [],
    endedOld: true,
  });
  expect(io.calls).toEqual(["publish old", "publish new"]);
});

test("feedsHolding names the missions whose content includes the uid", () => {
  const mission = (name: string, itemUids: string[]) => ({ name, itemUids }) as Mission;
  expect(feedsHolding([mission("a", ["x", "c"]), mission("b", ["x"])], "c")).toEqual(["a"]);
});
