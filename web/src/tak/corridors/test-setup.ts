import { crc32 } from "node:zlib";
import { strToU8, zipSync } from "fflate";

/** Setups and downloads as OpenDefence Main writes them, for the tests of reading them. */

export const COMPANY = "10031000151211000000";
export const PLATOON = "10031000141211000000";
export const EMPTY_PALETTES =
  "odmain_palette_enemy\nodmain_palette_unknown\nodmain_palette_neutral\nodmain_palette_friendly";
export const ORBAT = `k|1K|${COMPANY}|\nk-j1|1J|${PLATOON}|k\nk-j1-r1|1R|${PLATOON}|k-j1`;

export const crc = (rest: string) => crc32(rest).toString(16).padStart(8, "0");

type Meta = { format?: string; sum?: string; version?: string; at?: string; setupId?: string };

/** A meta line over `rest`, which its checksum covers. */
export const signed = (
  rest: string,
  { format = "1", sum, version = "14", at = "1792245720", setupId = "ab12cd34" }: Meta = {},
) => `${format}|${version}|${at}|OMEGA|${setupId}|${sum ?? crc(rest)}\n${rest}`;

/** A published setup: the ORBAT, empty favourites, and whatever `tail` adds after them. */
export const published = (orbat = ORBAT, { tail = "", ...meta }: Meta & { tail?: string } = {}) =>
  signed(`odmain_orbat\n${orbat}\n${EMPTY_PALETTES}${tail}`, meta);

/** A 20-digit unit code, from the fields the plugin reads; the defaults make a friendly platoon. */
export const code = (
  over: Partial<
    Record<
      | "version"
      | "context"
      | "identity"
      | "set"
      | "status"
      | "bits"
      | "size"
      | "entity"
      | "s1"
      | "s2",
      string
    >
  > = {},
) => {
  const f = {
    version: "10",
    context: "0",
    identity: "3",
    set: "10",
    status: "0",
    bits: "0",
    size: "14",
    entity: "121100",
    s1: "00",
    s2: "00",
    ...over,
  };
  return `${f.version}${f.context}${f.identity}${f.set}${f.status}${f.bits}${f.size}${f.entity}${f.s1}${f.s2}`;
};

export const zipOf = (text: string) =>
  zipSync({ "file0/odmain-setup.txt": strToU8(text) }) as Uint8Array<ArrayBuffer>;

export const zipWith = (files: Record<string, Uint8Array>) =>
  zipSync(files) as Uint8Array<ArrayBuffer>;
