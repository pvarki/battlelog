import { ActionIcon, Alert } from "@mantine/core";
import { IconCurrentLocation, IconPlugConnectedX } from "@tabler/icons-react";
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
