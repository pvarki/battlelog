import { unzipCapped } from "../zip.ts";
import { fold, isFeedName, isWhitespace } from "./net-text.ts";

/**
 * OpenDefence Main, an ATAK plugin, publishes its setup on TAK Server as the tool profile
 * `odmain-setup` (its contract/setup.md): the order of battle the units come from, each side's
 * favourites and a few settings. This reads that text and the zip TAK sends it in, as the plugin
 * does: a setup the plugin refuses is one no phone uses, so BattleOps must not use it either.
 */

/** A unit of the order of battle. `path` is how the plugin writes it (`2R/1J`), see `labelled`. */
export type Unit = { id: string; path: string; parent?: string };

/** What the plugin ranks setups by, from the meta line. */
export type Meta = {
  version: string;
  published: string;
  publisher: string;
  setupId: string;
  checksum: string;
};

/** What a published setup tells BattleOps. */
export type Setup = {
  units: Unit[];
  meta: Meta;
  /** The Quotas and corridors setting of the drone plugin: false when an admin set it Off. */
  areasOn: boolean;
};

// The plugin's own limits: a profile download holds at most 16 entries, 4 MiB unpacked, 512 KiB each.
const MAX_ENTRIES = 16;
export const MAX_ZIP_BYTES = 4 * 1_048_576;
const MAX_ENTRY_BYTES = 512 * 1024;
const MAX_TEXT = 136 * 1024;
const MAX_LINE = 256;
const MAX_LABEL = 24;
const MAX_UNITS = 500;
const MAX_FAVOURITES = 12;
const MAX_TARGETS = 20;
const MAX_FEEDS = 64;
const MAX_PLUGIN_SETTINGS = 32;

const ID = /^[A-Za-z0-9._-]{1,32}$/;
const NUMBER = /^(0|[1-9][0-9]{0,17})$/;
const SETUP_ID = /^[a-z0-9]{8}$/;
const HOURS = /^[1-9][0-9]{0,2}$/;
// A label has no `|`, control or format characters, and nothing outside the Basic Multilingual Plane.
const NOT_LABEL = /[|\p{Cc}\p{Cf}\p{Cs}\u{10000}-\u{10FFFF}]/u;
const PROVIDER = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/;
const SETTING = /^[a-z][a-z0-9-]{0,15}$/;
const VALUE = /^[a-z0-9-]{1,16}$/;
// ODMain's own files only: `file<N>/odmain-setup.txt`, N of 1 to 9 digits.
const ENTRY = /^file[0-9]{1,9}\/odmain-setup\.txt$/;

const isLabel = (text: string) =>
  text.length >= 1 && text.length <= MAX_LABEL && !NOT_LABEL.test(text);

// Kotlin's `trim()`, which the plugin trims fields with, strips what `isWhitespace` says; JavaScript's
// `trim()` also strips U+FEFF, which would turn a byte order mark that the plugin refuses into a setup that reads.
const trimmed = (text: string) => {
  let from = 0;
  let to = text.length;
  while (from < to && isWhitespace(text.charAt(from))) from++;
  while (to > from && isWhitespace(text.charAt(to - 1))) to--;
  return text.slice(from, to);
};

/** The fields of a line, trimmed, as the plugin reads the meta line. */
const columns = (line: string, count: number): string[] => {
  const fields = line.length <= MAX_LINE ? line.split("|") : [];
  if (fields.length !== count) throw new Error(`setup line is not ${count} fields`);
  return fields.map(trimmed);
};

/**
 * The fields of a line as the plugin writes it. Its checksum covers the text it would write back, so
 * a line with blanks around a field is one that this checksum, made over the text as it stands, can't vouch for.
 */
const exactly = (line: string, count: number): string[] => {
  const fields = line.length <= MAX_LINE ? line.split("|") : [];
  if (fields.length !== count) throw new Error(`setup line is not ${count} fields`);
  if (fields.some((field) => field !== trimmed(field)))
    throw new Error("setup has blanks around a field");
  return fields;
};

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

// What a symbol set carries, as the plugin draws it (MilSymbol.kt): the headquarters, task force and
// dummy bits of digit 8, whether it has a size, and the sector modifiers it knows in each sector.
type SymbolSet = { bits: number; size: boolean; sectors: [string[], string[]] };
const SYMBOL_SETS: Record<string, SymbolSet> = {
  "01": {
    bits: 1,
    size: false,
    sectors: [
      ["01", "02", "03", "16", "18", "23"],
      ["07", "08", "09", "10"],
    ],
  },
  "10": {
    bits: 7,
    size: true,
    sectors: [
      ["58", "61", "14", "20"],
      ["01", "42", "51", "77"],
    ],
  },
  "11": { bits: 0, size: true, sectors: [["09", "14"], ["01"]] },
  "15": { bits: 1, size: false, sectors: [["16"], ["05", "08"]] },
  "25": { bits: 0, size: false, sectors: [[], []] },
};
const SIZES = new Set(["00", "11", "12", "13", "14", "15", "16", "17", "18"]);
const FRIEND = "3";
const LAND_UNIT = "10";
// Each side's favourites: its section's key and the identity digit its codes carry.
const FAVOURITES: [string, string][] = [
  ["odmain_palette_enemy", "6"],
  ["odmain_palette_unknown", "1"],
  ["odmain_palette_neutral", "4"],
  ["odmain_palette_friendly", FRIEND],
];

/**
 * Whether a 20-digit code is one the plugin draws, as `parseSidc` reads it, in the form it keeps (version 10):
 * version and context, the identity, a symbol set it has, status, the bits its set carries, a size only
 * where the set has one, and sector modifiers of the set. Other forms are ones the plugin would write back
 * differently, which its checksum is made over.
 */
const isSymbol = (code: string, identity: string, sets: string[]): boolean => {
  if (!/^100[0-9]{17}$/.test(code) || code.charAt(3) !== identity) return false;
  const set = code.slice(4, 6);
  const rule = SYMBOL_SETS[set];
  if (!rule || !sets.includes(set) || !"014".includes(code.charAt(6))) return false;
  const bits = Number(code.charAt(7));
  if (bits > 7 || (bits & ~rule.bits) !== 0) return false;
  const size = code.slice(8, 10);
  if (!SIZES.has(size) || (size !== "00" && !rule.size)) return false;
  return [16, 18].every((at, i) => {
    const sector = code.slice(at, at + 2);
    return sector === "00" || (rule.sectors[i] as string[]).includes(sector);
  });
};

type Row = { id: string; designation: string; parent?: string };

/**
 * The units as the plugin writes them (Orbat.label): the unit's designation, then each unit above it,
 * joined by `/`, as in `2R/1J`. The one unit at the top is left out, except for itself; with several at
 * the top every label names its whole chain.
 */
export const labelled = (rows: Row[]): Unit[] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const single = rows.filter((row) => row.parent === undefined).length === 1;
  return rows.map(({ id, designation, parent }) => {
    const names = [designation];
    for (let above = parent; above !== undefined && names.length <= rows.length;) {
      const row = byId.get(above);
      if (!row) break;
      names.push(row.designation);
      above = row.parent;
    }
    const shown = single && names.length > 1 ? names.slice(0, -1) : names;
    return parent === undefined
      ? { id, path: shown.join("/") }
      : { id, path: shown.join("/"), parent };
  });
};

// Every unit depth first from the top, each unit's units in the order given: the order the plugin writes.
const depthFirst = (rows: Row[]): string[] => {
  const under = new Map<string | undefined, Row[]>();
  for (const row of rows) under.set(row.parent, [...(under.get(row.parent) ?? []), row]);
  const out: string[] = [];
  const walk = (parent: string | undefined) => {
    for (const row of under.get(parent) ?? []) {
      out.push(row.id);
      walk(row.id);
    }
  };
  walk(undefined);
  return out;
};

const unitsOf = (lines: string[]): Unit[] => {
  if (lines.length < 1 || lines.length > MAX_UNITS)
    throw new Error(`setup ORBAT has ${lines.length} units`);
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const [id, designation, code, parent] = exactly(line, 4) as [string, string, string, string];
    if (!ID.test(id) || !isLabel(designation) || designation.includes("/"))
      throw new Error("setup unit is not valid");
    if (!isSymbol(code, FRIEND, [LAND_UNIT])) throw new Error("setup unit isn't a friendly unit");
    if (seen.has(id)) throw new Error("setup lists a unit twice");
    if (parent !== "" && !seen.has(parent)) throw new Error("setup unit comes before its parent");
    seen.add(id);
    rows.push(parent === "" ? { id, designation } : { id, designation, parent });
  }
  if (depthFirst(rows).some((id, i) => id !== rows[i]?.id))
    throw new Error("setup units are not listed depth first");
  return labelled(rows);
};

const checkFavourites = (lines: string[], identity: string) => {
  if (lines.length > MAX_FAVOURITES) throw new Error("setup has too many favourites");
  for (const line of lines) {
    const [code, label] = exactly(line, 2) as [string, string];
    if (!isSymbol(code, identity, Object.keys(SYMBOL_SETS)) || !isLabel(label))
      throw new Error("setup favourite is not valid");
  }
};

// Only `stale_hours|<1 to 720>`, and only when it isn't the default 24.
const checkSettings = (lines: string[]) => {
  const hours = lines.length === 1 ? (lines[0] as string).replace(/^stale_hours\|/, "") : "";
  if (!HOURS.test(hours) || Number(hours) > 720 || Number(hours) === 24)
    throw new Error("setup settings are not valid");
};

// ATAK's own roles as the plugin's Send to… offers them (`Roles.ATAK`); no other is a target.
const ROLES = ["HQ", "Team Lead", "Forward Observer", "RTO", "Sniper", "Medic", "K9"];

/** The usual targets, `<unit or *>|feed|<name>` or `|role|<role>`; resolves to the feeds they name, in order. */
const checkTargets = (lines: string[], ids: Set<string>): string[] => {
  if (lines.length > MAX_TARGETS || new Set(lines).size !== lines.length)
    throw new Error("setup has too many or repeated usual targets");
  const feeds: string[] = [];
  for (const line of lines) {
    const [unit, kind, name] = exactly(line, 3) as [string, string, string];
    // `Target.of`: a feed name Send to… shows, or a role it offers.
    const target = kind === "feed" ? isFeedName(name) : kind === "role" && ROLES.includes(name);
    if (!(unit === "*" || ids.has(unit)) || !target)
      throw new Error("setup usual target is not valid");
    if (kind === "feed") feeds.push(name);
  }
  return feeds;
};

/**
 * The feeds to follow, `<unit or *>|<feed name>`. `usual` are the usual targets' feeds: no name here may look
 * like one of them (`fold` alike) without being exactly it, and no two different names here may look alike,
 * since nothing would tell them apart.
 */
const checkFeeds = (lines: string[], ids: Set<string>, usual: string[]) => {
  if (lines.length > MAX_FEEDS || new Set(lines).size !== lines.length)
    throw new Error("setup has too many or repeated feeds to follow");
  const names = new Set<string>();
  for (const line of lines) {
    const [unit, name] = exactly(line, 2) as [string, string];
    if (!(unit === "*" || ids.has(unit)) || !isFeedName(name))
      throw new Error("setup feed to follow is not valid");
    names.add(name);
  }
  if (new Set([...names].map(fold)).size !== names.size)
    throw new Error("setup has two feeds to follow with names that look alike");
  const usualFolds = new Map<string, Set<string>>();
  for (const name of usual)
    usualFolds.set(fold(name), (usualFolds.get(fold(name)) ?? new Set()).add(name));
  for (const name of names)
    for (const like of usualFolds.get(fold(name)) ?? [])
      if (like !== name)
        throw new Error("setup has a feed to follow that looks like a usual target");
};

/** Each plugin's own settings, `provider|setting|value`, one value each, in order of provider and setting. */
const pluginSettingsOf = (lines: string[]): [string, string, string][] => {
  if (lines.length > MAX_PLUGIN_SETTINGS) throw new Error("setup has too many plugin settings");
  const settings = lines.map((line) => {
    const fields = exactly(line, 3) as [string, string, string];
    if (
      fields[0].length > 48 ||
      !PROVIDER.test(fields[0]) ||
      !SETTING.test(fields[1]) ||
      !VALUE.test(fields[2])
    )
      throw new Error("setup plugin setting is not valid");
    return fields;
  });
  const key = ([provider, setting]: string[]) => `${provider}\n${setting}`;
  if (settings.some((s, i) => i > 0 && key(settings[i - 1] as string[]) >= key(s)))
    throw new Error("setup plugin settings are not in order, each once");
  return settings;
};

/** The drone plugin's id on ODMain's bus and in `odmain_plugins`, and its one setting. */
const UAVOPS = "fi.opendefence.atak.uavops";
const QUOTAS = "quotas";

// The sections after the meta line, in the order the plugin writes them; the last four may be left out.
const KEYS = [
  "odmain_orbat",
  ...FAVOURITES.map(([key]) => key),
  "odmain_settings",
  "odmain_send_to",
  "odmain_feeds",
  "odmain_plugins",
];
const REQUIRED = KEYS.slice(0, 5);
const OPTIONAL = new Set(KEYS.slice(5));

/**
 * The lines of each section: every key once and in order, optional ones only where they hold something,
 * and no line before the first key, blank, or unknown (Setup.fromCanonical).
 */
const sectionsOf = (lines: string[]): Map<string, string[]> => {
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  let next = 0;
  for (const line of lines) {
    if (line.includes("|")) {
      if (!current) throw new Error("setup has a line before its first key");
      current.push(line);
      continue;
    }
    const at = KEYS.indexOf(line);
    if (at < next || KEYS.slice(next, at).some((key) => !OPTIONAL.has(key)))
      throw new Error("setup has a key that is blank, unknown, repeated or out of order");
    next = at + 1;
    current = [];
    sections.set(line, current);
  }
  if (!REQUIRED.every((key) => sections.has(key))) throw new Error("setup lacks a section");
  return sections;
};

/**
 * What a published setup tells BattleOps, read as strictly as the plugin reads it: the plugin refuses
 * a setup whole for a key out of order, repeated, missing or unknown, any line it would skip, a field
 * out of range or a checksum that doesn't match, and then every phone stays on the setup it had. Throws
 * on any of that.
 */
export const readSetup = (text: string): Setup => {
  if (text.length > MAX_TEXT) throw new Error("setup is too long");
  const lines = text.split("\n");
  const [format, version, published, publisher, setupId, checksum] = columns(lines[0] as string, 6);
  if (
    format !== "1" ||
    !NUMBER.test(version as string) ||
    !NUMBER.test(published as string) ||
    !isLabel(publisher as string) ||
    !SETUP_ID.test(setupId as string)
  )
    throw new Error("setup meta line is not format 1");
  const rest = lines.slice(1);
  if (crc32(new TextEncoder().encode(rest.join("\n"))) !== checksum)
    throw new Error("setup checksum doesn't match");
  const sections = sectionsOf(rest);
  const section = (key: string) => sections.get(key) as string[];
  const units = unitsOf(section("odmain_orbat"));
  const ids = new Set(units.map((unit) => unit.id));
  for (const [key, identity] of FAVOURITES) checkFavourites(section(key), identity);
  // An optional section is there only with a line in it.
  for (const key of OPTIONAL)
    if (sections.get(key)?.length === 0) throw new Error("setup has an empty section");
  if (sections.has("odmain_settings")) checkSettings(section("odmain_settings"));
  const usual = sections.has("odmain_send_to") ? checkTargets(section("odmain_send_to"), ids) : [];
  if (sections.has("odmain_feeds")) checkFeeds(section("odmain_feeds"), ids, usual);
  const plugins = sections.has("odmain_plugins") ? pluginSettingsOf(section("odmain_plugins")) : [];
  return {
    units,
    meta: {
      version: version as string,
      published: published as string,
      publisher: publisher as string,
      setupId: setupId as string,
      checksum: checksum as string,
    },
    // With no line that names it the setting is On, as it is on a phone.
    areasOn: !plugins.some(([p, s, v]) => p === UAVOPS && s === QUOTAS && v === "off"),
  };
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
 * a download with none readable fails. As in the plugin, every entry counts against the caps on how
 * many there are and how much they unpack to, whatever it is named, and a download past one is refused whole.
 */
export const setupFrom = (zip: Uint8Array): Setup => {
  let entries = 0;
  const files = unzipCapped(
    zip,
    () => {
      if (++entries > MAX_ENTRIES) throw new Error("setup zip has too many entries");
      return true;
    },
    { maxEntryBytes: MAX_ENTRY_BYTES, maxTotalBytes: MAX_ZIP_BYTES },
  );
  let best: Setup | undefined;
  const found = Object.entries(files).filter(([name]) => ENTRY.test(name));
  for (const [, file] of found) {
    try {
      // The byte order mark stays, as it does in the plugin: its setup then fails to read.
      const read = readSetup(
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(file),
      );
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
  return best;
};
