import { Paper, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCopy, IconMapPin, IconRoute, IconRuler2, IconStar } from "@tabler/icons-react";
import { type ComponentType, useEffect, useRef } from "react";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { Position } from "../cot.ts";

type Entry = {
  label: string;
  Icon: ComponentType<{ size?: number }>;
  run: () => void;
  disabledReason?: string;
};

type Props = {
  at: { x: number; y: number };
  position: Position;
  coordFormat: CoordFormat;
  onMark: () => void;
  /** Why a marker can't be written now, or undefined when it can. */
  markReason: string | undefined;
  onMeasure: () => void;
  onBloodhound: () => void;
  /** Keeps the map as it is now among the saved views (Maps → View). */
  onSaveView: () => void;
  onClose: () => void;
};

/**
 * Right-click or long-press on the empty map: what ATAK starts with a tool
 * first and a point second, here the point first. Red X and Go to join
 * when they're built.
 */
export const MapMenu = ({
  at,
  position,
  coordFormat,
  onMark,
  markReason,
  onMeasure,
  onBloodhound,
  onSaveView,
  onClose,
}: Props) => {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const coordinate = formatCoord(position, coordFormat);
  const entries: Entry[] = [
    { label: "Mark here", Icon: IconMapPin, run: onMark, disabledReason: markReason },
    { label: "Measure from here", Icon: IconRuler2, run: onMeasure },
    { label: "Bloodhound to here", Icon: IconRoute, run: onBloodhound },
    {
      label: "Copy coordinates",
      Icon: IconCopy,
      run: () =>
        void navigator.clipboard.writeText(coordinate).then(
          () => notifications.show({ color: "success", message: "Coordinate copied" }),
          () => notifications.show({ color: "danger", message: "Couldn't copy the coordinate" }),
        ),
    },
    { label: "Save this view", Icon: IconStar, run: onSaveView },
  ];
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
      <Paper
        className="tak-chooser tak-map-menu"
        shadow="md"
        withBorder
        style={{
          left: `clamp(0px, ${at.x}px, calc(100% - 256px))`,
          top: `clamp(0px, ${at.y}px, calc(100% - 220px))`,
        }}
        role="menu"
        aria-label="Map here"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            return onClose();
          }
          const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!by) return;
          e.preventDefault();
          const rows = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
              '[role="menuitem"]:not(:disabled)',
            ),
          ];
          const from = rows.indexOf(document.activeElement as HTMLButtonElement);
          rows[(from + by + rows.length) % rows.length]?.focus();
        }}
      >
        <Text fz="xs" c="dimmed" px={8} pt={6} className="tak-mono" truncate>
          {coordinate}
        </Text>
        {entries.map(({ label, Icon, run, disabledReason }, i) => (
          <UnstyledButton
            key={label}
            ref={i === 0 ? first : undefined}
            className="tak-row tak-map-menu-row"
            role="menuitem"
            disabled={!!disabledReason}
            title={disabledReason}
            onClick={() => {
              onClose();
              run();
            }}
          >
            <Icon size={14} />
            <Text fz="sm">{label}</Text>
          </UnstyledButton>
        ))}
      </Paper>
    </>
  );
};
