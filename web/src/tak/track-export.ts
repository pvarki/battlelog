import type { TakItem } from "./cot.ts";
import { itemsToKml } from "./plans/overlay-files.ts";
import type { CotEvent } from "./protocol/cot-event.ts";
import { escapeXml } from "./protocol/cot-xml.ts";
import { type TrackPoint, trackPointOf } from "./tracks.ts";

/** Where something has been as GPX (with times), KML (the line only) or CSV (ATAK's columns). */

/** Stored copies as one track in time order: no-fix reports and repeated times dropped. */
export const historyTrack = (events: CotEvent[]): TrackPoint[] => {
  const points = events
    .map(trackPointOf)
    .filter(({ position: [lon, lat] }) => lon !== 0 || lat !== 0)
    .sort((a, b) => a.time - b.time);
  return points.filter((point, i) => point.time !== points[i - 1]?.time);
};

export const trackToGpx = (name: string, points: TrackPoint[]): string => {
  const trkpts = points
    .map(
      ({ position: [lon, lat], time }) =>
        `<trkpt lat="${lat}" lon="${lon}"><time>${new Date(time).toISOString()}</time></trkpt>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="BattleOps" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${escapeXml(name)}</name><trkseg>${trkpts}</trkseg></trk></gpx>`;
};

/** The track as a line in `color`. */
export const trackToKml = (name: string, color: string, points: TrackPoint[]): string =>
  itemsToKml(name, [
    {
      uid: name,
      type: "u-d-f",
      callsign: name,
      time: 0,
      stale: 0,
      geometry: { type: "LineString", coordinates: points.map((p) => p.position) },
      stroke: { color, opacity: 1 },
      event: {} as TakItem["event"],
    },
  ]);

// ATAK's ExportTrackHistoryTask header; the columns BattleOps has no value for stay empty.
const CSV_HEADER =
  "UID, CallSign, TimeStamp (unix epoch), Latitude (dec deg), Longitude (dec deg), HAE Altitude (m), " +
  "Circular Error (m), Linear Error (m), Bearing, Speed (m/s), Pt Source, Alt Source, AsText(Point_Geom)";

// Callsigns come from other TAK users. Quoted, a field stays one cell where spreadsheets split on
// ";" too (as Finnish Excel does); on one line and apostrophed, it can't start a row or a formula.
const csvField = (value: string) => {
  const line = value.replace(/[\r\n]+/g, " ");
  const text = /^[=+\-@\t]/.test(line) ? `'${line}` : line;
  return `"${text.replaceAll('"', '""')}"`;
};

/** One row per point, as ATAK's Track History exports CSV. */
export const trackToCsv = (uid: string, name: string, points: TrackPoint[]): string =>
  [
    CSV_HEADER,
    ...points.map(({ position: [lon, lat], time }) =>
      [
        csvField(uid),
        csvField(name),
        time,
        lat,
        lon,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        `"MakePoint(${lon}, ${lat}, 4326)"`,
      ].join(","),
    ),
  ].join("\n");
