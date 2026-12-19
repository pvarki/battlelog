// @vitest-environment happy-dom
import { expect, test } from "vitest";
import type { CotEvent } from "./protocol/cot-event.ts";
import { historyTrack, trackToCsv, trackToGpx, trackToKml } from "./track-export.ts";

const report = (time: number, lon: number, lat = 60) => ({ time, lon, lat }) as CotEvent;

test("history becomes one time-ordered track without no-fix reports or repeats", () => {
  const track = historyTrack([report(3, 25.2), report(1, 25), report(2, 0, 0), report(3, 25.2)]);
  expect(track).toEqual([
    { position: [25, 60], time: 1 },
    { position: [25.2, 60], time: 3 },
  ]);
});

test("GPX carries every point with its time", () => {
  const gpx = trackToGpx("Alpha <1>", [{ position: [25.5, 60.25], time: Date.UTC(2026, 0, 2) }]);
  const doc = new DOMParser().parseFromString(gpx, "application/xml");
  expect(doc.querySelector("trk > name")?.textContent).toBe("Alpha <1>");
  const point = doc.querySelector("trkpt");
  expect([point?.getAttribute("lat"), point?.getAttribute("lon")]).toEqual(["60.25", "25.5"]);
  expect(point?.querySelector("time")?.textContent).toBe("2026-01-02T00:00:00.000Z");
});

test("KML draws the track as a line", () => {
  const kml = trackToKml("Alpha", "#00ffff", [
    { position: [25, 60], time: 1 },
    { position: [25.1, 60], time: 2 },
  ]);
  expect(kml).toContain("<LineString><coordinates>25,60 25.1,60</coordinates></LineString>");
});

test("CSV has ATAK's columns, a row per point", () => {
  const csv = trackToCsv("u1", "Alpha, 2", [{ position: [25.5, 60.25], time: 1000 }]);
  const [header, row] = csv.split("\n");
  expect(header?.split(", ")).toHaveLength(13);
  expect(row).toBe('"u1","Alpha, 2",1000,60.25,25.5,,,,,,,,"MakePoint(25.5, 60.25, 4326)"');
});

test("a callsign that looks like a formula stays text", () => {
  const row = trackToCsv("u1", "=HYPERLINK(1)", [{ position: [25, 60], time: 1 }]).split("\n")[1];
  expect(row?.startsWith(`"u1","'=HYPERLINK(1)",`)).toBe(true);
  const broken = trackToCsv("u1", "A\r\n=1", [{ position: [25, 60], time: 1 }]).split("\n");
  expect(broken).toHaveLength(2);
  expect(broken[1]?.startsWith(`"u1","A =1",`)).toBe(true);
});
