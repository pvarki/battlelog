import { describe, expect, it } from "vitest";
import type { Position, TakItem } from "../cot.ts";
import { contactRows, filterContacts, roleGroups, sortContacts, toggled } from "./contact-list.ts";

const NOW = Date.parse("2026-12-19T12:00:00Z");

const user = (
  callsign: string,
  o: {
    team?: string;
    role?: string;
    lon?: number;
    ageS?: number;
    stale?: boolean;
    offline?: boolean;
  } = {},
) =>
  ({
    uid: callsign.toLowerCase(),
    type: "a-f-G-U-C",
    callsign,
    team: o.team,
    role: o.role,
    time: NOW - (o.ageS ?? 30) * 1000,
    stale: o.stale ? NOW - 1 : NOW + 60_000,
    geometry: { type: "Point", coordinates: [o.lon ?? 0, o.lon === undefined ? 0 : 60] },
    ...(o.offline ? { offline: true } : {}),
  }) as TakItem;

const kettu1 = user("KETTU-1", { team: "Cyan", role: "Team Lead", lon: 24.01 });
const kettu2 = user("KETTU-2", { team: "Cyan", role: "Team Member", lon: 24.1, ageS: 5 });
const karhu = user("KARHU-HQ", { team: "Red", role: "HQ", lon: 24.05 });
const ilves = user("ILVES-RTO", { team: "Yellow", role: "RTO", stale: true, lon: 24.001 });
const gone = user("SUSI-9", { team: "Green", role: "HQ", offline: true });
const all = [kettu2, ilves, karhu, gone, kettu1];

const base = {
  query: "",
  filter: "all" as const,
  team: "Cyan",
  favourites: [],
  showDisconnected: true,
  now: NOW,
};
const names = (items: TakItem[]) => items.map((c) => c.callsign);

describe("filterContacts", () => {
  it("narrows by search, team, favourites and online", () => {
    expect(names(filterContacts(all, { ...base, query: "red" }))).toEqual(["KARHU-HQ"]);
    expect(names(filterContacts(all, { ...base, filter: "team" }))).toEqual(["KETTU-2", "KETTU-1"]);
    expect(
      names(filterContacts(all, { ...base, filter: "favourites", favourites: ["ilves-rto"] })),
    ).toEqual(["ILVES-RTO"]);
    expect(names(filterContacts(all, { ...base, filter: "online" }))).toEqual([
      "KETTU-2",
      "KARHU-HQ",
      "KETTU-1",
    ]);
  });

  it("hides disconnected users when asked", () => {
    expect(names(filterContacts(all, { ...base, showDisconnected: false }))).not.toContain(
      "SUSI-9",
    );
  });
});

describe("sortContacts", () => {
  const from: Position = [24, 60];
  it("keeps reachable users first, stale and disconnected after", () => {
    expect(names(sortContacts(all, "name", NOW, from))).toEqual([
      "KARHU-HQ",
      "KETTU-1",
      "KETTU-2",
      "ILVES-RTO",
      "SUSI-9",
    ]);
  });

  it("sorts by distance, users without a position last", () => {
    const placed = [kettu2, karhu, kettu1, user("NOFIX")];
    expect(names(sortContacts(placed, "distance", NOW, from))).toEqual([
      "KETTU-1",
      "KARHU-HQ",
      "KETTU-2",
      "NOFIX",
    ]);
  });

  it("sorts by last report, newest first", () => {
    expect(names(sortContacts([kettu1, kettu2], "age", NOW, from))).toEqual(["KETTU-2", "KETTU-1"]);
  });
});

describe("roleGroups", () => {
  it("lists roles HQ first with their holders still on the net, never Team Member", () => {
    const groups = roleGroups(all, "", NOW);
    expect(groups.map((g) => [g.role, names(g.holders)])).toEqual([
      ["HQ", ["KARHU-HQ"]],
      ["Team Lead", ["KETTU-1"]],
      ["RTO", ["ILVES-RTO"]],
    ]);
  });

  it("keeps a role whose name or holder matches the search", () => {
    expect(roleGroups(all, "hq", NOW).map((g) => g.role)).toEqual(["HQ"]);
    expect(roleGroups(all, "kettu", NOW).map((g) => g.role)).toEqual(["Team Lead"]);
  });
});

describe("contactRows", () => {
  const roles = roleGroups(all, "", NOW);
  it("puts roles on top, then users under their team when sorted by team", () => {
    const rows = contactRows(
      roles,
      sortContacts([kettu1, karhu, kettu2], "team", NOW, undefined),
      "team",
    );
    expect(
      rows.map((r) =>
        r.kind === "heading"
          ? `# ${r.label} ${r.count}`
          : r.kind === "role"
            ? r.group.role
            : r.contact.callsign,
      ),
    ).toEqual([
      "# Roles 3",
      "HQ",
      "Team Lead",
      "RTO",
      "# Cyan 2",
      "KETTU-1",
      "KETTU-2",
      "# Red 1",
      "KARHU-HQ",
    ]);
  });

  it("lists users in one section for the other sorts", () => {
    const rows = contactRows([], [kettu2, kettu1], "name");
    expect(rows.map((r) => r.kind)).toEqual(["contact", "contact"]);
    expect(contactRows(roles, [kettu1], "age").at(-2)).toMatchObject({
      kind: "heading",
      label: "People",
    });
  });
});

it("toggles a favourite", () => {
  expect(toggled(["a"], "b")).toEqual(["a", "b"]);
  expect(toggled(["a", "b"], "a")).toEqual(["b"]);
});
