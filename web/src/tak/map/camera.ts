import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Position, TakItem } from "../cot.ts";
import type { Bounds } from "../geo.ts";
import { anchorOf, extentOf, hasPosition } from "../items.ts";

const FOCUS_ZOOM = 14;
const FIT_PADDING_PX = 60;
// Close enough for a building-sized shape to fill the view; MML maps go to 19.
const FIT_MAX_ZOOM = 18;

/** Flies to a point at a readable zoom, never zooming out. */
export const flyToPosition = (map: MapLibreMap, position: Position) =>
  map.flyTo({ center: position, zoom: Math.max(map.getZoom(), FOCUS_ZOOM) });

/** A shape fills the view, centred; a marker is flown to at a readable zoom. */
export const centreOnItem = (map: MapLibreMap, item: TakItem) => {
  const extent = extentOf(item);
  if (!extent) return hasPosition(item) && flyToPosition(map, anchorOf(item));
  // Picking may open a panel that narrows the map on the next frame: fit to that map.
  requestAnimationFrame(() => {
    map.resize();
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    map.fitBounds(extent, {
      padding: Math.min(FIT_PADDING_PX, width / 6, height / 6),
      maxZoom: FIT_MAX_ZOOM,
      bearing: map.getBearing(),
    });
  });
};

/** The map's centre and visible area, updated when it stops moving; undefined before the map is up. */
export const useMapView = (map: MapLibreMap | undefined) => {
  const [view, setView] = useState<{ centre: Position; bounds: Bounds }>();
  useEffect(() => {
    if (!map) return;
    const update = () => {
      const b = map.getBounds();
      setView({
        centre: map.getCenter().toArray(),
        bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
      });
    };
    update();
    map.on("moveend", update);
    return () => {
      map.off("moveend", update);
    };
  }, [map]);
  return view;
};

// Keep the horizon outside the viewport. An overhead camera in 3D can still tilt.
export const MAX_TILT = 60;
const lastTilt = new WeakMap<MapLibreMap, number>();
const modeEvent = "battlelog-view-mode";
export const use3D = (map?: MapLibreMap) =>
  useSyncExternalStore(
    (notify) => {
      const container = map?.getContainer();
      container?.addEventListener(modeEvent, notify);
      return () => container?.removeEventListener(modeEvent, notify);
    },
    () => !!map && map.getMaxPitch() > 0,
  );

export const setCameraMode = (map: MapLibreMap, threeD: boolean) => {
  map.stop();
  const pitch = map.getPitch();
  if (pitch > 0) lastTilt.set(map, Math.min(pitch, MAX_TILT));
  map.setMaxPitch(threeD ? MAX_TILT : 0);
  if (threeD) map.touchPitch.enable();
  else map.touchPitch.disable();
  map.getContainer().dispatchEvent(new Event(modeEvent));
};

export const setTilted = (map: MapLibreMap, threeD: boolean) => {
  setCameraMode(map, threeD);
  if (threeD) map.easeTo({ pitch: lastTilt.get(map) ?? 45, duration: 350 });
};

export const bearingLabel = (bearing: number) =>
  String((Math.round(bearing) + 360) % 360).padStart(3, "0") + "°";

// MapLibre's pitch-aware compass normally resets both axes on every click.
export const compassClicks = (map: MapLibreMap, button: HTMLElement) => {
  const title = "North up · Double-click for 2D · Drag to rotate · Tilt in 3D";
  button.title = title;
  button.setAttribute("aria-label", title);
  let previous = -Infinity;
  const reset = (e: MouseEvent) => {
    e.stopImmediatePropagation();
    if (e.detail === 2 || (e.detail === 0 && e.timeStamp - previous < 350)) {
      setCameraMode(map, false);
      map.resetNorthPitch({ duration: 300 }, { originalEvent: e });
      previous = -Infinity;
    } else {
      map.resetNorth({ duration: 300 }, { originalEvent: e });
      previous = e.timeStamp;
    }
  };
  button.addEventListener("click", reset, true);
  return () => button.removeEventListener("click", reset, true);
};
