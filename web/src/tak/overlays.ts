import type { TakItem } from "./cot.ts";
import { hashtagsOf, tagKey } from "./items/hashtags.ts";

/**
 * ATAK's Overlay Manager groups, in display order (after ATAK-CIV
 * `assets/filters/overlays_hier.xml`). Team groups are named by team colour
 * and so aren't listed.
 */
export const GROUP_LABEL: Record<string, string> = {
  alerts: "Alerts",
  markers: "Markers",
  "markers/team": "Teams",
  "markers/hostile": "Hostile",
  "markers/friendly": "Friendly",
  "markers/friendly/troops": "Troops",
  "markers/friendly/vehicles": "Ground Vehicles",
  "markers/friendly/air": "Air",
  "markers/friendly/ships": "Ships",
  "markers/friendly/structures": "Structures",
  "markers/friendly/other": "Other",
  "markers/neutral": "Neutral",
  "markers/unknown": "Unknown",
  "markers/casevac": "CASEVAC",
  "markers/spot": "Spot Map",
  navigation: "Navigation",
  "navigation/routes": "Routes",
  "navigation/waypoints": "Waypoints",
  shapes: "Drawing Objects",
  other: "Other",
};

const ORDER = Object.keys(GROUP_LABEL);

const FRIENDLY: [prefix: string, group: string][] = [
  ["a-f-G-U-C", "troops"],
  ["a-f-G-E-V", "vehicles"],
  ["a-f-A", "air"],
  ["a-f-S", "ships"],
  ["a-f-U", "ships"],
  ["a-f-G-I", "structures"],
];

/** `a-f-G` is `a-f-G` itself or anything under it, but not `a-f-GX`. */
const isA = (type: string, prefix: string) => type === prefix || type.startsWith(`${prefix}-`);

/** Where an item sits in the overlay tree; the first matching rule wins, as in ATAK. */
export const groupOf = (item: TakItem): string[] => {
  const t = item.type;
  if (isA(t, "b-a")) return ["alerts"];
  if (item.team) return ["markers", "team", item.team];
  if (["a-h", "a-j", "a-k", "a-s"].some((p) => isA(t, p))) return ["markers", "hostile"];
  if (isA(t, "a-f") || isA(t, "a-a")) {
    const sub = FRIENDLY.find(([prefix]) => isA(t, prefix))?.[1] ?? "other";
    return ["markers", "friendly", sub];
  }
  if (isA(t, "a-n")) return ["markers", "neutral"];
  if (isA(t, "a")) return ["markers", "unknown"];
  if (isA(t, "b-r-f-h-c")) return ["markers", "casevac"];
  if (isA(t, "b-m-p-s")) return ["markers", "spot"];
  if (isA(t, "b-m-r")) return ["navigation", "routes"];
  if (["b-m-p-w", "b-m-p-c", "b-m-p-i"].some((p) => isA(t, p))) return ["navigation", "waypoints"];
  if (isA(t, "u-d")) return ["shapes"];
  return ["other"];
};

/** Hidden when the item's group or any group above it is. */
export const isHidden = (path: string[], hidden: ReadonlySet<string>): boolean =>
  path.some((_, i) => hidden.has(path.slice(0, i + 1).join("/")));

/**
 * Hidden by its group's eye or by the eye of one of its hashtags. A tag's eye
 * is kept in the same set under its lower-case tag, which no group key starts
 * with, so Show all turns tags back on too.
 */
export const isItemHidden = (item: TakItem, hidden: ReadonlySet<string>): boolean =>
  isHidden(groupOf(item), hidden) || hashtagsOf(item.remarks).some((t) => hidden.has(tagKey(t)));

/** The hidden set that leaves only the `shown` groups (and what's in them) on the map. */
export const hiddenExcept = (shown: readonly string[]): Set<string> =>
  new Set(
    ORDER.filter(
      (key) => !shown.some((s) => s === key || s.startsWith(`${key}/`) || key.startsWith(`${s}/`)),
    ),
  );

/** "Markers › Friendly › Other", telling apart groups that share a label. */
export const groupPathLabel = (key: string): string =>
  key
    .split("/")
    .map((name, i, parts) => GROUP_LABEL[parts.slice(0, i + 1).join("/")] ?? name)
    .join(" › ");

export type Group = {
  key: string;
  label: string;
  count: number;
  items: TakItem[];
  children: Group[];
};

const rank = (key: string) => ORDER.indexOf(key);

const sortTree = (groups: Group[]): Group[] => {
  groups.sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label));
  for (const g of groups) sortTree(g.children);
  return groups;
};

/** The items as the overlay tree, holding only groups that have items. */
export const groupTree = (items: TakItem[]): Group[] => {
  const roots: Group[] = [];
  for (const item of items) {
    let siblings = roots;
    let group: Group | undefined;
    const path = groupOf(item);
    for (const [i, name] of path.entries()) {
      const key = path.slice(0, i + 1).join("/");
      group = siblings.find((g) => g.key === key);
      if (!group) {
        group = { key, label: GROUP_LABEL[key] ?? name, count: 0, items: [], children: [] };
        siblings.push(group);
      }
      group.count++;
      siblings = group.children;
    }
    group?.items.push(item);
  }
  return sortTree(roots);
};

/** ATAK's three-state eye: partly shown when a group under it is hidden. */
export type Eye = "on" | "off" | "partial";

/** All on, all off, or some: the eye over several switches. */
export const eyeOfAll = (on: readonly boolean[]): Eye =>
  on.every(Boolean) ? "on" : on.some(Boolean) ? "partial" : "off";

const isUnder = (key: string, root: string) => key === root || key.startsWith(`${root}/`);

export const eyeOf = (key: string, hidden: ReadonlySet<string>): Eye => {
  if (isHidden(key.split("/"), hidden)) return "off";
  return [...hidden].some((k) => k.startsWith(`${key}/`)) ? "partial" : "on";
};

/**
 * Hidden groups after a tap on `key`'s eye. As in ATAK, partly shown counts as
 * shown, so the tap hides all of it. Showing a group under a hidden parent
 * opens the parent and keeps its other children (from `keys`) hidden.
 */
export const toggleEye = (
  hidden: ReadonlySet<string>,
  key: string,
  keys: readonly string[],
): Set<string> => {
  const wasOff = eyeOf(key, hidden) === "off";
  const next = new Set([...hidden].filter((k) => !isUnder(k, key)));
  if (!wasOff) return next.add(key);
  const path = key.split("/");
  let aboveHidden = false;
  for (let depth = 1; depth < path.length; depth++) {
    const ancestor = path.slice(0, depth).join("/");
    aboveHidden = next.delete(ancestor) || aboveHidden;
    if (!aboveHidden) continue;
    const onPath = path.slice(0, depth + 1).join("/");
    for (const k of keys)
      if (
        k.startsWith(`${ancestor}/`) &&
        !k.slice(ancestor.length + 1).includes("/") &&
        k !== onPath
      )
        next.add(k);
  }
  return next;
};
