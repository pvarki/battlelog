import { expect, test } from "vitest";
import {
  deliveryStatus,
  matches,
  quickTargets,
  resolveTargets,
  sendRows,
  summaryOf,
} from "./send-targets.ts";
import { recipientGroups } from "./SendTo.tsx";

const NOW = 1_000_000;
const groups = recipientGroups([
  { callsign: "KARHU-HQ", team: "Red", role: "HQ", time: NOW - 34_000, stale: NOW + 60_000 },
  { callsign: "KETTU-1", team: "Cyan", role: "Team Lead", time: NOW - 5_000, stale: NOW + 1 },
  { callsign: "SUSI-1", team: "Cyan", role: "Team Lead", time: NOW, stale: NOW + 1 },
  { callsign: "ILVES-RTO", team: "Yellow", role: "RTO", time: NOW - 3e6, stale: NOW - 3e6 },
]);

test("roles stay rows of their own, saying who they mean now", () => {
  const { roles } = sendRows(groups, NOW);
  expect(roles.find((r) => r.value === "role:HQ")).toMatchObject({
    label: "HQ",
    detail: "1 · KARHU-HQ",
  });
  expect(roles.find((r) => r.value === "role:Team Lead")?.detail).toBe("2 · KETTU-1, SUSI-1");
  expect(roles.find((r) => r.value === "team:Cyan")).toMatchObject({
    label: "Team Cyan",
    team: "Cyan",
  });
});

test("people carry team, role and age, and a stale one says for how long", () => {
  const { people } = sendRows(groups, NOW);
  expect(people.map((p) => p.label)).toEqual(["ILVES-RTO", "KARHU-HQ", "KETTU-1", "SUSI-1"]);
  expect(people[1]).toMatchObject({ detail: "Red · HQ · 34 s", staleFor: undefined });
  expect(people[0]?.staleFor).toBe(3e6);
});

test("search looks at names and details", () => {
  const { people } = sendRows(groups, NOW);
  expect(people.filter((p) => matches(p, "cyan")).map((p) => p.label)).toEqual([
    "KETTU-1",
    "SUSI-1",
  ]);
  expect(people.filter((p) => matches(p, "  ")).length).toBe(4);
});

test("quick targets: HQ, my team, a writable feed and the last recipients still around", () => {
  const targets = quickTargets({
    groups,
    myTeam: "Cyan",
    lastUsed: ["KETTU-1", "GONE-1", "feed:KOMENTO", "feed:RECON"],
    feeds: [
      { name: "KOMENTO", state: "unsubscribed" },
      { name: "RECON", state: "writable" },
    ],
  });
  expect(targets.map((t) => [t.label, t.detail, t.values])).toEqual([
    ["HQ role", "KARHU-HQ", ["role:HQ"]],
    ["My team", "Cyan · 2 people", ["team:Cyan"]],
    ["RECON", "Feed", ["feed:RECON"]],
    ["Last used", "KETTU-1, RECON", ["KETTU-1", "feed:RECON"]],
  ]);
});

test("no quick target for a role, team or feed that isn't there", () => {
  expect(quickTargets({ groups: [], myTeam: "Cyan", lastUsed: [], feeds: [] })).toEqual([]);
});

test("a role becomes its callsigns only when resolved, each once, feeds apart", () => {
  const resolved = resolveTargets(["role:Team Lead", "KETTU-1", "feed:RECON"], groups);
  expect(resolved).toEqual({ callsigns: ["KETTU-1", "SUSI-1"], feeds: ["RECON"] });
  expect(summaryOf(resolved)).toEqual({
    title: "To 2 people and 1 feed",
    names: "KETTU-1, SUSI-1, RECON",
  });
  expect(summaryOf({ callsigns: [], feeds: [] }).title).toBe("Pick who receives it");
});

test("delivery status counts destinations and names what failed", () => {
  expect(
    deliveryStatus([
      { kind: "contacts", callsigns: ["KARHU-HQ"] },
      { kind: "feed", name: "RECON", error: "TAK answered 403" },
    ]),
  ).toEqual({ title: "1 of 2 delivered", pending: "RECON pending" });
});
