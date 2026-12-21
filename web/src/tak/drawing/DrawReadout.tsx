import { Button, Group, Kbd } from "@mantine/core";
import { IconArrowBackUp, IconCheck } from "@tabler/icons-react";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Position } from "../cot.ts";
import { useUnits } from "../settings.ts";
import { sketchReadout } from "./measure.ts";
import type { Drawn, Sketch, Tool } from "./useDrawing.ts";

/** Holds `children` on the map at `at`, following pans and zooms; clicks pass through to the map. */
const OnMap = ({
  map,
  at,
  anchor,
  offset,
  children,
}: {
  map: MapLibreMap;
  at: Position;
  anchor: "center" | "bottom-left" | "top-left";
  offset: [number, number];
  children: ReactNode;
}) => {
  const [element] = useState(() => {
    const div = document.createElement("div");
    div.style.pointerEvents = "none";
    return div;
  });
  const [marker] = useState(() => new Marker({ element, anchor, offset }).setLngLat(at));
  useEffect(() => {
    marker.addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, marker]);
  useEffect(() => {
    marker.setLngLat(at);
  }, [marker, at]);
  return createPortal(children, element);
};

const MIN_POINTS: Partial<Record<Drawn["kind"], number>> = { line: 2, route: 2, polygon: 3 };

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

type Props = {
  map: MapLibreMap;
  tool: Tool;
  sketch: Sketch;
  onUndoPoint: () => void;
  onFinish: () => void;
  /** A phone: the buttons sit at the foot of the map, in reach and never off the screen. */
  compact: boolean;
};

/**
 * Live length, bearing and area beside what's being drawn, and for lines and
 * areas Undo point and Finish at the last point (Backspace and Enter).
 */
export const DrawReadout = ({ map, tool, sketch, onUndoPoint, onFinish, compact }: Props) => {
  const shape = useSyncExternalStore(sketch.subscribe, sketch.get);
  const units = useUnits();
  const pointByPoint = tool === "line" || tool === "route" || tool === "polygon";
  // A mouse drags a last point along under the pointer until the next click; a finger doesn't.
  const [hovering, setHovering] = useState(true);
  useEffect(() => {
    const canvas = map.getCanvas();
    const onPointer = (e: PointerEvent) => setHovering(e.pointerType === "mouse");
    canvas.addEventListener("pointerdown", onPointer);
    return () => canvas.removeEventListener("pointerdown", onPointer);
  }, [map]);
  const points = shape && "points" in shape ? shape.points : [];
  const placed = points.length - (hovering ? 1 : 0);
  const canFinish = !!shape && placed >= (MIN_POINTS[shape.kind] ?? Infinity);

  useEffect(() => {
    if (!pointByPoint) return;
    const onKey = (e: KeyboardEvent) => {
      // The canvas hands its own keys to terra-draw.
      if (e.target === map.getCanvas() || isTyping(e.target)) return;
      if (e.key === "Backspace") onUndoPoint();
      else if (e.key === "Enter" && canFinish) onFinish();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [map, pointByPoint, canFinish, onUndoPoint, onFinish]);

  if (!shape) return null;
  const { leg, summary } = sketchReadout(shape, units);
  const last = points.at(pointByPoint && hovering ? -2 : -1);
  const buttons = (
    <Group className="tak-draw-finish" data-docked={compact || undefined} gap={4} wrap="nowrap">
      <Button
        size="compact-xs"
        variant="default"
        leftSection={<IconArrowBackUp size={14} />}
        rightSection={!compact && <Kbd size="xs">⌫</Kbd>}
        disabled={placed < 1}
        onClick={onUndoPoint}
      >
        Undo point
      </Button>
      <Button
        size="compact-xs"
        leftSection={<IconCheck size={14} />}
        rightSection={!compact && <Kbd size="xs">Enter</Kbd>}
        disabled={!canFinish}
        onClick={onFinish}
      >
        Finish
      </Button>
    </Group>
  );
  return (
    <>
      {leg && (
        <OnMap map={map} at={leg.at} anchor="bottom-left" offset={[12, -8]}>
          <span className="tak-draw-readout">{leg.text}</span>
        </OnMap>
      )}
      {summary && (
        <OnMap map={map} at={summary.at} anchor="center" offset={[0, 0]}>
          <span className="tak-draw-readout">{summary.text}</span>
        </OnMap>
      )}
      {pointByPoint &&
        (compact
          ? buttons
          : last && (
              <OnMap map={map} at={last} anchor="top-left" offset={[14, 14]}>
                {buttons}
              </OnMap>
            ))}
    </>
  );
};
