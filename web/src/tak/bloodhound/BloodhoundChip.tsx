import { CloseButton, Group, Text } from "@mantine/core";
import { IconRoute } from "@tabler/icons-react";
import { type CoordFormat, formatCoord } from "../coords.ts";
import { formatDistance } from "../geo.ts";
import { formatBearing } from "../north.ts";
import { useNorthRef } from "../settings.ts";
import { etaBand, fitName, formatEta, formatRelative, NEEDS_POSITION } from "./bloodhound.ts";
import type { Bloodhound } from "./useBloodhound.ts";

const BAND_COLOR = { outer: "success", middle: "warning", inner: "danger" } as const;

/** ATAK's Bloodhound HUD: the target, where it is, and how far, which way and how long to it. */
export const BloodhoundChip = ({
  hound,
  coordFormat,
  hasPosition,
}: {
  hound: Bloodhound;
  coordFormat: CoordFormat;
  /** Whether the user's own position is known; without it nothing can be measured. */
  hasPosition: boolean;
}) => {
  const { name, position, readout } = hound;
  const [northRef] = useNorthRef();
  const color = BAND_COLOR[etaBand(readout?.eta)];
  return (
    <div
      className="tak-map-prompt tak-bloodhound"
      style={{ borderLeftColor: `var(--mantine-color-${color}-6)` }}
    >
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap" miw={0}>
          <IconRoute size={14} color={`var(--mantine-color-${color}-5)`} />
          <Text fz="sm" fw={600} className="tak-lock-name">
            {name ? fitName(name) : "Target gone"}
          </Text>
        </Group>
        <CloseButton size="sm" title="Stop Bloodhound" onClick={hound.stop} />
      </Group>
      <div className="tak-mono">
        {position && (
          <Text fz="xs" c="dimmed">
            {formatCoord(position, coordFormat)}
          </Text>
        )}
        {readout ? (
          <Group gap="xs" fz="xs" wrap="wrap">
            <span>{formatDistance(readout.range)}</span>
            <span>{formatBearing(readout.bearing, northRef, readout.from)}</span>
            {readout.relative !== undefined && <span>{formatRelative(readout.relative)}</span>}
            <Text span fz="xs" fw={600} c={color}>
              ETA {formatEta(readout.eta)}
            </Text>
          </Group>
        ) : (
          <Text fz="xs" c="dimmed">
            {hasPosition ? "---" : NEEDS_POSITION}
          </Text>
        )}
      </div>
    </div>
  );
};
