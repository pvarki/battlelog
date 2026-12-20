import { describe, expect, test } from "vitest";
import type { Mission } from "../../tak/missions/missions.ts";
import type { MissionContents, MissionsState } from "../../tak/missions/store.ts";
import {
  deskLink,
  type FeedItems,
  feedItems,
  FEEDS,
  type FeedState,
  findFeed,
  firstReadPending,
  NO_ITEMS,
  wantedFeeds,
} from "./link.ts";

type TakItem = Extract<MissionContents, { kind: "loaded" }>["items"][number];

const mission = (name: string) => ({ name }) as Mission;
const items = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ uid: `item-${i}` }) as TakItem);
const loaded = (count: number): MissionContents => ({
  kind: "loaded",
  version: "1",
  items: items(count),
});

const state = (
  names: string[] | null,
  contents: Record<string, MissionContents> = {},
  listFailed = false,
): MissionsState => ({
  missions: names ? names.map(mission) : null,
  listFailed,
  contents: new Map(Object.entries(contents)),
  invitations: [],
});

describe("no list yet", () => {
  test("is listing", () => {
    expect(deskLink(state(null))).toEqual({ kind: "listing" });
  });

  test("is unreachable once the ask failed", () => {
    expect(deskLink(state(null, {}, true))).toEqual({ kind: "unreachable" });
  });
});

describe("missing feeds", () => {
  test("one missing feed is named", () => {
    expect(deskLink(state(["FIRES", "OTHER"]))).toEqual({ kind: "no-feeds", missing: ["UAV"] });
    expect(deskLink(state(["UAV"]))).toEqual({ kind: "no-feeds", missing: ["FIRES"] });
  });

  test("both missing are named in feed order", () => {
    expect(deskLink(state([]))).toEqual({ kind: "no-feeds", missing: [...FEEDS] });
    expect(deskLink(state(["OTHER", "FIRES2"]))).toEqual({
      kind: "no-feeds",
      missing: ["UAV", "FIRES"],
    });
  });

  test("a name matches exactly or in case alone, nothing looser", () => {
    expect(deskLink(state(["UAV ", "FIRES"]))).toEqual({ kind: "no-feeds", missing: ["UAV"] });
    expect(deskLink(state(["UA V", "FIRES"]))).toEqual({ kind: "no-feeds", missing: ["UAV"] });
    expect(deskLink(state(["UAV2", "FIRES"]))).toEqual({ kind: "no-feeds", missing: ["UAV"] });
  });

  test("a missing feed is reported by its wanted name, not a listed one", () => {
    expect(deskLink(state(["uav"]))).toEqual({ kind: "no-feeds", missing: ["FIRES"] });
    expect(deskLink(state(["fires", "other"]))).toEqual({ kind: "no-feeds", missing: ["UAV"] });
    expect(deskLink(state(["other"]))).toEqual({ kind: "no-feeds", missing: ["UAV", "FIRES"] });
  });

  test("two case twins and no exact name are no feed", () => {
    expect(deskLink(state(["uav", "Uav", "FIRES"]))).toEqual({
      kind: "no-feeds",
      missing: ["UAV"],
    });
  });

  test("a failed ask after a list arrived still reports what that list lacks", () => {
    expect(deskLink(state(["UAV"], {}, true))).toEqual({ kind: "no-feeds", missing: ["FIRES"] });
  });
});

describe("both feeds listed", () => {
  const ready = (contents: Record<string, MissionContents>, listFailed = false) =>
    deskLink(state(["OTHER", "FIRES", "UAV"], contents, listFailed));

  test("a feed with no entry in contents is reading", () => {
    expect(ready({})).toEqual({
      kind: "ready",
      stale: false,
      feeds: [
        { name: "UAV", state: "reading" },
        { name: "FIRES", state: "reading" },
      ],
    });
  });

  test("a feed still loading is reading", () => {
    expect(ready({ UAV: { kind: "loading" }, FIRES: { kind: "loading" } })).toMatchObject({
      feeds: [
        { name: "UAV", state: "reading" },
        { name: "FIRES", state: "reading" },
      ],
    });
  });

  test("a loaded feed is loaded", () => {
    expect(ready({ UAV: loaded(12), FIRES: loaded(1) })).toEqual({
      kind: "ready",
      stale: false,
      feeds: [
        { name: "UAV", state: "loaded" },
        { name: "FIRES", state: "loaded" },
      ],
    });
  });

  test("no-access and failed keep their names", () => {
    expect(ready({ UAV: { kind: "no-access" }, FIRES: { kind: "failed" } })).toMatchObject({
      feeds: [
        { name: "UAV", state: "no-access" },
        { name: "FIRES", state: "failed" },
      ],
    });
  });

  test("each feed has its own state", () => {
    expect(ready({ UAV: loaded(3) })).toMatchObject({
      feeds: [
        { name: "UAV", state: "loaded" },
        { name: "FIRES", state: "reading" },
      ],
    });
  });

  test("other missions' contents are ignored", () => {
    expect(ready({ OTHER: loaded(9) })).toMatchObject({
      feeds: [
        { name: "UAV", state: "reading" },
        { name: "FIRES", state: "reading" },
      ],
    });
  });

  test("lower-case feeds are found, named as listed, and read by that name", () => {
    expect(deskLink(state(["fires", "uav"], { uav: loaded(4), fires: loaded(1) }))).toEqual({
      kind: "ready",
      stale: false,
      feeds: [
        { name: "uav", state: "loaded" },
        { name: "fires", state: "loaded" },
      ],
    });
  });

  test("contents under the wanted name are not those of a lower-case feed", () => {
    expect(deskLink(state(["uav", "fires"], { UAV: loaded(4), FIRES: loaded(1) }))).toMatchObject({
      feeds: [
        { name: "uav", state: "reading" },
        { name: "fires", state: "reading" },
      ],
    });
  });

  test("an exact name wins over a lower-case twin, whichever is listed first", () => {
    const both = { UAV: loaded(2), uav: loaded(7), FIRES: loaded(1) };
    for (const names of [
      ["uav", "UAV", "FIRES"],
      ["UAV", "uav", "FIRES"],
    ]) {
      expect(deskLink(state(names, both))).toMatchObject({
        feeds: [
          { name: "UAV", state: "loaded" },
          { name: "FIRES", state: "loaded" },
        ],
      });
    }
  });

  test("a feed listed twice under one name is one feed", () => {
    expect(deskLink(state(["uav", "uav", "fires"]))).toMatchObject({
      kind: "ready",
      feeds: [{ name: "uav" }, { name: "fires" }],
    });
  });

  test("a feed in another case is found per feed", () => {
    expect(deskLink(state(["Uav", "FIRES"], { Uav: loaded(3) }))).toMatchObject({
      kind: "ready",
      feeds: [
        { name: "Uav", state: "loaded" },
        { name: "FIRES", state: "reading" },
      ],
    });
  });

  test("a list that was asked for again and failed is stale, with what was read", () => {
    expect(ready({ UAV: loaded(2), FIRES: loaded(5) }, true)).toEqual({
      kind: "ready",
      stale: true,
      feeds: [
        { name: "UAV", state: "loaded" },
        { name: "FIRES", state: "loaded" },
      ],
    });
  });

  test("a list that did not fail is not stale", () => {
    expect(ready({ UAV: loaded(2), FIRES: loaded(5) }, false)).toMatchObject({ stale: false });
  });
});

describe("findFeed", () => {
  const listed = (...names: string[]) => names.map(mission);

  test("is the exact name", () => {
    expect(findFeed(listed("OTHER", "UAV"), "UAV")).toBe("UAV");
  });

  test("is the listed name when only the lower case matches", () => {
    expect(findFeed(listed("uav"), "UAV")).toBe("uav");
    expect(findFeed(listed("Fires"), "FIRES")).toBe("Fires");
  });

  test("is the one case twin", () => {
    expect(findFeed(listed("OTHER", "Uav"), "UAV")).toBe("Uav");
    expect(findFeed(listed("työ"), "TYÖ")).toBe("työ");
  });

  test("prefers the exact name over a case twin, in either list order", () => {
    expect(findFeed(listed("uav", "UAV"), "UAV")).toBe("UAV");
    expect(findFeed(listed("UAV", "uav"), "UAV")).toBe("UAV");
    expect(findFeed(listed("uav", "Uav", "UAV"), "UAV")).toBe("UAV");
  });

  test("is undefined for two case twins and no exact name", () => {
    expect(findFeed(listed("uav", "Uav"), "UAV")).toBeUndefined();
    expect(findFeed(listed("Uav", "uav"), "UAV")).toBeUndefined();
  });

  test("is the name that a list holds twice", () => {
    expect(findFeed(listed("uav", "uav"), "UAV")).toBe("uav");
  });

  test("is undefined for a look-alike that only one fold matches", () => {
    // U+212A KELVIN SIGN lower-cases to k; U+017F long s and U+0131 dotless i upper-case to S and I.
    expect(findFeed(listed("TAS\u212A"), "TASK")).toBeUndefined();
    expect(findFeed(listed("fire\u017F"), "FIRES")).toBeUndefined();
    expect(findFeed(listed("f\u0131res"), "FIRES")).toBeUndefined();
    expect(findFeed(listed("F\u0130RES"), "fires")).toBeUndefined();
  });

  test("is undefined when nothing matches", () => {
    expect(findFeed(listed("UAV2", " uav"), "UAV")).toBeUndefined();
    expect(findFeed([], "UAV")).toBeUndefined();
  });
});

describe("wantedFeeds", () => {
  test("is the exact names until a list has arrived", () => {
    expect(wantedFeeds(state(null))).toEqual(["UAV", "FIRES"]);
    expect(wantedFeeds(state(null, {}, true))).toEqual(["UAV", "FIRES"]);
  });

  test("names the feeds the list has, in feed order, as listed", () => {
    expect(wantedFeeds(state(["OTHER", "fires", "UAV"]))).toEqual(["UAV", "fires"]);
    expect(wantedFeeds(state(["uav", "Fires"]))).toEqual(["uav", "Fires"]);
  });

  test("keeps the exact name of a feed the list lacks", () => {
    expect(wantedFeeds(state(["uav"]))).toEqual(["uav", "FIRES"]);
    expect(wantedFeeds(state(["OTHER"]))).toEqual(["UAV", "FIRES"]);
    expect(wantedFeeds(state([]))).toEqual(["UAV", "FIRES"]);
  });

  test("is the exact name where two case twins are listed and no exact one", () => {
    expect(wantedFeeds(state(["uav", "Uav", "fires"]))).toEqual(["UAV", "fires"]);
  });
});

describe("feedItems", () => {
  const loadedWith = (list: TakItem[]): MissionContents => ({
    kind: "loaded",
    version: "1",
    items: list,
  });

  test("are the store's own arrays, the drone feed's first", () => {
    const uav = items(3);
    const fires = items(1);
    const [first, second] = feedItems(
      state(["OTHER", "FIRES", "UAV"], { FIRES: loadedWith(fires), UAV: loadedWith(uav) }),
    );
    expect(first).toBe(uav);
    expect(second).toBe(fires);
  });

  test("are the same arrays on every call, while the store holds them", () => {
    const contents = { UAV: loadedWith(items(2)), FIRES: loadedWith(items(2)) };
    const [a, b] = feedItems(state(["UAV", "FIRES"], contents));
    const [c, d] = feedItems(state(["UAV", "FIRES"], contents));
    expect(c).toBe(a);
    expect(d).toBe(b);
  });

  test("are none for a feed that is not loaded, and always the same empty array", () => {
    for (const found of [
      undefined,
      { kind: "loading" } as const,
      { kind: "no-access" } as const,
      { kind: "failed" } as const,
    ]) {
      const [drone, fires] = feedItems(
        state(["UAV", "FIRES"], found && { UAV: found, FIRES: found }),
      );
      expect(drone).toBe(NO_ITEMS);
      expect(fires).toBe(NO_ITEMS);
    }
    expect(NO_ITEMS).toEqual([]);
  });

  test("keep each feed's own state", () => {
    const uav = items(2);
    const [drone, fires] = feedItems(
      state(["UAV", "FIRES"], { UAV: loadedWith(uav), FIRES: { kind: "failed" } }),
    );
    expect(drone).toBe(uav);
    expect(fires).toBe(NO_ITEMS);
    const [none, some] = feedItems(
      state(["UAV", "FIRES"], { UAV: { kind: "no-access" }, FIRES: loadedWith(uav) }),
    );
    expect(none).toBe(NO_ITEMS);
    expect(some).toBe(uav);
  });

  test("are read under the names the list gives the feeds", () => {
    const uav = items(2);
    const fires = items(3);
    const [drone, fireItems] = feedItems(
      state(["uav", "Fires"], { uav: loadedWith(uav), Fires: loadedWith(fires), UAV: loaded(9) }),
    );
    expect(drone).toBe(uav);
    expect(fireItems).toBe(fires);
  });

  test("are those of the exact name where a lower-case twin is listed too", () => {
    const exact = items(2);
    const [drone] = feedItems(
      state(["uav", "UAV", "FIRES"], { uav: loadedWith(items(7)), UAV: loadedWith(exact) }),
    );
    expect(drone).toBe(exact);
  });

  test("are read under the exact names until a list has arrived", () => {
    const uav = items(2);
    expect(feedItems(state(null, { UAV: loadedWith(uav) }))[0]).toBe(uav);
  });

  test("leave out the contents of other missions", () => {
    const [drone, fires] = feedItems(state(["OTHER", "UAV", "FIRES"], { OTHER: loaded(9) }));
    expect(drone).toBe(NO_ITEMS);
    expect(fires).toBe(NO_ITEMS);
  });
});

describe("firstReadPending", () => {
  const feed = (name: string, kind: FeedState["state"]): FeedState => ({ name, state: kind });
  const feeds = (drone: FeedState["state"], fires: FeedState["state"]): FeedState[] => [
    feed("UAV", drone),
    feed("FIRES", fires),
  ];
  const uav = items(3);
  const fires = items(2);
  /** What the store holds for two loaded feeds. */
  const held: FeedItems = [uav, fires];
  /** A reading made of these two arrays. */
  const madeOf = (drone: readonly TakItem[], fireItems: readonly TakItem[]) => ({
    uav: drone,
    fires: fireItems,
  });

  test("is true for a loaded feed whose items the reading on screen was not made of", () => {
    expect(firstReadPending(feeds("loaded", "loaded"), held, madeOf(NO_ITEMS, NO_ITEMS))).toBe(
      true,
    );
  });

  test("is false once the reading was made of the feed's items", () => {
    expect(firstReadPending(feeds("loaded", "loaded"), held, madeOf(uav, fires))).toBe(false);
  });

  test("is false for a feed read before and changed since: the last reading stays", () => {
    expect(firstReadPending(feeds("loaded", "loaded"), held, madeOf(items(1), items(1)))).toBe(
      false,
    );
  });

  test("is false for a feed that is not loaded, however the reading was made", () => {
    for (const state of ["no-access", "failed", "reading"] as const) {
      expect(
        firstReadPending(feeds(state, state), [NO_ITEMS, NO_ITEMS], madeOf(NO_ITEMS, NO_ITEMS)),
      ).toBe(false);
      // Even if the store still held an array for it.
      expect(firstReadPending(feeds(state, state), held, madeOf(NO_ITEMS, NO_ITEMS))).toBe(false);
    }
  });

  test("is false for a loaded feed the store gives no array for", () => {
    expect(
      firstReadPending(feeds("loaded", "loaded"), [NO_ITEMS, NO_ITEMS], madeOf(NO_ITEMS, NO_ITEMS)),
    ).toBe(false);
  });

  test("is true when one feed of two is unread, whichever it is", () => {
    expect(firstReadPending(feeds("loaded", "loaded"), held, madeOf(uav, NO_ITEMS))).toBe(true);
    expect(firstReadPending(feeds("loaded", "loaded"), held, madeOf(NO_ITEMS, fires))).toBe(true);
  });

  test("looks at each feed in its own place: a loaded feed beside one that is not", () => {
    expect(
      firstReadPending(feeds("loaded", "failed"), [uav, NO_ITEMS], madeOf(NO_ITEMS, NO_ITEMS)),
    ).toBe(true);
    expect(
      firstReadPending(feeds("failed", "loaded"), [NO_ITEMS, fires], madeOf(NO_ITEMS, NO_ITEMS)),
    ).toBe(true);
    expect(
      firstReadPending(feeds("loaded", "failed"), [uav, NO_ITEMS], madeOf(uav, NO_ITEMS)),
    ).toBe(false);
    expect(
      firstReadPending(feeds("failed", "loaded"), [NO_ITEMS, fires], madeOf(NO_ITEMS, fires)),
    ).toBe(false);
  });

  test("is true for a loaded feed that holds no items, until its reading is made", () => {
    const empty = items(0);
    expect(
      firstReadPending(feeds("loaded", "loaded"), [empty, empty], madeOf(NO_ITEMS, NO_ITEMS)),
    ).toBe(true);
    expect(firstReadPending(feeds("loaded", "loaded"), [empty, empty], madeOf(empty, empty))).toBe(
      false,
    );
  });
});
