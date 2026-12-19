import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { IconUrgent } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { Position, TakItem } from "../cot.ts";
import { bearing, distance, formatDistance } from "../geo.ts";
import { activeEmergencies, anchorOf } from "../items.ts";
import { formatDegrees, type NorthRef } from "../north.ts";
import { useNorthRef } from "../settings.ts";
import { useEmergencyPulse } from "./useEmergencyPulse.ts";

const AGE_REFRESH_MS = 10_000;

const rangeAndBearing = (from: Position, to: Position, northRef: NorthRef) =>
  `${formatDistance(distance(from, to))} ${formatDegrees(bearing(from, to), northRef, from)} · `;

// A received alert re-sent later under the same uid is a new one, so it shows again.
const receivedKey = (item: TakItem) => `${item.uid} ${item.time}`;

/**
 * Active ATAK emergencies: a banner over the map listing them and a pulse on the map at each.
 * The user's own alert comes first, with its cancel.
 */
export const EmergencyBanner = ({
  items,
  map,
  onCenter,
  own,
  ownPosition,
}: {
  items: TakItem[];
  map: MapLibreMap | undefined;
  /** Absent on a map nobody clicks, like a wall screen. */
  onCenter?: (item: TakItem) => void;
  /** The user's own alert uid and how to cancel it; absent where nobody can send. */
  own?: { uid: string; cancel: (item: TakItem) => void };
  ownPosition?: Position;
}) => {
  const now = useNow(AGE_REFRESH_MS);
  const [northRef] = useNorthRef();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const isOwn = (item: TakItem) => item.uid === own?.uid;
  const emergencies = activeEmergencies(items, now)
    .filter((item) => !dismissed.has(receivedKey(item)))
    .sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
  useEmergencyPulse(map, emergencies);
  if (emergencies.length === 0) return null;
  return (
    <Alert
      color="danger"
      variant="filled"
      icon={<IconUrgent size={20} />}
      title={emergencies.length > 1 ? `${emergencies.length} emergencies` : "Emergency"}
      role="alert"
    >
      <Stack gap={4}>
        {emergencies.map((item) => (
          <Group key={item.uid} justify="space-between" wrap="nowrap" gap="xs">
            <Text fz="sm" fw={600} truncate>
              {isOwn(item) ? "You" : item.emergency?.from} · {item.emergency?.kind}{" "}
              <Text span fz="xs" fw={400} className="tak-mono">
                {ownPosition &&
                  !isOwn(item) &&
                  rangeAndBearing(ownPosition, anchorOf(item), northRef)}
                {formatAge(now - item.time)} ago
              </Text>
            </Text>
            <Group gap={4} wrap="nowrap">
              {onCenter && (
                <Button
                  size="compact-xs"
                  variant="white"
                  color="danger"
                  onClick={() => onCenter(item)}
                >
                  Center
                </Button>
              )}
              {own && isOwn(item) ? (
                <Button
                  size="compact-xs"
                  variant="white"
                  color="danger"
                  onClick={() => own.cancel(item)}
                >
                  Cancel alert
                </Button>
              ) : (
                onCenter && (
                  <Button
                    size="compact-xs"
                    variant="white"
                    color="danger"
                    title="Hide here until it is sent again; TAK users still see it"
                    onClick={() =>
                      setDismissed((current) => new Set(current).add(receivedKey(item)))
                    }
                  >
                    Dismiss
                  </Button>
                )
              )}
            </Group>
          </Group>
        ))}
      </Stack>
    </Alert>
  );
};
