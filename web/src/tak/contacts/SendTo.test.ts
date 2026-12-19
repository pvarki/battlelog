import { expect, test } from "vitest";
import { expandRecipients, recipientGroups } from "./SendTo.tsx";

const users = [
  { callsign: "Kilo15", team: "Cyan", role: "Team Member" },
  { callsign: "Eetu", team: "Cyan", role: "HQ" },
  { callsign: "Aapo", team: "Red", role: "Medic" },
  { callsign: "Bea", team: "Red", role: "HQ" },
  { callsign: "Nomad" },
  { callsign: "Eetu", team: "Cyan", role: "HQ" },
];

test("shortcuts come first: HQ, the other roles, Team Member last, then teams", () => {
  const [shortcuts, ...teams] = recipientGroups(users);
  expect(shortcuts?.group).toBe("Roles and teams");
  expect(shortcuts?.items.map((i) => i.label)).toEqual([
    "All HQ (2)",
    "All Medics (1)",
    "All Team Members (1)",
    "Team Cyan (2)",
    "Team Red (2)",
  ]);
  expect(teams.map((g) => g.group)).toEqual(["No team", "Cyan", "Red"]);
  expect(teams[1]?.items.map((i) => i.value)).toEqual(["Eetu", "Kilo15"]);
});

test("a picked shortcut becomes its current callsigns, each once", () => {
  const groups = recipientGroups(users);
  expect(expandRecipients(["Bea", "role:HQ", "team:Cyan"], groups)).toEqual([
    "Bea",
    "Eetu",
    "Kilo15",
  ]);
});

test("no shortcuts without roles or teams", () => {
  expect(recipientGroups([{ callsign: "Nomad" }]).map((g) => g.group)).toEqual(["No team"]);
});

test("a callsign spelled like a role, team or feed value is left out", () => {
  const groups = recipientGroups([{ callsign: "feed:RECON" }, { callsign: "role:HQ" }, ...users]);
  const values = groups.flatMap((g) => g.items.map((i) => i.value));
  expect(values).not.toContain("feed:RECON");
  expect(expandRecipients(["role:HQ"], groups)).toEqual(["Bea", "Eetu"]);
});
