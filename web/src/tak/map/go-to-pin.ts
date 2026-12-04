import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { type RefObject, useRef } from "react";
import { ACCENT } from "../../theme.ts";
import type { Position } from "../core/cot.ts";
import { flyToPosition } from "./camera.ts";

/** Flies to a searched coordinate and pins it until the next search, `clear`, or a click on the pin. */
export const useGoToPin = (mapRef: RefObject<MapLibreMap | undefined>) => {
  const pin = useRef<Marker>(undefined);
  const clear = () => {
    pin.current?.remove();
    pin.current = undefined;
  };
  const goTo = (position: Position) => {
    clear();
    const map = mapRef.current;
    if (!map) return;
    flyToPosition(map, position);
    const marker = new Marker({ color: ACCENT }).setLngLat(position).addTo(map);
    marker.getElement().title = "Searched coordinate: click to remove";
    marker.getElement().addEventListener("click", clear);
    pin.current = marker;
  };
  return { goTo, clear, pinned: () => !!pin.current };
};
