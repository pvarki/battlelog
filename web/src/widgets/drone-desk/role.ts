import { useStoredSetting } from "../../stored-setting.ts";

export const ROLES = ["hq", "toc", "team", "pilot", "foo"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_NAME: Record<Role, string> = {
  hq: "HQ",
  toc: "TOC",
  team: "Drone team",
  pilot: "Pilot",
  foo: "FOO",
};

export const ROLE_LINE: Record<Role, string> = {
  hq: "Assign requests, set corridors and quotas",
  toc: "Assign requests to your teams",
  team: "Navigator or crew observer: plan and report your team's flights",
  pilot: "Fly with the bearing and distance to the target",
  foo: "Forward observer officer: ask for drones and follow missions",
};

/** A stored value read back: a known role, or undefined for anything else. */
export const parseRole = (raw: unknown): Role | undefined => ROLES.find((role) => role === raw);

/**
 * The one place the desk learns the user's role. Today it is the user's own
 * pick, kept in this browser. It limits nothing: anyone can pick any role, as
 * on a phone. When the platform gives groups through OIDC, only this hook
 * changes.
 */
export const useDeskRole = (): readonly [Role | undefined, (role: Role | undefined) => void] => {
  const [stored, setStored] = useStoredSetting<string>({
    key: "battleops.drone-desk.role",
    defaultValue: "",
  });
  return [parseRole(stored), (role) => setStored(role ?? "")];
};
