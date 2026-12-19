import { Group, Text, UnstyledButton } from "@mantine/core";
import {
  IconBroadcast,
  IconClipboardList,
  IconHistory,
  IconLoader2,
  IconMapPin,
  IconMapPinOff,
  IconMoon,
  IconPlugConnectedX,
  IconPointFilled,
  IconSun,
} from "@tabler/icons-react";
import { formatAge, formatClockSeconds } from "../time.ts";
import { useNow } from "../use-now.ts";
import { type CoordFormat, formatCoord } from "./coords.ts";
import { BRIGHTNESS, type Brightness, nextBrightness } from "./display.ts";
import { type Cursor, useCursor } from "./map/cursor.ts";
import { writeTargetLabel } from "./MapChrome.tsx";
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
  /** The GPS fix's accuracy in metres, while sharing one. */
  accuracy?: number;
  /** Why sharing is unavailable, or undefined when it is. */
  shareReason?: string;
  onOpenSharing: () => void;
  brightness: Brightness;
  onBrightness: (brightness: Brightness) => void;
  /** The key that cycles the brightness, if bound. */
  brightnessKey?: string;
  /** The replayed moment, while replaying. */
  replayAt?: number;
};

export type PositionSharing = "off" | "gps" | "manual" | "none";

const SHARING = {
  off: { text: "Position not shared", Icon: IconMapPinOff, c: "dimmed", keep: true },
  gps: { text: "Position shared", Icon: IconMapPin, c: "success.4", keep: false },
  manual: { text: "Manual position shared", Icon: IconMapPin, c: "success.4", keep: true },
  none: { text: "Sharing on · no position", Icon: IconMapPinOff, c: "warning.4", keep: true },
} as const;

const CONNECTION_LOOK = {
  idle: { Icon: IconPointFilled, c: "dimmed" },
  connecting: { Icon: IconLoader2, c: "warning.4" },
  live: { Icon: IconPointFilled, c: "success.4" },
  down: { Icon: IconPlugConnectedX, c: "warning.4" },
} as const;

const chipIcon = { size: 14, style: { verticalAlign: "-2px", marginRight: 4 } } as const;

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
  accuracy,
  shareReason,
  onOpenSharing,
  brightness,
  onBrightness,
  brightnessKey,
  replayAt,
}: Props) => {
  const share = SHARING[sharing];
  const connection = CONNECTION_LOOK[status.connection];
  const now = useNow(1000);
  const cursor = useCursor(pointer);

  return (
    <Group className="tak-statusbar" gap="md" wrap="nowrap">
      <Text fz="xs" fw={600} c={connection.c} className="tak-status-chip">
        <connection.Icon {...chipIcon} />
        {/* Only the connection is announced: the ticking age and the pointer would never stop. */}
        <span role="status">{CONNECTION_TEXT[status.connection]}</span>
        {status.lastMessageAt ? ` · ${formatAge(now - status.lastMessageAt)}` : ""}
      </Text>
      {replayAt !== undefined && (
        <Text fz="xs" fw={700} c="warning.4" className="tak-status-chip" data-keep>
          <IconHistory {...chipIcon} />
          Replay {formatClockSeconds(replayAt)}
        </Text>
      )}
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
      {/* Opens the switch rather than flipping it: a stray click must not broadcast where the user is. */}
      <UnstyledButton
        className="tak-statusbar-sharing"
        onClick={onOpenSharing}
        title={shareReason ?? "Position sharing"}
        data-keep={share.keep || undefined}
      >
        <Text fz="xs" fw={600} c={share.c} span className="tak-status-chip">
          <share.Icon {...chipIcon} />
          {share.text}
          {sharing === "gps" && accuracy !== undefined ? ` · ±${Math.round(accuracy)} m` : ""}
        </Text>
      </UnstyledButton>
      {/* Where a change goes, visible with the drawing tools closed too. */}
      <Text
        fz="xs"
        fw={600}
        c={planName ? "accent.4" : "dark.0"}
        className="tak-status-chip"
        data-keep={planName ? true : undefined}
      >
        {planName ? <IconClipboardList {...chipIcon} /> : <IconBroadcast {...chipIcon} />}
        {writeTargetLabel(planName)}
      </Text>
      <Text fz="xs" c="dimmed">
        {itemCount} items
      </Text>
      {/* The header names the signed-in callsign; only its absence needs saying here. */}
      {callsign === "" && (
        <Text fz="xs" c="warning.4" data-keep>
          No callsign: changes to TAK are disabled
        </Text>
      )}
      {/* One step per click, like the key: Day, Dim, Night. */}
      <UnstyledButton
        className="tak-statusbar-brightness"
        ml="auto"
        onClick={() => onBrightness(nextBrightness(brightness))}
        title={`Map brightness${brightnessKey ? ` (${brightnessKey})` : ""}: click for ${BRIGHTNESS[nextBrightness(brightness)]}`}
        data-keep
      >
        <Text
          fz="xs"
          fw={600}
          c={brightness === "day" ? "dark.0" : "accent.4"}
          span
          className="tak-status-chip"
        >
          {brightness === "day" ? <IconSun {...chipIcon} /> : <IconMoon {...chipIcon} />}
          Map: {BRIGHTNESS[brightness]}
        </Text>
      </UnstyledButton>
      {cursor && (
        <Text fz="xs" className="tak-mono tak-cursor-readout" title="Under the pointer">
          {formatCoord(cursor, coordFormat)}
        </Text>
      )}
    </Group>
  );
};
