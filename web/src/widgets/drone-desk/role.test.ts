import { expect, test } from "vitest";
import { parseRole, ROLE_LINE, ROLE_NAME, ROLES } from "./role.ts";

test("every role has a name and a line", () => {
  for (const role of ROLES) {
    expect(ROLE_NAME[role]).toBeTruthy();
    expect(ROLE_LINE[role]).toBeTruthy();
  }
});

test("names and lines keep the UAVOps plugin's words", () => {
  expect(ROLE_NAME).toEqual({
    hq: "HQ",
    toc: "TOC",
    team: "Drone team",
    pilot: "Pilot",
    foo: "FOO",
  });
  expect(ROLE_LINE).toEqual({
    hq: "Assign requests, set corridors and quotas",
    toc: "Assign requests to your teams",
    team: "Navigator or crew observer: plan and report your team's flights",
    pilot: "Fly with the bearing and distance to the target",
    foo: "Forward observer officer: ask for drones and follow missions",
  });
});

test("parseRole returns each of the five ids", () => {
  expect(ROLES).toHaveLength(5);
  for (const role of ROLES) expect(parseRole(role)).toBe(role);
});

test("parseRole reads anything else as undefined", () => {
  for (const raw of ["", "HQ", "admin", null, 5, {}]) expect(parseRole(raw)).toBeUndefined();
});
