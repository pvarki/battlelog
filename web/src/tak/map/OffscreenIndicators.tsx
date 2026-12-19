import { UnstyledButton } from "@mantine/core";
import { IconArrowUp } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import type { Position, TakItem } from "../cot.ts";
import { distance } from "../geo.ts";
import { anchorOf, isEmergency, labelOf } from "../items.ts";
import { type DistanceUnit, formatRange } from "../units.ts";
import { edgePoint, indicatorTargets, type Inset, spread } from "./offscreen.ts";

/** Clear of the search row above and the map buttons on the right. */
const INSET: Inset = { top: 100, right: 64, bottom: 36, left: 12 };

/** Re-renders on every frame the map moves. */
export const useMapMoves = (map: MapLibreMap) => {
  const [, setFrame] = useState(0);
  useEffect(() => {
    const onMove = () => setFrame((n) => n + 1);
    map.on("move", onMove);
    map.on("resize", onMove);
    return () => {
      map.off("move", onMove);
      map.off("resize", onMove);
    };
  }, [map]);
};

/**
 * ATAK's off-screen indicators: an edge label pointing at each of my team, each
 * alert and the Bloodhound target that is out of view, with its range from me
 * (from the map centre while I have no position). Pressing one pans there.
 */
export const OffscreenIndicators = ({
  map,
  items,
  team,
  selfUid,
  houndUid,
  ownPosition,
  distanceUnit,
  now,
  onShow,
}: {
  map: MapLibreMap;
  items: TakItem[];
  team: string;
  selfUid: string;
  houndUid: string | undefined;
  ownPosition: Position | undefined;
  distanceUnit: DistanceUnit;
  now: number;
  onShow: (item: TakItem) => void;
}) => {
  useMapMoves(map);
  const { lng, lat } = map.getCenter();
  const centre: Position = [lng, lat];
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const from = ownPosition ?? centre;
  const labels = indicatorTargets({ items, team, selfUid, houndUid, centre, now }).flatMap(
    (item) => {
      const at = anchorOf(item);
      const { x, y } = map.project(at);
      const edge = edgePoint([x, y], width, height, INSET);
      return edge ? [{ item, at, ...edge }] : [];
    },
  );
  return spread(labels, height).map(({ item, at, x, y, angle }) => {
    const name = labelOf(item);
    const range = formatRange(distance(from, at), distanceUnit);
    return (
      <UnstyledButton
        key={item.uid}
        className="tak-offscreen"
        data-alert={isEmergency(item) || undefined}
        data-side={x > width / 2 ? "right" : "left"}
        style={{ left: x, top: y }}
        aria-label={`${name}, ${range}, off screen: show`}
        onClick={() => onShow(item)}
      >
        <IconArrowUp size={14} style={{ rotate: `${angle}deg` }} />
        <span className="tak-offscreen-name">{name}</span>
        <span>{range}</span>
      </UnstyledButton>
    );
  });
};
