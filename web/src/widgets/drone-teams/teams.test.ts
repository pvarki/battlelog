import { expect, test } from "vitest";
import { team } from "../drone-shared/fixtures.ts";
import { buildTeam, memberCount, memberError, teamNameError } from "./teams.ts";

test("member counts read 1 jäsen, N jäsentä", () => {
  expect(memberCount(0)).toBe("0 jäsentä");
  expect(memberCount(1)).toBe("1 jäsen");
  expect(memberCount(3)).toBe("3 jäsentä");
});

test("a new team needs a name no other team has, and starts free with no members", () => {
  const teams = [team("Alfa", "vapaa", [])];
  expect(teamNameError(" ", teams)).toBe("Pakollinen");
  expect(teamNameError(" alfa ", teams)).toBe("Nimi on jo käytössä");
  expect(teamNameError("Bravo", teams)).toBeUndefined();
  expect(buildTeam(" Bravo ")).toEqual({
    header: "Bravo",
    type: "drone-team",
    data: { nimi: "Bravo", jasenet: [], tila: "vapaa" },
  });
});

test("a callsign is in one team only", () => {
  const alfa = team("Alfa", "vapaa", ["A-1"]);
  const bravo = team("Bravo", "vapaa", []);
  expect(memberError("", bravo.eventId, [alfa, bravo])).toBe("Pakollinen");
  expect(memberError("a-1", bravo.eventId, [alfa, bravo])).toBe("Tiimissä Alfa");
  expect(memberError("A-1", alfa.eventId, [alfa, bravo])).toBe("On jo tiimissä");
  expect(memberError("B-1", bravo.eventId, [alfa, bravo])).toBeUndefined();
});
