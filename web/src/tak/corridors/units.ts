import { useCallback, useEffect, useState } from "react";
import { takSender, useCallsign } from "../identity.ts";
import { takGetBytes, TakRequestError } from "../rest.ts";
import { unzipCapped } from "../zip.ts";

/**
 * The units a corridor can be for. OpenDefence Main, an ATAK plugin, publishes its order of
 * battle on TAK Server as the tool profile `odmain-setup` (its contract/setup.md); BattleLog
 * reads the same list and shows each unit as its path, e.g. "1K / 1J".
 */
export type Unit = { id: string; path: string; parent?: string };

const PROFILE = "/Marti/api/device/profile/tool/odmain-setup";
const STORED = "battlelog.tak.units";

// The plugin's own limits: a profile download holds at most 16 entries, 4 MiB unpacked, 512 KiB each.
const MAX_ENTRIES = 16;
const MAX_ZIP_BYTES = 4 * 1_048_576;
const MAX_ENTRY_BYTES = 512 * 1024;
const MAX_TEXT = 136 * 1024;
const MAX_LINE = 256;
const MAX_LABEL = 24;
const MAX_UNITS = 500;

const ID = /^[A-Za-z0-9._-]{1,32}$/;
const NUMBER = /^(0|[1-9][0-9]{0,17})$/;
// A label has no `|`, control or format characters, and nothing outside the Basic Multilingual Plane.
const NOT_LABEL = /[|\p{Cc}\p{Cf}\p{Cs}\u{10000}-\u{10FFFF}]/u;
// A friendly land unit in APP-6D: identity 3, symbol set 10.
const FRIENDLY_LAND_UNIT = /^[0-9]{3}3(10)[0-9]{14}$/;

// A stored path may hold " / " but no control or format characters.
const NOT_PATH = /[\p{Cc}\p{Cf}\p{Cs}]/u;

const isLabel = (text: string) =>
  text.length >= 1 && text.length <= MAX_LABEL && !NOT_LABEL.test(text);

/** Where the main plugin's `FINNISH_RIFLE_COMPANY` stands when no setup is published. */
const builtIn = (): Unit[] => {
  const units: Unit[] = [{ id: "k", path: "1K" }];
  const add = (id: string, designation: string, parent: string) =>
    units.push({
      id,
      path: `${units.find((u) => u.id === parent)?.path} / ${designation}`,
      parent,
    });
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
  return units;
};

/** One Finnish rifle company (jääkärikomppania), what phones use until a setup is published. */
export const BUILT_IN_UNITS: Unit[] = builtIn();

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes: Uint8Array): string => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
};

const columns = (line: string, count: number): string[] => {
  const fields = line.length <= MAX_LINE ? line.split("|") : [];
  if (fields.length !== count) throw new Error(`setup line is not ${count} fields`);
  return fields.map((field) => field.trim());
};

/**
 * The units of a published ODMain setup, root first with parents before children. Only the meta
 * line, the checksum and `odmain_orbat` are judged: sections after the ORBAT may be ones a later
 * plugin writes. Throws on any violation of the contract.
 */
export const parseSetup = (text: string): Unit[] => readSetup(text).units;

/** What SetupInbox.ORDER ranks a setup by, from its meta line. */
type Meta = {
  version: string;
  published: string;
  publisher: string;
  setupId: string;
  checksum: string;
};

const readSetup = (text: string): { units: Unit[]; meta: Meta } => {
  if (text.length > MAX_TEXT) throw new Error("setup is too long");
  const lines = text.split("\n");
  const [format, version, published, publisher, setupId, checksum] = columns(lines[0] as string, 6);
  if (
    format !== "1" ||
    !NUMBER.test(version as string) ||
    !NUMBER.test(published as string) ||
    !isLabel(publisher as string) ||
    !/^[a-z0-9]{8}$/.test(setupId as string)
  )
    throw new Error("setup meta line is not format 1");
  const meta = {
    version: version as string,
    published: published as string,
    publisher: publisher as string,
    setupId: setupId as string,
    checksum: checksum as string,
  };
  const rest = lines.slice(1);
  if (crc32(new TextEncoder().encode(rest.join("\n"))) !== checksum)
    throw new Error("setup checksum doesn't match");
  if (rest[0] !== "odmain_orbat") throw new Error("setup has no ORBAT");
  const orbat: string[] = [];
  for (const line of rest.slice(1)) {
    if (!line.includes("|")) break;
    orbat.push(line);
  }
  if (orbat.length < 1 || orbat.length > MAX_UNITS)
    throw new Error(`setup ORBAT has ${orbat.length} units`);
  const units: Unit[] = [];
  const byId = new Map<string, Unit>();
  for (const line of orbat) {
    const [id, designation, code, parent] = columns(line, 4) as [string, string, string, string];
    if (!ID.test(id) || !isLabel(designation) || designation.includes("/"))
      throw new Error(`setup unit ${id} is not valid`);
    if (!FRIENDLY_LAND_UNIT.test(code)) throw new Error(`setup unit ${id} isn't a friendly unit`);
    if (byId.has(id)) throw new Error(`setup lists unit ${id} twice`);
    const above = parent === "" ? undefined : byId.get(parent);
    if (parent !== "" && !above) throw new Error(`setup unit ${id} comes before its parent`);
    const unit: Unit = above
      ? { id, path: `${above.path} / ${designation}`, parent }
      : { id, path: designation };
    units.push(unit);
    byId.set(id, unit);
  }
  return { units, meta };
};

const readStored = (): Unit[] | undefined => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORED) ?? "null");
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
  } catch {
    return undefined;
  }
};

/** The last good list this browser kept, without asking TAK; undefined when there is none. */
export const storedUnits = (): Unit[] | undefined => readStored();

const store = (units: Unit[]) => {
  try {
    localStorage.setItem(STORED, JSON.stringify(units));
  } catch {
    // storage full or blocked: the list just isn't kept for next time
  }
};

// Numbers of up to 18 digits with no leading zero, which a JS number can't hold exactly.
const byNumber = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The plugin's SetupInbox.ORDER: version, then published, publisher, setup id and checksum. */
const byOrder = (a: Meta, b: Meta) =>
  byNumber(a.version, b.version) ||
  byNumber(a.published, b.published) ||
  byText(a.publisher, b.publisher) ||
  byText(a.setupId, b.setupId) ||
  byText(a.checksum, b.checksum);

/**
 * TAK's download holds every file ever published to the profile, so, as the plugin does, take the
 * setup that ORDER puts last among those that can be read. A file that can't be is skipped; only
 * a download with none readable fails.
 */
const setupFrom = (zip: Uint8Array): Unit[] => {
  let entries = 0;
  const files = unzipCapped(
    zip,
    ({ name }) => {
      if (++entries > MAX_ENTRIES) throw new Error("setup zip has too many entries");
      return /^file[0-9]+\/odmain-setup\.txt$/.test(name);
    },
    { maxEntryBytes: MAX_ENTRY_BYTES, maxTotalBytes: MAX_ZIP_BYTES },
  );
  let best: { units: Unit[]; meta: Meta } | undefined;
  const found = Object.values(files);
  for (const file of found) {
    try {
      const read = readSetup(new TextDecoder("utf-8", { fatal: true }).decode(file));
      if (!best || byOrder(read.meta, best.meta) > 0) best = read;
    } catch {
      // unreadable: counted below, not fatal
    }
  }
  if (!best) {
    throw new Error(
      found.length === 0
        ? "setup zip has no odmain-setup.txt"
        : `no readable setup: ${found.length} found, ${found.length} couldn't be read`,
    );
  }
  return best.units;
};

type Loaded = { units: Unit[]; refused: boolean };

/** How long TAK gets to send the unit list before a stored one is used instead. */
export const UNITS_WAIT_MS = 15_000;

const load = async (clientUid: string, signal?: AbortSignal): Promise<Loaded> => {
  // TAK's tool-profile endpoint wants to know which client is asking, as OpenDefence Main tells it.
  const path = `${PROFILE}?${new URLSearchParams({ clientUid })}`;
  let failure: Error;
  let refused = false;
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
    if (status === 204 || status === 404) return { units: [...BUILT_IN_UNITS], refused: false };
    if (status < 200 || status >= 300) {
      refused = status === 401 || status === 403;
      failure = new TakRequestError(path, status);
    } else {
      const units = setupFrom(bytes);
      store(units);
      return { units, refused: false };
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    failure = err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  const units = readStored();
  if (!units) throw failure;
  return { units, refused };
};

/** The units on TAK Server; else the last good list; else (TAK or its setup failing) throws. */
export const loadUnits = async (clientUid: string): Promise<Unit[]> =>
  (await load(clientUid)).units;

/**
 * The units for a form, asked for as BattleLog's uid on TAK; until the callsign that makes it is
 * known nothing is asked and the list is simply not there yet, not failed. `refused` is true when
 * TAK's last answer was 401 or 403, whether or not a stored list is standing in; `failed` when
 * there is no list at all.
 */
export const useUnits = (): {
  units?: Unit[];
  failed: boolean;
  refused: boolean;
  retry: () => void;
} => {
  const [state, setState] = useState<{ units?: Unit[]; failed: boolean; refused: boolean }>({
    failed: false,
    refused: false,
  });
  const [attempt, setAttempt] = useState(0);
  const callsign = useCallsign();
  const clientUid = callsign ? takSender(callsign).uid : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is what a retry changes
  useEffect(() => {
    if (!clientUid) return;
    const abort = new AbortController();
    load(clientUid, abort.signal).then(
      ({ units, refused }) => setState({ units, failed: false, refused }),
      (err: unknown) => {
        if (abort.signal.aborted) return;
        console.warn(
          `TAK unit list failed to load: ${err instanceof Error ? err.message : String(err)}`,
          err,
        );
        const status = err instanceof TakRequestError ? err.status : 0;
        setState({ failed: true, refused: status === 401 || status === 403 });
      },
    );
    return () => abort.abort();
  }, [attempt, clientUid]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
};

/** A unit as shown to people: its path, or the raw id when it isn't in the list. */
export const unitLabel = (units: Unit[] | undefined, id: string): string =>
  units?.find((unit) => unit.id === id)?.path ?? id;
