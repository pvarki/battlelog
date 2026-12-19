import {
  type GeoJSONSource,
  type Map as MapLibreMap,
  type MapMouseEvent,
  Marker,
} from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Position, TakItem } from "../cot.ts";
import type { Cursor } from "../map/cursor.ts";
import { uidsAt } from "../map/selection.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";
import {
  endAt,
  type PositionOf,
  positionOfEnd,
  type RabEnd,
  type RabLine,
  readingOf,
} from "./rab.ts";

const SOURCE = "tak-rab";
const CASING = "tak-rab-casing";
const LINE = "tak-rab-line";
const ENDS = "tak-rab-ends";
/** ATAK's R&B orange: the temporary line, apart from the red of kept ones. */
export const RAB_ORANGE = "#ff8c1a";
/** How near my own marker a click attaches the end to me. */
const SELF_SNAP_PX = 20;

const empty = { type: "FeatureCollection" as const, features: [] };

const addLayers = (map: MapLibreMap) => {
  map.addSource(SOURCE, { type: "geojson", data: empty });
  map.addLayer({
    id: CASING,
    type: "line",
    source: SOURCE,
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": "#000000", "line-width": 5, "line-opacity": 0.6 },
  });
  map.addLayer({
    id: LINE,
    type: "line",
    source: SOURCE,
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": RAB_ORANGE, "line-width": 3 },
  });
  map.addLayer({
    id: ENDS,
    type: "circle",
    source: SOURCE,
    filter: ["==", ["geometry-type"], "MultiPoint"],
    paint: {
      "circle-radius": 4,
      "circle-color": RAB_ORANGE,
      "circle-stroke-color": "#000000",
      "circle-stroke-width": 1,
    },
  });
  return () => {
    for (const id of [ENDS, LINE, CASING]) map.removeLayer(id);
    map.removeSource(SOURCE);
  };
};

const labelElement = () => {
  const element = document.createElement("div");
  element.className = "tak-rab-label";
  return element;
};

/**
 * ATAK's R&B line kept in this browser until kept as an item: two clicks set
 * its ends, an end on an item or on me follows it, and the reading is written
 * on the line.
 */
export const useRabLine = (
  map: MapLibreMap | undefined,
  cursor: Cursor,
  items: TakItem[],
  self: { uid: string; position: Position | undefined },
  positionOf: PositionOf,
  units: Units,
) => {
  const [picking, setPicking] = useState(false);
  const [from, setFrom] = useState<RabEnd>();
  const [to, setTo] = useState<RabEnd>();
  const shown = picking || !!(from && to);
  const line: RabLine | undefined = from && to ? { from, to } : undefined;

  // Read by the click handler, which stays bound while the items move.
  const latest = useRef({ items, self, from });
  latest.current = { items, self, from };

  useEffect(() => {
    if (!map || !shown) return;
    return addLayers(map);
  }, [map, shown]);

  useEffect(() => {
    if (!map || !picking) return;
    const onClick = (e: MapMouseEvent) => {
      const { items, self, from } = latest.current;
      const near = (at: Position) => {
        const p = map.project(at);
        return Math.hypot(p.x - e.point.x, p.y - e.point.y) <= SELF_SNAP_PX;
      };
      const uid = uidsAt(map, e.point)[0];
      const end =
        !uid && self.position && near(self.position)
          ? { uid: self.uid, name: "Me" }
          : endAt(
              [e.lngLat.lng, e.lngLat.lat],
              items.find((i) => i.uid === uid),
            );
      if (!from) return setFrom(end);
      setTo(end);
      setPicking(false);
    };
    const onMove = () => {
      // After MapCanvas's hover handler, which resets the cursor.
      map.getCanvas().style.cursor = "crosshair";
    };
    map.on("click", onClick);
    map.on("mousemove", onMove);
    map.doubleClickZoom.disable();
    return () => {
      map.off("click", onClick);
      map.off("mousemove", onMove);
      map.doubleClickZoom.enable();
      map.getCanvas().style.cursor = "";
    };
  }, [map, picking]);

  const start = from && positionOfEnd(from, positionOf);
  const end = to && positionOfEnd(to, positionOf);
  const [startLon, startLat] = start ?? [];
  const [endLon, endLat] = end ?? [];

  // The second end follows the pointer outside React until it is set.
  useEffect(() => {
    if (!map || !shown) return;
    const label = new Marker({ element: labelElement() });
    const a = startLon !== undefined ? ([startLon, startLat] as Position) : undefined;
    const fixed = endLon !== undefined ? ([endLon, endLat] as Position) : undefined;
    const draw = () => {
      const b = fixed ?? (picking ? cursor.get() : undefined);
      const ends = [a, b].filter((p): p is Position => !!p);
      (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: [
          ...(a && b
            ? [
                {
                  type: "Feature" as const,
                  geometry: { type: "LineString" as const, coordinates: [a, b] },
                  properties: {},
                },
              ]
            : []),
          { type: "Feature", geometry: { type: "MultiPoint", coordinates: ends }, properties: {} },
        ],
      });
      const reading = a && b ? readingOf(a, b) : undefined;
      // A tap sets the pointer on the start: nothing to read until it moves away.
      if (!a || !b || !reading || reading.range < 1) return void label.remove();
      const { range, bearing } = reading;
      label.getElement().textContent = `${formatBearingIn(bearing, units, a)} · ${formatRange(range, units.distance)}`;
      label.setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).addTo(map);
    };
    draw();
    const unsubscribe = fixed ? undefined : cursor.subscribe(draw);
    return () => {
      unsubscribe?.();
      label.remove();
    };
  }, [map, shown, picking, cursor, startLon, startLat, endLon, endLat, units]);

  const close = () => {
    setPicking(false);
    setFrom(undefined);
    setTo(undefined);
  };

  return {
    /** The next map clicks set the ends. */
    picking,
    /** The line or the tool is on the map: the card shows. */
    shown,
    from,
    to,
    line,
    start: () => {
      setFrom(undefined);
      setTo(undefined);
      setPicking(true);
    },
    /** The line starts at `end`; the next map click sets the other end. */
    startFrom: (end: RabEnd) => {
      setFrom(end);
      setTo(undefined);
      setPicking(true);
    },
    /** A line already measured, e.g. from Measure's two points. */
    open: (line: RabLine) => {
      setFrom(line.from);
      setTo(line.to);
      setPicking(false);
    },
    swap: () => {
      setFrom(to);
      setTo(from);
    },
    /** Another tool took the map: a line still being picked goes, a finished one stays. */
    stopPicking: () => {
      if (picking) close();
    },
    close,
  };
};

export type RabTool = ReturnType<typeof useRabLine>;
