/**
 * This browser's BattleOps settings as a file, to carry them to another
 * browser or keep them past a short-lived deployment. Plans and the TAK
 * picture aren't settings: plans export as data packages. Sign-in state never travels.
 */

/**
 * Settings travel by allowlist: anything else under battleops. is sign-in state
 * (a Matrix token), a cache (dashboards, whose widget configs can hold stream
 * URLs with tokens) or this browser's own state, and a new key stays home until added here.
 */
const SETTINGS = new Set([
  "battleops.favorites",
  "battleops.nav-filter",
  "battleops.nav-open",
  "battleops.explorer.sort",
]);
const TAK_PREFIX = "battleops.tak.";
/**
 * Map-page state that means nothing in another browser: its plans, last view, recent commands, marks and
 * downloaded areas, and the unit list it kept of its own TAK, which another deployment's file must not
 * plant in this one.
 */
const TAK_LOCAL = new Set([
  "battleops.tak.activePlan",
  "battleops.tak.view",
  "battleops.tak.recentCommands",
  "battleops.tak.markRecent",
  "battleops.tak.markPalette",
  "battleops.tak.offlineAreas",
  "battleops.tak.units",
]);

const isSetting = (key: string) =>
  SETTINGS.has(key) || (key.startsWith(TAK_PREFIX) && !TAK_LOCAL.has(key));

/** Every value is stored as JSON; one that isn't would break the setting reading it. */
const isJson = (value: string) => {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
};
const APP = "battleops-settings";

export const settingsFile = (storage: Storage): string => {
  const settings: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    const value = key && isSetting(key) ? storage.getItem(key) : null;
    if (key && value !== null) settings[key] = value;
  }
  return JSON.stringify({ app: APP, version: 1, settings }, null, 2);
};

/** The settings in a file, or an error saying why it isn't one. */
export const readSettingsFile = (text: string): Record<string, string> => {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("The file isn't JSON.");
  }
  const { app, settings } = (file ?? {}) as { app?: unknown; settings?: unknown };
  if ((app !== APP && app !== "battlelog-settings") || !settings || typeof settings !== "object")
    throw new Error("It isn't a BattleOps settings file.");
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(settings)) {
    const name = app === APP ? key : key.replace(/^battlelog\./, "battleops.");
    if (isSetting(name) && typeof value === "string" && isJson(value)) result[name] = value;
  }
  return result;
};

export const applySettings = (storage: Storage, settings: Record<string, string>) => {
  // A backup from before the overlay list has only the one overlay, which the list is made from.
  if ("battleops.tak.overlay" in settings && !("battleops.tak.overlays" in settings))
    storage.removeItem("battleops.tak.overlays");
  for (const [key, value] of Object.entries(settings)) storage.setItem(key, value);
};
