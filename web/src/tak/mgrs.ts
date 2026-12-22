import { inverse } from "mgrs";
import { formatCoord, parseCoord } from "./coords.ts";

// Zone 1–60 and band, 100 km square, then 4+4 (10 m) or 5+5 (1 m) digits.
const MGRS = /^(0?[1-9]|[1-5]\d|60)([C-HJ-NP-X])([A-HJ-NP-Z]{2})(\d{8}|\d{10})$/;

/**
 * A real MGRS reference at 10 m precision or finer, normalised to
 * `35VLH 4444 3333` (zone, band and square together, then easting and
 * northing); spaces and case are free. Undefined for anything else,
 * including the other coordinate formats parseCoord accepts. The point it
 * reads to must format back into the same zone, band and 100 km square, which
 * rejects squares and bands that don't exist there (`35V AA…`, `35V LA…`).
 */
export const readMgrs = (
  input: string,
): { mgrs: string; point: { lat: number; lng: number } } | undefined => {
  const compact = input.replace(/\s+/g, "").toUpperCase();
  const m = MGRS.exec(compact);
  if (!m) return undefined;
  const [, zoneText = "", band = "", square = "", digits = ""] = m;
  const zone = `${Number(zoneText)}${band}`;
  const reference = `${zone}${square}${digits}`;
  // The cell's centre: what parseCoord reads, and what is stored.
  const position = parseCoord(reference);
  if (!position || !inSameCell(reference, position, zone, square)) return undefined;
  const half = digits.length / 2;
  return {
    mgrs: `${zone}${square} ${digits.slice(0, half)} ${digits.slice(half)}`,
    point: { lat: position[1], lng: position[0] },
  };
};

/**
 * Whether some of the cell formats back into the given zone and square. Not the
 * centre alone: a cell can straddle a zone or band line, with its centre on
 * the far side (35WLR74774898 lies across 24°E), so points just inside each
 * corner are tried too. A square or band that doesn't exist in the zone has
 * none of its cell there.
 */
const inSameCell = (
  reference: string,
  [lng, lat]: [number, number],
  zone: string,
  square: string,
): boolean => {
  let box: number[];
  try {
    box = inverse(reference);
  } catch {
    return false;
  }
  const [left = lng, bottom = lat, right = lng, top = lat] = box;
  const inset = (a: number, b: number) => a + (b - a) * 0.01;
  const probes: [number, number][] = [
    [lng, lat],
    [inset(left, right), inset(bottom, top)],
    [inset(right, left), inset(bottom, top)],
    [inset(left, right), inset(top, bottom)],
    [inset(right, left), inset(top, bottom)],
  ];
  return probes.some((p) => {
    const [backZone, backSquare] = formatCoord(p, "mgrs").split(" ");
    return backZone === zone && backSquare === square;
  });
};

/** A stored target as shown: the canonical form when it reads as MGRS, else as stored. */
export const displayMgrs = (text: string): string => readMgrs(text)?.mgrs ?? text;

/** The 1 m MGRS reference of a point, normalised as readMgrs does; undefined beyond MGRS's reach. */
export const mgrsAt = ({ lat, lng }: { lat: number; lng: number }): string | undefined =>
  readMgrs(formatCoord([lng, lat], "mgrs"))?.mgrs;
