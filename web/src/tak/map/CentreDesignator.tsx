import { Text } from "@mantine/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type CoordFormat, formatCoord } from "../coords.ts";
import { useMapMoves } from "./OffscreenIndicators.tsx";

/** ATAK's Designate the Map Centre: a crosshair in the middle of the map and where it is. */
export const CentreDesignator = ({
  map,
  coordFormat,
}: {
  map: MapLibreMap;
  coordFormat: CoordFormat;
}) => {
  useMapMoves(map);
  const { lng, lat } = map.getCenter();
  return (
    <div className="tak-centre" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="40" height="40">
        <path d="M0 20h15M25 20h15M20 0v15M20 25v15" stroke="#000" strokeWidth="4" />
        <path d="M0 20h15M25 20h15M20 0v15M20 25v15" stroke="#fff" strokeWidth="2" />
        <circle cx="20" cy="20" r="2" fill="#fff" stroke="#000" />
      </svg>
      <Text className="tak-centre-label" fz="xs" fw={600}>
        {formatCoord([lng, lat], coordFormat)}
      </Text>
    </div>
  );
};
