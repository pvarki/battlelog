import { Group, Text, UnstyledButton } from "@mantine/core";
import { IconMapPin, IconMapPinOff } from "@tabler/icons-react";
import { formatAge } from "../time.ts";
import { useNow } from "../use-now.ts";
import { type CoordFormat, formatCoord } from "./coords.ts";
import { type Cursor, useCursor } from "./map/cursor.ts";
import type { TakStatus } from "./session.ts";

type Props = {
  cursor: Cursor;
  status: TakStatus;
  callsign: string | null | undefined;
  coordFormat: CoordFormat;
  itemCount: number;
  /** Where changes go when not straight to TAK. */
  planName?: string;
  /** Whether TAK gets this user's position, and from where. */
  sharing: PositionSharing;
  /** Why sharing is unavailable, or undefined when it is. */
  shareReason?: string;
  onOpenSharing: () => void;
};

export type PositionSharing = "off" | "gps" | "manual" | "none";

const SHARING = {
  off: { text: "Position not shared", Icon: IconMapPinOff, c: "dimmed", keep: true },
  gps: { text: "Sharing position", Icon: IconMapPin, c: undefined, keep: false },
  manual: { text: "Sharing manual position", Icon: IconMapPin, c: undefined, keep: true },
  none: { text: "Sharing on · no position", Icon: IconMapPinOff, c: "warning.4", keep: true },
} as const;

export const CONNECTION_TEXT = {
  idle: "TAK idle",
  connecting: "Connecting to TAK…",
  live: "TAK live",
  down: "TAK disconnected",
};

/** The freshness line operators glance at: where the cursor is, and how current the picture is. */
export const StatusBar = ({
  status,
  callsign,
  cursor: pointer,
  coordFormat,
  itemCount,
  planName,
  sharing,
  shareReason,
  onOpenSharing,
}: Props) => {
  const share = SHARING[sharing];
  const now = useNow(1000);
  const cursor = useCursor(pointer);

  return (
    <Group className="tak-statusbar" gap="md" wrap="nowrap">
      <Text fz="xs" c={status.connection === "live" ? undefined : "warning.4"}>
        {/* Only the connection is announced: the ticking age and the pointer would never stop. */}
        <span role="status">{CONNECTION_TEXT[status.connection]}</span>
        {status.lastMessageAt ? ` · last message ${formatAge(now - status.lastMessageAt)} ago` : ""}
      </Text>
      {status.backfillDaysLeft > 0 && (
        <Text fz="xs" c="dimmed">
          {status.savedThrough
            ? `Saved picture from ${formatAge(now - status.savedThrough)} ago · catching up…`
            : `Loading history… ${status.backfillDaysLeft} d left`}
        </Text>
      )}
      {status.historyFailed && (
        <Text fz="xs" c="warning.4" data-keep>
          History incomplete · retried on reconnect
        </Text>
      )}
      <Text fz="xs" c="dimmed">
        {itemCount} items
      </Text>
      {/* Where a change goes, visible with the drawing tools closed too. */}
      <Text
        fz="xs"
        c={planName ? "accent.4" : "dimmed"}
        fw={planName ? 600 : undefined}
        data-keep={planName ? true : undefined}
      >
        {planName ? `Changes go to plan ${planName}` : "Changes go to TAK"}
      </Text>
      {/* Opens the switch rather than flipping it: a stray click must not broadcast where the user is. */}
      <UnstyledButton
        className="tak-statusbar-sharing"
        onClick={onOpenSharing}
        title={shareReason ?? "Position sharing"}
        data-keep={share.keep || undefined}
      >
        <Text fz="xs" c={share.c} span>
          <share.Icon size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />
          {share.text}
        </Text>
      </UnstyledButton>
      {/* The header names the signed-in callsign; only its absence needs saying here. */}
      {callsign === "" && (
        <Text fz="xs" c="warning.4" data-keep>
          No callsign: changes to TAK are disabled
        </Text>
      )}
      {cursor && (
        <Text fz="xs" className="tak-mono tak-cursor-readout" ml="auto" title="Under the pointer">
          {formatCoord(cursor, coordFormat)}
        </Text>
      )}
    </Group>
  );
};
