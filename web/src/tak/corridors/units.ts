import { useEffect, useSyncExternalStore } from "react";
import { takSender, useCallsign } from "../identity.ts";
import { takBaseUrl, takGetBytes, TakRequestError } from "../rest.ts";
import { clockOrDate } from "./list.ts";
import { labelled, MAX_ZIP_BYTES, type Setup, setupFrom, type Unit } from "./setup.ts";

export type { Unit } from "./setup.ts";

/**
 * The units a corridor can be for. OpenDefence Main, an ATAK plugin, publishes its order of
 * battle on TAK Server as the tool profile `odmain-setup` (its contract/setup.md); BattleOps
 * reads the same list and shows each unit as the plugin does, e.g. "1R/1J" (`setup.ts`).
 */
const PROFILE = "/Marti/api/device/profile/tool/odmain-setup";
const STORED = "battleops.tak.units";
const MAX_UNITS = 500;

const ID = /^[A-Za-z0-9._-]{1,32}$/;
const NUMBER = /^(0|[1-9][0-9]{0,17})$/;
const SETUP_ID = /^[a-z0-9]{8}$/;
// A stored path may hold "/" but no control or format characters.
const NOT_PATH = /[\p{Cc}\p{Cf}\p{Cs}]/u;

/** Where the main plugin's `FINNISH_RIFLE_COMPANY` stands when no setup is published. */
const builtIn = (): Unit[] => {
  const rows: { id: string; designation: string; parent?: string }[] = [
    { id: "k", designation: "1K" },
  ];
  const add = (id: string, designation: string, parent: string) =>
    rows.push({ id, designation, parent });
  const platoon = (id: string, designation: string) => {
    add(id, designation, "k");
    add(`${id}-jo`, "JOR", id);
  };
  platoon("k-knto", "KNTOJ");
  add("k-knto-kom", "KNTOR", "k-knto");
  add("k-knto-tied", "TIEDR", "k-knto");
  add("k-knto-pst", "PSTR", "k-knto");
  add("k-knto-vi", "VIESTIR", "k-knto");
  add("k-knto-tj", "TJR", "k-knto");
  for (const j of [1, 2, 3, 4]) {
    platoon(`k-j${j}`, `${j}J`);
    for (const r of [1, 2, 3]) add(`k-j${j}-r${r}`, `${r}R`, `k-j${j}`);
    add(`k-j${j}-tj`, "TJR", `k-j${j}`);
  }
  platoon("k-krh", "KRHJ");
  for (const r of [1, 2, 3]) add(`k-krh-r${r}`, `${r}R`, "k-krh");
  add("k-krh-taso", "TASOR", "k-krh");
  platoon("k-huol", "HUOLJ");
  add("k-huol-muon", "MUONR", "k-huol");
  add("k-huol-tayd1", "1TÄYDR", "k-huol");
  add("k-huol-tayd2", "2TÄYDR", "k-huol");
  add("k-huol-hpalv", "HPALVR", "k-huol");
  add("k-huol-korj", "KORJR", "k-huol");
  add("k-huol-laak", "LÄÄKR", "k-huol");
  return labelled(rows);
};

/** One Finnish rifle company (jääkärikomppania), what phones use until a setup is published. */
export const BUILT_IN_UNITS: Unit[] = builtIn();

/** What a unit the list lacks is called, in the corridor's remarks and on screen, as on the phones. */
export const UNIT_NOT_KNOWN = "Unit not known";

/** A unit as shown to people and written in remarks: its label, or "Unit not known", never its id. */
export const unitLabel = (units: Unit[] | undefined, id: string): string =>
  units?.find((unit) => unit.id === id)?.path ?? UNIT_NOT_KNOWN;

/** The last list read from TAK, with where and when it was read. */
type Stored = {
  /** The TAK address it came from: another deployment's units are not this one's. */
  tak: string;
  setupId: string;
  version: string;
  /** When it was read, ms since 1970. */
  at: number;
  areasOn: boolean;
  units: Unit[];
};

const storedUnitsOf = (stored: unknown): Unit[] | undefined => {
  if (!Array.isArray(stored) || stored.length < 1 || stored.length > MAX_UNITS) return undefined;
  const units: Unit[] = [];
  const seen = new Set<string>();
  for (const item of stored as Partial<Unit>[]) {
    const { id, path, parent } = item ?? {};
    const ok =
      typeof id === "string" &&
      ID.test(id) &&
      !seen.has(id) &&
      typeof path === "string" &&
      path.length > 0 &&
      path.length < 1024 &&
      !NOT_PATH.test(path) &&
      (parent === undefined || (typeof parent === "string" && seen.has(parent)));
    if (!ok) return undefined;
    seen.add(id);
    units.push(parent === undefined ? { id, path } : { id, path, parent });
  }
  return units;
};

/**
 * The list this browser kept, when it is this TAK's: the address it was read from is the one in use and the
 * setup id and version it names are well-formed ones. Anything else is not used.
 */
const readStored = (): Stored | undefined => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED) ?? "null") as Partial<Stored> | null;
    const units = storedUnitsOf(stored?.units);
    if (
      !stored ||
      !units ||
      stored.tak !== takBaseUrl() ||
      typeof stored.setupId !== "string" ||
      !SETUP_ID.test(stored.setupId) ||
      typeof stored.version !== "string" ||
      !NUMBER.test(stored.version) ||
      typeof stored.at !== "number" ||
      !Number.isFinite(stored.at) ||
      typeof stored.areasOn !== "boolean"
    )
      return undefined;
    return {
      tak: stored.tak,
      setupId: stored.setupId,
      version: stored.version,
      at: stored.at,
      areasOn: stored.areasOn,
      units,
    };
  } catch {
    return undefined;
  }
};

const store = ({ units, meta, areasOn }: Setup) => {
  const kept: Stored = {
    tak: takBaseUrl(),
    setupId: meta.setupId,
    version: meta.version,
    at: Date.now(),
    areasOn,
    units,
  };
  try {
    localStorage.setItem(STORED, JSON.stringify(kept));
  } catch {
    // storage full or blocked: the list just isn't kept for next time
  }
};

/**
 * The units to name a corridor's unit with when no one is asking TAK: the list the page loaded, else the
 * one this browser kept from this TAK, else the built-in company. Never nothing, so the remarks never
 * carry an id.
 */
export const unitsForNaming = (loaded: Unit[] | undefined): Unit[] =>
  loaded ?? readStored()?.units ?? BUILT_IN_UNITS;

/** How long TAK gets to send the unit list before a stored one is used instead. */
export const UNITS_WAIT_MS = 15_000;

/** What loading the units gave. */
export type Loaded = {
  units: Unit[];
  /** False when an admin set the drone plugin's Quotas and corridors to Off. */
  areasOn: boolean;
  /** TAK's last answer was 401 or 403, whether or not a stored list stands in. */
  refused: boolean;
  /** TAK answered with a setup that does not read, so a stored list stands in; false when none does. */
  damaged: boolean;
  /** When the stored list that stands in was read, in ms; undefined when TAK's own list is in use. */
  storedAt?: number;
  /** TAK says no setup is published (204): the built-in company is in use. */
  builtIn: boolean;
};

export const loadUnits = async (clientUid: string, signal?: AbortSignal): Promise<Loaded> => {
  // TAK's tool-profile endpoint wants to know which client is asking, as OpenDefence Main tells it.
  const path = `${PROFILE}?${new URLSearchParams({ clientUid })}`;
  let failure: Error;
  let refused = false;
  let damaged = false;
  // A wait that runs out is a failure like any other; the caller's abort is not.
  const waited = new AbortController();
  const onAbort = () => waited.abort(signal?.reason);
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort);
  const timer = setTimeout(
    () => waited.abort(new Error(`TAK didn't answer in ${UNITS_WAIT_MS / 1000} s`)),
    UNITS_WAIT_MS,
  );
  try {
    const { status, bytes } = await takGetBytes(path, waited.signal, MAX_ZIP_BYTES);
    // Only a 204 says nothing is published. The plugin takes any other answer than a setup as
    // "keep what you have", and a 404 may as well be a proxy that lost the path.
    if (status === 204)
      return {
        units: [...BUILT_IN_UNITS],
        areasOn: true,
        refused: false,
        damaged: false,
        builtIn: true,
      };
    if (status < 200 || status >= 300) {
      refused = status === 401 || status === 403;
      failure = new TakRequestError(path, status);
    } else {
      let setup: Setup;
      try {
        setup = setupFrom(bytes);
      } catch (err) {
        damaged = true;
        throw err;
      }
      store(setup);
      return {
        units: setup.units,
        areasOn: setup.areasOn,
        refused: false,
        damaged: false,
        builtIn: false,
      };
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    failure = err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  const kept = readStored();
  if (!kept) throw failure;
  return {
    units: kept.units,
    areasOn: kept.areasOn,
    refused,
    damaged,
    storedAt: kept.at,
    builtIn: false,
  };
};

/** What the page knows of the units, for every part of it. */
export type UnitsState = Omit<Loaded, "units"> & {
  /** The list in use; undefined until there is one, and when there can't be. */
  units?: Unit[];
  /** There is no list at all: TAK failed and this browser kept none of this TAK's. */
  failed: boolean;
};

/**
 * What to say where the unit list does not come from TAK's own setup: this browser's last copy standing in,
 * dated like the area rows date a time (just the time today), and why TAK's own was not used, or the built-in
 * company while no setup is published. Undefined otherwise.
 */
export const unitsNote = (
  {
    storedAt,
    builtIn,
    refused,
    damaged,
  }: Pick<UnitsState, "storedAt" | "builtIn" | "refused" | "damaged">,
  now: number,
): string | undefined => {
  if (storedAt !== undefined) {
    const at = clockOrDate(Math.floor(storedAt / 1000), Math.floor(now / 1000));
    // TAK answered with a refusal or a setup that doesn't read: it did answer.
    const why = refused || damaged ? "TAK's unit list could not be used." : "TAK did not answer.";
    return `Units from ${at}. ${why}`;
  }
  return builtIn ? "No unit list published. Built-in units in use." : undefined;
};

const NOTHING: UnitsState = {
  failed: false,
  refused: false,
  damaged: false,
  areasOn: true,
  builtIn: false,
};

// One list for the whole page: every part that names a unit names it from the same one, and TAK is
// asked once, not once for each form, drawer and button.
let state: UnitsState = NOTHING;
let inFlight: AbortController | undefined;
let askedAt = 0;
const listeners = new Set<() => void>();

const publish = (next: UnitsState) => {
  state = next;
  for (const listener of listeners) listener();
};

/** A list read this long ago is read again when a part of the page that names units opens. */
export const UNITS_MAX_AGE_MS = 5 * 60_000;

const ask = (clientUid: string, again: boolean) => {
  if (inFlight) return;
  // A list that failed is asked for again by whoever needs it next.
  if (!again && askedAt > 0 && !state.failed && Date.now() - askedAt < UNITS_MAX_AGE_MS) return;
  const abort = new AbortController();
  inFlight = abort;
  const settle = (next: UnitsState) => {
    // Everyone has left, or another ask took over: this answer is nobody's.
    if (inFlight !== abort) return;
    inFlight = undefined;
    askedAt = Date.now();
    publish(next);
  };
  loadUnits(clientUid, abort.signal).then(
    (loaded) => settle({ ...loaded, failed: false }),
    (err: unknown) => {
      if (abort.signal.aborted) return;
      console.warn(
        `TAK unit list failed to load: ${err instanceof Error ? err.message : String(err)}`,
        err,
      );
      const status = err instanceof TakRequestError ? err.status : 0;
      settle({
        failed: true,
        refused: status === 401 || status === 403,
        damaged: false,
        areasOn: true,
        builtIn: false,
      });
    },
  );
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    // The last part to need the list has gone: stop asking, and start afresh for the next.
    inFlight?.abort();
    inFlight = undefined;
    askedAt = 0;
    state = NOTHING;
  };
};

/**
 * The units for the page, asked for as BattleOps's uid on TAK; until the callsign that makes it is
 * known, or while `enabled` is false, nothing is asked and the list is simply not there yet, not failed.
 * Every part of the page that calls this shares one list and one ask. `refused` is true when TAK's last
 * answer was 401 or 403, whether or not a stored list is standing in; `failed` when there is no list at
 * all; `storedAt` when the list this browser kept stands in for TAK's; `builtIn` when TAK says no setup
 * is published; `areasOn` is false when an admin switched the drone plugin's corridors off.
 */
export const useUnits = (
  enabled = true,
): UnitsState & {
  retry: () => void;
} => {
  const current = useSyncExternalStore(subscribe, () => state);
  const callsign = useCallsign();
  const clientUid = callsign ? takSender(callsign).uid : undefined;
  useEffect(() => {
    if (enabled && clientUid) ask(clientUid, false);
  }, [enabled, clientUid]);
  const retry = () => {
    if (clientUid) ask(clientUid, true);
  };
  return { ...current, retry };
};
