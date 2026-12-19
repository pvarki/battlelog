import { ActionIcon, Alert, Button } from "@mantine/core";
import { IconCurrentLocation, IconPlugConnectedX, IconUrgent } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { createPortal } from "react-dom";
import type { TakStatus } from "./session.ts";

/** Locate, in MapLibre's own control stack under zoom and compass: the right edge holds only the view. */
export const MapButtons = ({
  map,
  locating,
  onLocate,
}: {
  map: MapLibreMap | undefined;
  locating: boolean;
  onLocate: () => void;
}) => {
  const controls = map?.getContainer().querySelector<HTMLElement>(".maplibregl-ctrl-top-right");
  if (!map || !controls) return null;
  return createPortal(
    <div className="maplibregl-ctrl tak-map-buttons">
      <ActionIcon
        className="tak-locate"
        variant="default"
        size="md"
        aria-label="Locate me"
        title="Locate me (shown only to you)"
        aria-pressed={locating}
        onClick={onLocate}
      >
        <IconCurrentLocation size={18} />
      </ActionIcon>
    </div>,
    controls,
  );
};

/** Raise emergency, alone in the map's corner so it is never hit for a map button, nor missed. */
export const SosButton = ({
  active,
  reason,
  onRaise,
}: {
  /** Whether the user's own alert is up. */
  active: boolean;
  /** Why the user can't raise one, if so. */
  reason: string | undefined;
  onRaise: () => void;
}) => (
  <Button
    className="tak-sos"
    color="danger"
    leftSection={<IconUrgent size={18} />}
    title={reason ?? (active ? "Your emergency is up" : "Raise emergency")}
    aria-label="Raise emergency"
    aria-pressed={active}
    disabled={!!reason}
    onClick={onRaise}
  >
    SOS
  </Button>
);

export const ConnectionBanner = ({ status }: { status: TakStatus }) => {
  if (status.connection !== "down") return null;
  return (
    // Amber and outlined: filled red is kept for emergencies, which must stand out above this.
    <Alert color="warning" variant="outline" icon={<IconPlugConnectedX size={18} />}>
      {status.everConnected
        ? "Connection to TAK lost — reconnecting. The map shows the last known picture."
        : "Can't connect to TAK. Open BattleLog from the deploy app so your device certificate is used. TAK may also be unreachable."}
    </Alert>
  );
};
