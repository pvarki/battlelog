import {
  IconArrowsMove,
  IconCamera,
  IconCircles,
  IconDownload,
  IconInfoCircle,
  IconLock,
  IconLockOpen,
  IconMessage,
  IconNotes,
  IconRoute,
  IconRuler2,
  IconSend,
  IconShape,
  IconTarget,
  IconTimeline,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import type { Map as MapLibreMap, MapLibreEvent } from "maplibre-gl";
import { type ComponentType, useEffect, useRef, useState } from "react";
import type { Position, TakItem } from "../cot.ts";
import { bearing, distance } from "../geo.ts";
import { labelOf } from "../items.ts";
import { isPointItem, type RingAction } from "../items/item-actions.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";
import { nextFilled, panToFit, ringPlace } from "./map-context-menu.ts";

type Props = {
  map: MapLibreMap;
  item: TakItem;
  /** Where the ring sits: the item's point, or where a shape was pressed. */
  anchor: Position;
  /** The ring's places clockwise from the top, from `ringActions`. */
  slots: (RingAction | undefined)[];
  /** Which toggles are on, for their labels. */
  following: boolean;
  houndActive: boolean;
  tracking: boolean;
  onRun: (action: RingAction) => void;
  onClose: () => void;
  /** Where I am, for the callout's range and bearing. */
  from: Position | undefined;
  units: Units;
  /** Phone size: larger buttons, no keyboard hint. */
  touch: boolean;
};

type Look = { label: string; Icon: ComponentType<{ size?: number }>; danger?: boolean };

const lookOf = (
  action: RingAction,
  item: TakItem,
  on: { following: boolean; houndActive: boolean; tracking: boolean },
): Look => {
  switch (action) {
    case "details":
      return { label: "Details", Icon: IconInfoCircle };
    case "send":
      return { label: "Send to…", Icon: IconSend };
    case "chat":
      return { label: "Chat", Icon: IconMessage };
    case "move":
      return isPointItem(item)
        ? { label: "Move", Icon: IconArrowsMove }
        : { label: "Edit shape", Icon: IconShape };
    case "rangeBearing":
      return { label: "R&B line", Icon: IconRuler2 };
    case "rings":
      return { label: "Range rings", Icon: IconCircles };
    case "bullseye":
      return { label: "Bullseye", Icon: IconTarget };
    case "bloodhound":
      return { label: on.houndActive ? "Stop hound" : "Bloodhound", Icon: IconRoute };
    case "follow":
      return on.following
        ? { label: "Unlock", Icon: IconLockOpen }
        : { label: "Lock on", Icon: IconLock };
    case "track":
      return { label: on.tracking ? "Hide track" : "Show track", Icon: IconTimeline };
    case "attachPhoto":
      return { label: "Attach photo…", Icon: IconCamera };
    case "log":
      return { label: "Log this…", Icon: IconNotes };
    case "exportTrack":
      return { label: "Export track", Icon: IconDownload };
    case "markDestroyed":
      return { label: "Destroyed", Icon: IconX, danger: true };
    case "delete":
      return { label: "Delete", Icon: IconTrash, danger: true };
  }
};

// Centre to button centre; the button and its label reach a little further.
const RADIUS = { mouse: 88, touch: 104 };
const REACH = { mouse: 150, touch: 170 };

/**
 * ATAK's radial menu around an item, labelled and one level deep. The map
 * pans first if the ring wouldn't fit; moving the map by hand closes it, as
 * a tap anywhere else does.
 */
export const ActionRing = ({
  map,
  item,
  anchor,
  slots,
  following,
  houndActive,
  tracking,
  onRun,
  onClose,
  from,
  units,
  touch,
}: Props) => {
  const size = touch ? "touch" : "mouse";
  const [, redraw] = useState(0);
  const close = useRef(onClose);
  close.current = onClose;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const filled = slots.map(Boolean);

  useEffect(() => {
    const container = map.getContainer();
    const shift = panToFit(
      map.project(anchor),
      { width: container.clientWidth, height: container.clientHeight },
      REACH[size],
    );
    if (shift.x || shift.y) map.panBy([shift.x, shift.y], { duration: 200 });
    const onMove = () => redraw((n) => n + 1);
    const onMoveStart = (e: MapLibreEvent<unknown>) => {
      if (e.originalEvent) close.current();
    };
    map.on("move", onMove);
    map.on("movestart", onMoveStart);
    buttons.current[filled.indexOf(true)]?.focus({ preventScroll: true });
    return () => {
      map.off("move", onMove);
      map.off("movestart", onMoveStart);
    };
    // Placed once per item: the caller keys the ring by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  const at = map.project(anchor);
  const where =
    from &&
    `${formatRange(distance(from, anchor), units.distance)} ${formatBearingIn(bearing(from, anchor), units, from)}`;
  const step = (index: number, by: 1 | -1) =>
    buttons.current[nextFilled(filled, index, by)]?.focus();

  return (
    <>
      <div
        className="tak-ring-backdrop"
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        className="tak-ring"
        data-touch={touch || undefined}
        style={{ left: at.x, top: at.y }}
        role="menu"
        aria-label={`Actions for ${labelOf(item)}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {slots.map((action, i) => {
          if (!action) return null;
          const { label, Icon, danger } = lookOf(action, item, {
            following,
            houndActive,
            tracking,
          });
          const place = ringPlace(i, slots.length, RADIUS[size]);
          return (
            <button
              key={action}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="menuitem"
              className="tak-ring-button"
              data-danger={danger || undefined}
              style={{ transform: `translate(${place.x}px, ${place.y}px)` }}
              onClick={() => onRun(action)}
              onKeyDown={(e) => {
                const by =
                  e.key === "ArrowRight" || e.key === "ArrowDown"
                    ? 1
                    : e.key === "ArrowLeft" || e.key === "ArrowUp"
                      ? -1
                      : 0;
                if (!by) return;
                e.preventDefault();
                step(i, by);
              }}
            >
              <span className="tak-ring-icon">
                <Icon size={touch ? 22 : 18} />
              </span>
              <span className="tak-ring-label">{label}</span>
            </button>
          );
        })}
        <div className="tak-ring-callout tak-mono">
          {labelOf(item)}
          {where && ` · ${where}`}
        </div>
      </div>
      {!touch && (
        <div className="tak-ring-hint" aria-hidden>
          Arrow keys move · Enter chooses · Esc closes · the same actions are under More in details
        </div>
      )}
    </>
  );
};
