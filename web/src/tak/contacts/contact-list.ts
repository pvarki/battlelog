import type { Position, TakItem } from "../cot.ts";
import { distance } from "../geo.ts";
import { anchorOf, hasPosition, type ItemStatus, statusOf } from "../items.ts";
import { byRole } from "./SendTo.tsx";

/** ATAK's contact list sorts: by team (grouped), alphabetical, by location, plus last report. */
export type ContactSort = "team" | "name" | "distance" | "age";
/** ATAK's contact list views: everyone, my team, favourites, and connected only. */
export type ContactFilter = "all" | "team" | "favourites" | "online";

export const SORT_LABEL: Record<ContactSort, string> = {
  team: "team",
  name: "name",
  distance: "distance",
  age: "last report",
};

/** A role and the users holding it now: ATAK's role groups, one per role but Team Member. */
export type RoleGroup = { role: string; holders: TakItem[] };

const NO_ROLE_GROUP = "Team Member";
const STATUS_ORDER: Record<ItemStatus, number> = { online: 0, stale: 1, offline: 2 };

const nameOf = (c: TakItem) => c.callsign ?? c.uid;
const byName = (a: TakItem, b: TakItem) =>
  nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true });

const includes = (text: string | undefined, q: string) => !!text?.toLowerCase().includes(q);

export const matchesQuery = (contact: TakItem, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || [contact.callsign, contact.team, contact.role].some((s) => includes(s, q));
};

type FilterOptions = {
  query: string;
  filter: ContactFilter;
  team: string;
  favourites: string[];
  showDisconnected: boolean;
  now: number;
};

export const filterContacts = (contacts: TakItem[], o: FilterOptions): TakItem[] =>
  contacts.filter((c) => {
    const status = statusOf(c, o.now);
    if (!matchesQuery(c, o.query)) return false;
    if (!o.showDisconnected && status === "offline") return false;
    if (o.filter === "team") return c.team === o.team;
    if (o.filter === "favourites") return o.favourites.includes(c.uid);
    if (o.filter === "online") return status === "online";
    return true;
  });

/** Reachable users first, then by the chosen sort; users without a position sort last by distance. */
export const sortContacts = (
  contacts: TakItem[],
  sort: ContactSort,
  now: number,
  from: Position | undefined,
): TakItem[] => {
  const metres = (c: TakItem) =>
    from && hasPosition(c) ? distance(from, anchorOf(c)) : Number.POSITIVE_INFINITY;
  const bySort = (a: TakItem, b: TakItem) =>
    sort === "distance" ? metres(a) - metres(b) : sort === "age" ? b.time - a.time : 0;
  return [...contacts].sort(
    (a, b) =>
      STATUS_ORDER[statusOf(a, now)] - STATUS_ORDER[statusOf(b, now)] ||
      bySort(a, b) ||
      byName(a, b),
  );
};

/** The roles held by users still on the net, HQ first; a role matching the query keeps all holders. */
export const roleGroups = (contacts: TakItem[], query: string, now: number): RoleGroup[] => {
  const q = query.trim().toLowerCase();
  const byRoleName = new Map<string, TakItem[]>();
  for (const c of contacts) {
    if (!c.role || c.role === NO_ROLE_GROUP || statusOf(c, now) === "offline") continue;
    byRoleName.set(c.role, [...(byRoleName.get(c.role) ?? []), c]);
  }
  return [...byRoleName.keys()]
    .sort(byRole)
    .map((role) => ({ role, holders: (byRoleName.get(role) ?? []).sort(byName) }))
    .filter((g) => !q || includes(g.role, q) || g.holders.some((h) => matchesQuery(h, q)));
};

export type ContactRow =
  | { kind: "heading"; key: string; label: string; team?: string; count: number }
  | { kind: "role"; group: RoleGroup }
  | { kind: "contact"; contact: TakItem };

/** Roles on top, then the users: under their team when sorted by team, else one list. */
export const contactRows = (
  roles: RoleGroup[],
  sorted: TakItem[],
  sort: ContactSort,
): ContactRow[] => {
  const rows: ContactRow[] = roles.length
    ? [
        { kind: "heading", key: "roles", label: "Roles", count: roles.length },
        ...roles.map((group): ContactRow => ({ kind: "role", group })),
      ]
    : [];
  const contact = (c: TakItem): ContactRow => ({ kind: "contact", contact: c });
  if (sort !== "team") {
    if (!sorted.length) return rows;
    const heading = roles.length
      ? [{ kind: "heading" as const, key: "people", label: "People", count: sorted.length }]
      : [];
    return [...rows, ...heading, ...sorted.map(contact)];
  }
  const byTeam = new Map<string, TakItem[]>();
  for (const c of sorted) byTeam.set(c.team ?? "", [...(byTeam.get(c.team ?? "") ?? []), c]);
  for (const team of [...byTeam.keys()].sort()) {
    const members = byTeam.get(team) ?? [];
    rows.push(
      {
        kind: "heading",
        key: `team:${team}`,
        label: team || "No team",
        team,
        count: members.length,
      },
      ...members.map(contact),
    );
  }
  return rows;
};

export const toggled = (list: string[], uid: string) =>
  list.includes(uid) ? list.filter((u) => u !== uid) : [...list, uid];
