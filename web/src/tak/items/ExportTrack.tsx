import type { TakItem } from "../cot.ts";
import { download } from "../download.ts";
import { labelOf } from "../items.ts";
import { fetchHistory } from "../rest.ts";
import { DAY_MS } from "../store.ts";
import { historyTrack, trackToCsv, trackToGpx, trackToKml } from "../track-export.ts";
import { trackColor, type TrackPoint } from "../tracks.ts";

// ponytail: one request for the whole span; a fast reporter over a week is a large download.
export const HISTORY_MS = 7 * DAY_MS;

/** A track to save: whose, in what colour, and where it went. */
export type SavedTrack = { uid: string; name: string; color: string; points: TrackPoint[] };

const FORMATS = {
  gpx: {
    type: "application/gpx+xml",
    build: (t: SavedTrack) => trackToGpx(t.name, t.points),
  },
  kml: {
    type: "application/vnd.google-earth.kml+xml",
    build: (t: SavedTrack) => trackToKml(t.name, t.color, t.points),
  },
  csv: { type: "text/csv", build: (t: SavedTrack) => trackToCsv(t.uid, t.name, t.points) },
};

export type TrackFormat = keyof typeof FORMATS;
export const TRACK_FORMATS = Object.keys(FORMATS) as TrackFormat[];

export const downloadTrack = (track: SavedTrack, format: TrackFormat) => {
  const { type, build } = FORMATS[format];
  download(new Blob([build(track)], { type }), `${track.name} track.${format}`);
};

/** TAK's stored reports of `uid` over the last `ms`, as a track; throws with a reason to show. */
export const loadHistoryTrack = async (uid: string, ms = HISTORY_MS): Promise<TrackPoint[]> => {
  try {
    return historyTrack(await fetchHistory(uid, Math.ceil(ms / 1000)));
  } catch (err) {
    console.warn("TAK track history failed", err);
    throw new Error("TAK's history couldn't be loaded", { cause: err });
  }
};

/** Downloads where the item has been over TAK's stored history of it; throws with a reason to show. */
export const exportTrack = async (item: TakItem, format: TrackFormat) => {
  const points = await loadHistoryTrack(item.uid);
  if (points.length < 2) throw new Error("TAK has no movement stored for this item");
  downloadTrack({ uid: item.uid, name: labelOf(item), color: trackColor(item), points }, format);
};
