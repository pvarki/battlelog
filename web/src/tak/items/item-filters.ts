import type { Position, TakItem } from "../cot.ts";
import { type Bounds, distance } from "../geo.ts";
import {
  anchorOf,
  describeType,
  extentOf,
  hasPosition,
  type ItemStatus,
  labelOf,
  statusOf,
} from "../items.ts";
import { groupOf } from "../overlays.ts";
import { hashtagsOf, tagKey } from "./hashtags.ts";

export type Affiliation = "friendly" | "hostile" | "neutral" | "unknown";
/** ATAK's battle dimension, the third atom of an `a-` type. */
export type Domain = "ground" | "air" | "sea" | "space" | "subsurface";
export type ItemSort = "name" | "distance" | "newest" | "type";

export type ItemFilters = {
  inView: boolean;
  statuses: ItemStatus[];
  affiliations: Affiliation[];
  domains: Domain[];
  /** ATAK's author filter: only what this client placed. */
  selfAuthored: boolean;
  /** Minutes; null for any age. */
  updatedWithin: number | null;
  /** `feedSource(name)` per Data Sync feed, and `PLAN_SOURCE` for the active plan's drafts. */
  sources: string[];
  /** Lower-case hashtags; an item with any of them is listed. */
  tags: string[];
};

export const PLAN_SOURCE = "plan";
/** Namespaced, so a feed named "plan" isn't taken for the drafts. */
export const feedSource = (name: string) => `feed:${name}`;

export const NO_FILTERS: ItemFilters = {
  inView: false,
  statuses: [],
  affiliations: [],
  domains: [],
  selfAuthored: false,
  updatedWithin: null,
  sources: [],
  tags: [],
};

/** How many filters narrow the list, for the Filters button. */
export const activeFilters = (f: ItemFilters): number =>
  [
    f.inView,
    f.statuses.length,
    f.affiliations.length,
    f.domains.length,
    f.selfAuthored,
    f.updatedWithin,
    f.sources.length,
    f.tags.length,
  ].filter(Boolean).length;

/** Team members are friendly; spot map markers and non-markers have no affiliation. */
export const affiliationOf = (item: TakItem): Affiliation | undefined => {
  const [top, sub] = groupOf(item);
  if (top !== "markers") return undefined;
  if (sub === "team") return "friendly";
  return sub === "friendly" || sub === "hostile" || sub === "neutral" || sub === "unknown"
    ? sub
    : undefined;
};

const DIMENSION: Record<string, Domain> = {
  G: "ground",
  F: "ground",
  A: "air",
  S: "sea",
  P: "space",
  U: "subsurface",
};

export const domainOf = (item: TakItem): Domain | undefined => {
  const [kind, , dimension] = item.type.split("-");
  return kind === "a" && dimension ? DIMENSION[dimension] : undefined;
};

// A view panned across the antimeridian has longitudes past ±180; so can a shape.
const overlaps = ([[west, south], [east, north]]: [Position, Position], view: Bounds) =>
  south <= view.north &&
  north >= view.south &&
  (view.east - view.west >= 360 ||
    [-360, 0, 360].some((shift) => west + shift <= view.east && east + shift >= view.west));

export const inBounds = (item: TakItem, view: Bounds): boolean => {
  if (!hasPosition(item)) return false;
  const anchor = anchorOf(item);
  return overlaps(extentOf(item) ?? [anchor, anchor], view);
};

export type FilterContext = {
  now: number;
  /** The map's visible area; unknown before the map is up. */
  view: Bounds | undefined;
  /** Item uids per Data Sync feed. */
  feeds: ReadonlyMap<string, ReadonlySet<string>>;
  /** This client's TAK uid; unknown without a callsign. */
  selfUid?: string;
};

const fromSource = (item: TakItem, sources: string[], feeds: FilterContext["feeds"]) =>
  sources.some((s) =>
    s === PLAN_SOURCE
      ? !!item.draft
      : [...feeds].some(([name, uids]) => feedSource(name) === s && uids.has(item.uid)),
  );

export const matchesFilters = (item: TakItem, f: ItemFilters, ctx: FilterContext): boolean => {
  if (f.inView && ctx.view && !inBounds(item, ctx.view)) return false;
  if (f.statuses.length && !f.statuses.includes(statusOf(item, ctx.now))) return false;
  if (f.affiliations.length) {
    const affiliation = affiliationOf(item);
    if (!affiliation || !f.affiliations.includes(affiliation)) return false;
  }
  if (f.domains.length) {
    const domain = domainOf(item);
    if (!domain || !f.domains.includes(domain)) return false;
  }
  if (f.selfAuthored && !item.draft && (!ctx.selfUid || item.creatorUid !== ctx.selfUid))
    return false;
  if (f.updatedWithin !== null && item.time < ctx.now - f.updatedWithin * 60_000) return false;
  if (f.sources.length && !fromSource(item, f.sources, ctx.feeds)) return false;
  if (f.tags.length && !hashtagsOf(item.remarks).some((t) => f.tags.includes(tagKey(t))))
    return false;
  return true;
};

const collator = new Intl.Collator(undefined, { numeric: true });
export const byName = (a: TakItem, b: TakItem) =>
  collator.compare(a.team ?? "", b.team ?? "") || collator.compare(labelOf(a), labelOf(b));

/** Newest first, by type, or nearest first from `from` with unplaced items last. */
export const sortFlat = (items: TakItem[], sort: Exclude<ItemSort, "name">, from?: Position) => {
  if (sort === "newest") return items.toSorted((a, b) => b.time - a.time);
  if (sort === "type")
    return items.toSorted(
      (a, b) => collator.compare(describeType(a), describeType(b)) || byName(a, b),
    );
  if (!from) return items.toSorted(byName);
  const metres = new Map(
    items.map((i) => [i.uid, hasPosition(i) ? distance(from, anchorOf(i)) : Infinity]),
  );
  return items.toSorted(
    (a, b) => (metres.get(a.uid) ?? Infinity) - (metres.get(b.uid) ?? Infinity) || byName(a, b),
  );
};

/** The Source filter's choices: the active plan's drafts when there are any, then each feed by name. */
export const filterSources = (
  items: TakItem[],
  feeds: FilterContext["feeds"],
): { value: string; label: string }[] => [
  ...(items.some((i) => i.draft) ? [{ value: PLAN_SOURCE, label: "Plan drafts" }] : []),
  ...[...feeds.keys()].sort().map((name) => ({ value: feedSource(name), label: name })),
];

/** The Tags filter's choices: every tag on the picture, in its first spelling, alphabetically. */
export const filterTags = (items: TakItem[]): { value: string; label: string }[] => {
  const tags = new Map<string, string>();
  for (const item of items)
    for (const tag of hashtagsOf(item.remarks))
      if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  return [...tags]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => collator.compare(a.value, b.value));
};
