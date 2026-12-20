import type { TakItem } from "../../tak/cot.ts";
import type { Mission } from "../../tak/missions/missions.ts";
import type { MissionsState } from "../../tak/missions/store.ts";

// ponytail: fixed names, as the plugins ship them. A widget setting when a deployment renames a feed.
export const FEEDS = ["UAV", "FIRES"] as const;

/** Both folds must agree: a lower-case fold alone also matches U+212A and U+212B, an upper-case one U+017F and U+0131. */
const caseTwin = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase() && a.toUpperCase() === b.toUpperCase();

/**
 * The listed mission that is the feed `want`, by its own name, as the phones
 * find it: the mission named exactly `want`, else the one mission whose name
 * differs in case alone (Data Sync's Create dialog lower-cases what is typed,
 * TAK's API keeps the case), else none. Two or more case twins of different
 * names and no exact one are none: the feed cannot be told. Entries with one
 * name are one mission, as TAK's answer to a fetch by name can repeat a listed one.
 */
export const findFeed = (
  missions: readonly Pick<Mission, "name">[],
  want: string,
): string | undefined => {
  if (missions.some((mission) => mission.name === want)) return want;
  const twins = new Set(
    missions.filter((mission) => caseTwin(mission.name, want)).map((mission) => mission.name),
  );
  return twins.size === 1 ? [...twins][0] : undefined;
};

/** The name to ask the store for, per feed: the listed one, else the name as the plugins ship it. */
export const wantedFeeds = ({ missions }: MissionsState): string[] =>
  FEEDS.map((want) => findFeed(missions ?? [], want) ?? want);

export type FeedState = {
  name: string;
  state: "reading" | "no-access" | "failed" | "loaded";
};

export type DeskLink =
  | { kind: "listing" }
  | { kind: "unreachable" }
  | { kind: "no-feeds"; missing: string[] }
  | { kind: "ready"; stale: boolean; feeds: FeedState[] };

const feedState = (name: string, contents: MissionsState["contents"]): FeedState => {
  const found = contents.get(name);
  if (found?.kind === "loaded") return { name, state: "loaded" };
  if (found?.kind === "no-access") return { name, state: "no-access" };
  if (found?.kind === "failed") return { name, state: "failed" };
  return { name, state: "reading" };
};

/**
 * What stands between the user and the two feeds, the first thing that does.
 * A list that failed after one arrived stays on the old list: the feeds it
 * shows are the last that were read, and `stale` says so.
 */
export const deskLink = (missions: MissionsState): DeskLink => {
  if (missions.missions === null) {
    return { kind: missions.listFailed ? "unreachable" : "listing" };
  }
  const listed = missions.missions;
  const missing = FEEDS.filter((want) => findFeed(listed, want) === undefined);
  if (missing.length > 0) return { kind: "no-feeds", missing };
  return {
    kind: "ready",
    stale: missions.listFailed,
    feeds: wantedFeeds(missions).map((name) => feedState(name, missions.contents)),
  };
};

/** What a feed that is not loaded gives. One array, so that a reading keyed on it starts once, not on every render. */
export const NO_ITEMS: readonly TakItem[] = [];

/** The items of the drone feed and of the fires feed, in the order of `FEEDS`. */
export type FeedItems = [drone: readonly TakItem[], fires: readonly TakItem[]];

/**
 * The items of the drone feed and the fires feed, as the store holds them: the same arrays, so each keeps its identity
 * until the store replaces it. A feed that is not loaded gives `NO_ITEMS`.
 */
export const feedItems = (missions: MissionsState): FeedItems => {
  const [drone, fires] = wantedFeeds(missions).map((name) => {
    const found = missions.contents.get(name);
    return found?.kind === "loaded" ? found.items : NO_ITEMS;
  });
  return [drone ?? NO_ITEMS, fires ?? NO_ITEMS];
};

/**
 * Whether a feed that holds items has not been read yet: it is loaded, the store has its array, and the reading on
 * screen was made while it was `NO_ITEMS`. Until that reading ends the board would say every list is empty. `feeds` is
 * `DeskLink`'s, `items` is what `feedItems` gave, in the same order, and `shown` is the reading `useRead` gave.
 */
export const firstReadPending = (
  feeds: readonly FeedState[],
  items: FeedItems,
  shown: { uav: readonly TakItem[]; fires: readonly TakItem[] },
): boolean => {
  const madeOf = [shown.uav, shown.fires];
  return feeds.some(
    (feed, i) => feed.state === "loaded" && items[i] !== NO_ITEMS && madeOf[i] === NO_ITEMS,
  );
};
