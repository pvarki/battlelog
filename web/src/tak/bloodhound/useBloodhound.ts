import { notifications } from "@mantine/notifications";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Position, TakItem } from "../cot.ts";
import { anchorOf, hasPosition, labelOf } from "../items.ts";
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

const paintLine = (map: MapLibreMap, eta: number | undefined, tick: number) => {
  if (map.getLayer(LINE)) map.setPaintProperty(LINE, "line-color", lineColor(eta, tick));
};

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
  // A contact that lost its fix reports 0,0: nothing to measure to until it has one again.
  const at = item && hasPosition(item) ? anchorOf(item) : undefined;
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
      // No fade: the black flash fills its whole tick, as ATAK's does.
      paint: {
        "line-color": LINE_COLORS.outer,
        "line-color-transition": { duration: 0 },
        "line-width": 3,
      },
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
    void source?.setData({
      type: "FeatureCollection",
      features: ends
        ? [{ type: "Feature", geometry: { type: "LineString", coordinates: ends }, properties: {} }]
        : [],
    });
  }, [map, active, fromLon, fromLat, toLon, toLat]);

  const eta = info?.eta;
  const flashing = eta !== undefined && eta <= FLASH_ETA_S;
  // Read by the blink timer, which runs on while fixes update the ETA.
  const etaNow = useRef(eta);
  const tick = useRef(1);
  useEffect(() => {
    etaNow.current = eta;
    if (map) paintLine(map, eta, tick.current);
  });
  useEffect(() => {
    if (!map || !active || !flashing || reducedMotion()) return;
    const id = setInterval(() => {
      tick.current += 1;
      paintLine(map, etaNow.current, tick.current);
    }, FLASH_TICK_MS);
    return () => clearInterval(id);
  }, [map, active, flashing]);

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
