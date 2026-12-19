import { Kbd, Paper, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAdjustments,
  IconCopy,
  IconMapPin,
  IconRoute,
  IconRuler2,
  IconX,
} from "@tabler/icons-react";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Position } from "../cot.ts";

type Action = { key: string; label: string; Icon: typeof IconX; run: () => void };

const MENU_ROOM = 260;

// The map would take a press on the Red X or its menu as a click on the map.
const MAP_EVENTS = ["mousedown", "mouseup", "click", "dblclick", "touchstart", "touchend", "wheel"];

/**
 * ATAK's Red X on the map: an X with its readout, and its menu, open when the
 * X is dropped and toggled by pressing the X.
 */
export const RedX = ({
  map,
  at,
  label,
  coordinates,
  onMark,
  onRangeBearing,
  onBloodhound,
  onAdjust,
  onRemove,
}: {
  map: MapLibreMap;
  at: Position;
  /** From `redXLabel`. */
  label: string;
  /** Where it is, in the viewer's format, for copying. */
  coordinates: string;
  onMark: () => void;
  onRangeBearing: () => void;
  onBloodhound: () => void;
  onAdjust: () => void;
  onRemove: () => void;
}) => {
  const [element] = useState(() => {
    const el = document.createElement("div");
    el.className = "tak-redx";
    for (const type of MAP_EVENTS) el.addEventListener(type, (e) => e.stopPropagation());
    return el;
  });
  const [menuOpen, setMenuOpen] = useState(true);
  const menu = useRef<HTMLDivElement>(null);
  const [lon, lat] = at;
  // Near the right edge the readout and menu open to the left of the X.
  const flip = map.project(at).x > map.getContainer().clientWidth - MENU_ROOM;
  useEffect(() => {
    element.toggleAttribute("data-flip", flip);
  }, [element, flip]);

  useEffect(() => {
    const marker = new Marker({ element, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, element, lon, lat]);
  useEffect(() => {
    if (menuOpen) menu.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [menuOpen]);

  const actions: Action[] = [
    { key: "m", label: "Mark here", Icon: IconMapPin, run: onMark },
    { key: "r", label: "R&B line from here", Icon: IconRuler2, run: onRangeBearing },
    { key: "b", label: "Bloodhound to here", Icon: IconRoute, run: onBloodhound },
    {
      key: "c",
      label: "Copy coordinates",
      Icon: IconCopy,
      run: () => {
        navigator.clipboard.writeText(coordinates).then(
          () => notifications.show({ color: "success", message: "Coordinates copied" }),
          () => notifications.show({ color: "danger", message: "Couldn't copy the coordinates" }),
        );
      },
    },
    { key: "f", label: "Fine adjust…", Icon: IconAdjustments, run: onAdjust },
    { key: "x", label: "Remove Red X", Icon: IconX, run: onRemove },
  ];
  const run = (action: Action) => {
    setMenuOpen(false);
    action.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const action = actions.find((a) => a.key === e.key.toLowerCase());
    if (e.key === "Escape") setMenuOpen(false);
    else if (action) run(action);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const buttons = [...(menu.current?.querySelectorAll("button") ?? [])];
      const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      buttons.at((now + step) % buttons.length)?.focus();
    } else return;
    e.preventDefault();
  };

  return createPortal(
    <>
      <UnstyledButton
        className="tak-redx-mark"
        aria-label="Red X"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <path d="M4 4 20 20 M20 4 4 20" stroke="#000" strokeWidth="6" strokeLinecap="round" />
          <path
            d="M4 4 20 20 M20 4 4 20"
            stroke="#ff0000"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>
      </UnstyledButton>
      <Text className="tak-redx-label" fz="xs" fw={600}>
        {label}
      </Text>
      {menuOpen && (
        <Paper
          ref={menu}
          className="tak-redx-menu"
          role="menu"
          aria-label="Red X"
          shadow="md"
          onKeyDown={onKeyDown}
        >
          {actions.map((action) => (
            <UnstyledButton
              key={action.key}
              role="menuitem"
              className="tak-redx-item"
              onClick={() => run(action)}
            >
              <action.Icon size={14} />
              <Text fz="sm" flex={1}>
                {action.label}
              </Text>
              <Kbd size="xs">{action.key.toUpperCase()}</Kbd>
            </UnstyledButton>
          ))}
        </Paper>
      )}
    </>,
    element,
  );
};
