import { Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconLoader2, IconPlugConnectedX, IconPointFilled } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { t } from "../i18n/index.ts";
import { useCallsign } from "./identity.ts";
import { type TakConnection, useTakStatus } from "./session.ts";

const LOOK = {
  live: { Icon: IconPointFilled, c: "success.4", label: t("tak.takIndicator.takLive") },
  connecting: { Icon: IconLoader2, c: "warning.4", label: t("tak.takIndicator.takConnecting") },
  down: { Icon: IconPlugConnectedX, c: "warning.4", label: t("tak.takIndicator.takDisconnected") },
} as const;

/** TAK health and the user's callsign in the header, while a TAK view is open. */
export const TakIndicator = () => {
  const { connection, everConnected } = useTakStatus();
  const callsign = useCallsign();
  const previous = useRef<TakConnection>(connection);

  useEffect(() => {
    // A lost connection already shows on the map and in the status bar; only the return is news.
    if (connection === "live" && previous.current === "down" && everConnected) {
      notifications.show({ color: "success", message: t("tak.takIndicator.takReconnected") });
    }
    previous.current = connection;
  }, [connection, everConnected]);

  if (connection === "idle") return null;
  const { Icon, c, label } = LOOK[connection];
  return (
    <Group
      gap={4}
      c={c}
      title={label}
      role="status"
      aria-label={`${callsign ?? "TAK"}: ${label}`}
      wrap="nowrap"
    >
      <Icon size={16} stroke={1.5} />
      {/* A phone's header has no room for the callsign; the icon still shows the connection. */}
      <Text fz="xs" fw={600} c="dark.0" visibleFrom="sm">
        {callsign ? `TAK · ${callsign}` : "TAK"}
      </Text>
      <Text fz="xs" visibleFrom="sm">
        {connection === "live" ? "" : label}
      </Text>
    </Group>
  );
};
