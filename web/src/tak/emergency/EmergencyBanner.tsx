import { ActionIcon, Button, Group, Text, UnstyledButton } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronUp,
  IconFocusCentered,
  IconMessage,
  IconUrgent,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { Position, TakItem } from "../cot.ts";
import { activeEmergencies, anchorOf } from "../items.ts";
import { useNorthRef } from "../settings.ts";
import { awayFrom, titleOf } from "./emergency.ts";
import { useEmergencyPulse } from "./useEmergencyPulse.ts";

const AGE_REFRESH_MS = 10_000;

// A received alert re-sent later under the same uid is a new one, so it opens the strip again.
const receivedKey = (item: TakItem) => `${item.uid} ${item.time}`;

const whoAndWhat = (item: TakItem) =>
  `${item.emergency?.from} · ${titleOf(item.emergency?.kind ?? "")}`;

/**
 * Others' active ATAK emergencies: a slim strip under the map's tools saying who, what, how
 * far and which way, and a ring on the map at each. It folds to a chip but can't be dismissed
 * while the alert is up. The user's own alert pulses on the map; the SOS corner shows its state.
 */
export const EmergencyBanner = ({
  items,
  map,
  onCenter,
  onMessage,
  ownUid,
  ownPosition,
}: {
  items: TakItem[];
  map: MapLibreMap | undefined;
  /** Absent on a map nobody clicks, like a wall screen. */
  onCenter?: (item: TakItem) => void;
  /** Opens a chat with whoever raised the alert; absent where nobody can send. */
  onMessage?: (uid: string, callsign: string) => void;
  ownUid?: string;
  ownPosition?: Position;
}) => {
  const now = useNow(AGE_REFRESH_MS);
  const [northRef] = useNorthRef();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const emergencies = activeEmergencies(items, now);
  useEmergencyPulse(map, emergencies);
  const incoming = emergencies.filter((item) => item.uid !== ownUid);
  if (incoming.length === 0) return null;
  const isFolded = incoming.every((item) => folded.has(receivedKey(item)));
  if (isFolded)
    return (
      <UnstyledButton
        className="tak-alert-chip"
        role="alert"
        aria-label="Show emergencies"
        onClick={() => setFolded(new Set())}
      >
        <IconUrgent size={16} />
        <span>
          {incoming.length > 1
            ? `${incoming.length} emergencies`
            : whoAndWhat(incoming[0] as TakItem)}
        </span>
        <IconChevronDown size={14} />
      </UnstyledButton>
    );
  return (
    <div className="tak-alert-strip" role="alert">
      {incoming.map((item, index) => {
        const senderUid = item.emergency?.senderUid;
        return (
          <div key={item.uid} className="tak-alert-row">
            <IconUrgent size={20} className="tak-alert-icon" />
            <div className="tak-alert-text">
              <Text fw={700} truncate>
                {whoAndWhat(item)}
              </Text>
              <Text fz="xs" className="tak-mono" truncate>
                {ownPosition && `${awayFrom(ownPosition, anchorOf(item), northRef)} · `}
                {formatAge(now - item.time)} ago
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              {onCenter && (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconFocusCentered size={14} />}
                  onClick={() => onCenter(item)}
                >
                  Centre
                </Button>
              )}
              {onMessage && senderUid && (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconMessage size={14} />}
                  onClick={() => onMessage(senderUid, item.emergency?.from ?? senderUid)}
                >
                  Message
                </Button>
              )}
              {index === 0 ? (
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label="Fold to a chip"
                  title="Fold to a chip; it stays until the alert is cancelled"
                  onClick={() => setFolded(new Set(incoming.map(receivedKey)))}
                >
                  <IconChevronUp size={16} />
                </ActionIcon>
              ) : (
                <span className="tak-alert-fold-space" />
              )}
            </Group>
          </div>
        );
      })}
    </div>
  );
};
