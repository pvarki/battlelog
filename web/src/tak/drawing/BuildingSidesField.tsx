import { ColorSwatch, Group, SegmentedControl, Stack, Switch, Text } from "@mantine/core";
import { type Map as MapLibreMap, type MapMouseEvent, Marker } from "maplibre-gl";
import { useEffect } from "react";
import type { Position } from "../cot.ts";
import {
  frontFacing,
  nearestEdge,
  type Side,
  SIDE_COLOURS,
  sidesOf,
  withFront,
} from "./building-sides.ts";

type Props = {
  /** The rectangle's corners as drawn, before `front` is applied. */
  corners: Position[];
  on: boolean;
  onOn: (on: boolean) => void;
  /** Which of the drawn edges is the front, 0–3. */
  front: number;
  onFront: (front: number) => void;
  /** The map the rectangle is on, where an edge is clicked to make it the front. */
  map?: MapLibreMap;
};

const ORDER: Side[] = ["front", "right", "back", "left"];
// About a fingertip either side of the edge.
const REACH_PX = 16;

const SHORT: Record<string, string> = {
  north: "N",
  "north-east": "NE",
  east: "E",
  "south-east": "SE",
  south: "S",
  "south-west": "SW",
  west: "W",
  "north-west": "NW",
};

/** Clicking an edge on the map makes it the front, and each side is named on it. */
const useSidesOnMap = (
  map: MapLibreMap | undefined,
  corners: Position[],
  front: number,
  onFront: ((front: number) => void) | undefined,
) => {
  useEffect(() => {
    if (!map || !onFront) return;
    const edgeAt = (e: MapMouseEvent) =>
      nearestEdge(
        corners.map((c) => {
          const { x, y } = map.project(c);
          return [x, y];
        }),
        [e.point.x, e.point.y],
        REACH_PX,
      );
    const onClick = (e: MapMouseEvent) => {
      const edge = edgeAt(e);
      if (edge !== undefined) onFront(edge);
    };
    const onMove = (e: MapMouseEvent) => {
      map.getCanvas().style.cursor = edgeAt(e) === undefined ? "" : "pointer";
    };
    const sides = sidesOf(corners, front);
    const labels = corners.map((corner, edge) => {
      const next = corners[(edge + 1) % corners.length] as Position;
      const element = document.createElement("span");
      element.className = "tak-side-label";
      element.textContent = (sides[edge] as Side).toUpperCase();
      return new Marker({ element })
        .setLngLat([(corner[0] + next[0]) / 2, (corner[1] + next[1]) / 2])
        .addTo(map);
    });
    map.on("click", onClick);
    map.on("mousemove", onMove);
    return () => {
      map.off("click", onClick);
      map.off("mousemove", onMove);
      map.getCanvas().style.cursor = "";
      for (const label of labels) label.remove();
    };
  }, [map, corners, front, onFront]);
};

/**
 * ATAK's rectangle Tactical Overlay switch. The front (approach) is chosen by
 * clicking an edge on the map, or by which way it faces.
 */
export const BuildingSidesField = ({ corners, on, onOn, front, onFront, map }: Props) => {
  useSidesOnMap(map, corners, front, on ? onFront : undefined);
  return (
    <Stack gap={6}>
      <Switch
        size="xs"
        label="Building sides"
        description="ATAK's Tactical Overlay: white front, black back, red left, green right"
        checked={on}
        onChange={(e) => onOn(e.currentTarget.checked)}
      />
      {on && (
        <Stack gap={6} pl={40}>
          {map && (
            <Text fz="xs" c="dimmed">
              Click an edge on the map to make it the front
            </Text>
          )}
          <Group gap={8}>
            {ORDER.map((side) => (
              <Group key={side} gap={4} wrap="nowrap">
                <ColorSwatch color={SIDE_COLOURS[side]} size={10} />
                <Text fz="xs" tt="capitalize">
                  {side}
                </Text>
              </Group>
            ))}
          </Group>
          <Group gap={8} wrap="nowrap">
            <Text fz="xs">Front faces</Text>
            <SegmentedControl
              size="xs"
              aria-label="Front faces"
              value={String(front)}
              onChange={(v) => onFront(Number(v))}
              data={corners.map((_, edge) => ({
                value: String(edge),
                label: SHORT[frontFacing(withFront(corners, edge))] ?? String(edge + 1),
              }))}
            />
          </Group>
        </Stack>
      )}
    </Stack>
  );
};
