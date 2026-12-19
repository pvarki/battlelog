import { formatAge } from "../../time.ts";
import type { RecipientGroup } from "./SendTo.tsx";

/**
 * Who a send reaches, as ATAK's contact list offers it: roles and teams stay
 * picked as themselves (ATAK's `RoleGroup` and `TeamGroup` refresh their
 * members) and become callsigns only when the item goes out.
 */

export const FEED_PREFIX = "feed:";
export const feedValue = (name: string) => `${FEED_PREFIX}${name}`;
const feedName = (value: string) => value.slice(FEED_PREFIX.length);
const isFeed = (value: string) => value.startsWith(FEED_PREFIX);

/** Why a feed can't take the items, and what fixes it. */
export type FeedState = "writable" | "unsubscribed" | "read-only";
export type FeedOption = { name: string; state: FeedState };

export type SendRow = {
  value: string;
  label: string;
  detail: string;
  /** A team's colour dot. */
  team?: string;
  /** How long a person's position has been stale; undefined while fresh. */
  staleFor?: number;
};

const MAX_NAMES = 3;
const names = (callsigns: string[]) =>
  callsigns.length > MAX_NAMES
    ? `${callsigns.slice(0, MAX_NAMES).join(", ")}…`
    : callsigns.join(", ");

const plural = (role: string) => (role === "HQ" ? role : `${role}s`);

/** The checklist's "Roles and teams" and "People" sections, from the contacts' groups. */
export const sendRows = (groups: RecipientGroup[], now: number) => {
  const roles: SendRow[] = [];
  const people: SendRow[] = [];
  for (const recipient of groups.flatMap((g) => g.items)) {
    const { value, members } = recipient;
    if (members) {
      const role = value.startsWith("role:");
      const name = value.slice(value.indexOf(":") + 1);
      roles.push({
        value,
        label: role ? plural(name) : `Team ${name}`,
        detail: `${members.length} · ${names(members)}`,
        team: role ? undefined : name,
      });
      continue;
    }
    const age = recipient.time === undefined ? undefined : formatAge(now - recipient.time);
    people.push({
      value,
      label: recipient.label,
      detail: [recipient.team, recipient.role, age].filter(Boolean).join(" · "),
      team: recipient.team,
      staleFor:
        recipient.stale !== undefined && recipient.stale < now ? now - recipient.stale : undefined,
    });
  }
  return { roles, people: people.sort((a, b) => a.label.localeCompare(b.label)) };
};

export const matches = (row: Pick<SendRow, "label" | "detail">, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || `${row.label} ${row.detail}`.toLowerCase().includes(q);
};

export type QuickTarget = { key: string; label: string; detail: string; values: string[] };

/**
 * The usual answers as one-tap targets: the HQ role, the user's own team,
 * a feed (the last one used, else the first that takes items) and the last recipients.
 */
export const quickTargets = ({
  groups,
  myTeam,
  lastUsed,
  feeds,
}: {
  groups: RecipientGroup[];
  myTeam: string | undefined;
  lastUsed: string[];
  feeds: FeedOption[];
}): QuickTarget[] => {
  const members = new Map(groups.flatMap((g) => g.items.map((i) => [i.value, i.members])));
  const writable = feeds.filter((f) => f.state === "writable").map((f) => f.name);
  const available = (value: string) =>
    isFeed(value) ? writable.includes(feedName(value)) : members.has(value);
  const targets: QuickTarget[] = [];
  const hq = members.get("role:HQ");
  if (hq) targets.push({ key: "hq", label: "HQ role", detail: names(hq), values: ["role:HQ"] });
  const team = myTeam ? members.get(`team:${myTeam}`) : undefined;
  if (team)
    targets.push({
      key: "team",
      label: "My team",
      detail: `${myTeam} · ${team.length} ${team.length === 1 ? "person" : "people"}`,
      values: [`team:${myTeam}`],
    });
  const feed = lastUsed.find((v) => isFeed(v) && available(v)) ?? writable.map(feedValue)[0];
  if (feed) targets.push({ key: "feed", label: feedName(feed), detail: "Feed", values: [feed] });
  const last = lastUsed.filter(available);
  if (last.length)
    targets.push({
      key: "last",
      label: "Last used",
      detail: names(last.map((v) => labelOfValue(v))),
      values: last,
    });
  return targets;
};

const labelOfValue = (value: string) =>
  isFeed(value)
    ? feedName(value)
    : value.startsWith("role:")
      ? plural(value.slice(5))
      : value.startsWith("team:")
        ? `Team ${value.slice(5)}`
        : value;

/** The picked values split into callsigns (roles and teams expanded now) and feed names. */
export const resolveTargets = (values: string[], groups: RecipientGroup[]) => {
  const members = new Map(groups.flatMap((g) => g.items.map((i) => [i.value, i.members])));
  const contacts = values.filter((v) => !isFeed(v));
  return {
    callsigns: [...new Set(contacts.flatMap((v) => members.get(v) ?? [v]))],
    feeds: values.filter(isFeed).map(feedName),
  };
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "To 2 people and 1 feed", and who they are, for beside Send. */
export const summaryOf = ({ callsigns, feeds }: { callsigns: string[]; feeds: string[] }) => {
  const parts = [
    callsigns.length ? count(callsigns.length, "person", "people") : "",
    feeds.length ? count(feeds.length, "feed", "feeds") : "",
  ].filter(Boolean);
  return parts.length
    ? { title: `To ${parts.join(" and ")}`, names: names([...callsigns, ...feeds]) }
    : { title: "Pick who receives it", names: "" };
};

/** One destination's outcome: the contacts go in one send, each feed on its own. */
export type Delivery =
  | { kind: "contacts"; callsigns: string[]; error?: string }
  | { kind: "feed"; name: string; error?: string };

export const deliveryName = (d: Delivery) => (d.kind === "feed" ? d.name : names(d.callsigns));

/** "1 of 2 delivered" and what is still pending. */
export const deliveryStatus = (deliveries: Delivery[]) => {
  const failed = deliveries.filter((d) => d.error);
  return {
    title: `${deliveries.length - failed.length} of ${deliveries.length} delivered`,
    pending: failed.length ? `${failed.map(deliveryName).join(", ")} pending` : "",
  };
};
