import { notifications } from "@mantine/notifications";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Position, TakItem } from "../cot.ts";
import { anchorOf, labelOf } from "../items.ts";
import {
  FLASH_ETA_S,
  FLASH_TICK_MS,
  gotoWaypoint,
  LINE_COLORS,
  lineColor,
  readout,
  type Tracker,
} from "./bloodhound.ts";

const SOURCE = "tak-bloodhound";
const LINE = "tak-bloodhound-line";
const CASING = "tak-bloodhound-casing";

/** An item followed by uid, or the GOTO waypoint a map tap dropped. */
export type BloodhoundTarget = { uid: string } | { waypoint: TakItem };

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * ATAK's Bloodhound: a line from the user's own position to a target, coloured
 * by the ETA at the user's speed, and the readout for its HUD.
 */
export const useBloodhound = (
  map: MapLibreMap | undefined,
  tracker: Tracker | undefined,
  items: TakItem[],
) => {
  const [target, setTarget] = useState<BloodhoundTarget>();
  const item =
    target && ("uid" in target ? items.find((i) => i.uid === target.uid) : target.waypoint);
  const at = item && anchorOf(item);
  const info = tracker && at ? readout(tracker, at) : undefined;
  const active = !!target;

  // ATAK ends Bloodhound when its target is removed.
  const targetGone = active && !item;
  useEffect(() => {
    if (!targetGone) return;
    notifications.show({ message: "Bloodhound stopped: the target is no longer on the map" });
    setTarget(undefined);
  }, [targetGone]);

  useEffect(() => {
    if (!map || !active) return;
    map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: CASING,
      type: "line",
      source: SOURCE,
      layout: { "line-cap": "round" },
      paint: { "line-color": "#000000", "line-width": 5, "line-opacity": 0.6 },
    });
    map.addLayer({
      id: LINE,
      type: "line",
      source: SOURCE,
      layout: { "line-cap": "round" },
      paint: { "line-color": LINE_COLORS.outer, "line-width": 3 },
    });
    return () => {
      map.removeLayer(LINE);
      map.removeLayer(CASING);
      map.removeSource(SOURCE);
    };
  }, [map, active]);

  const from = tracker?.position;
  const [fromLon, fromLat] = from ?? [];
  const [toLon, toLat] = at ?? [];
  useEffect(() => {
    const source = map?.getSource(SOURCE) as GeoJSONSource | undefined;
    const ends =
      fromLon !== undefined && toLon !== undefined
        ? [[fromLon, fromLat] as Position, [toLon, toLat] as Position]
        : undefined;
    source?.setData({
      type: "FeatureCollection",
      features: ends
        ? [{ type: "Feature", geometry: { type: "LineString", coordinates: ends }, properties: {} }]
        : [],
    });
  }, [map, active, fromLon, fromLat, toLon, toLat]);

  // Kept across ETA updates, so a fix every second doesn't restart the count before the ninth tick.
  const tick = useRef(1);
  const eta = info?.eta;
  useEffect(() => {
    if (!map || !active) return;
    const paint = () => {
      if (map.getLayer(LINE))
        map.setPaintProperty(LINE, "line-color", lineColor(eta, tick.current));
    };
    paint();
    if (eta === undefined || eta > FLASH_ETA_S || reducedMotion()) return;
    const id = setInterval(() => {
      tick.current += 1;
      paint();
    }, FLASH_TICK_MS);
    return () => clearInterval(id);
  }, [map, active, eta]);

  return {
    target,
    /** The target on the map now; undefined when it has gone. */
    item,
    name: item ? labelOf(item) : undefined,
    position: at,
    readout: info,
    /** The local GOTO waypoint, for drawing with the other items. */
    waypoint: target && "waypoint" in target ? target.waypoint : undefined,
    houndItem: (uid: string) => setTarget({ uid }),
    houndPoint: (position: Position) => {
      const waypoint = gotoWaypoint(position);
      if (waypoint) setTarget({ waypoint });
    },
    stop: () => setTarget(undefined),
  };
};

export type Bloodhound = ReturnType<typeof useBloodhound>;
