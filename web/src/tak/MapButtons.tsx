import { ActionIcon, Alert } from "@mantine/core";
import { IconCurrentLocation, IconPlugConnectedX } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { bearingLabel, setTilted, use3D } from "./map/camera.ts";
import type { TakStatus } from "./session.ts";

const CameraButton = ({ map }: { map: MapLibreMap }) => {
  const [heading, setHeading] = useState(() => bearingLabel(map.getBearing()));
  const tilted = use3D(map);
  useEffect(() => {
    const refresh = () => {
      setHeading(bearingLabel(map.getBearing()));
    };
    map.on("rotate", refresh);

    return () => {
      map.off("rotate", refresh);
    };
  }, [map]);
  const label = tilted ? "Switch to 2D" : "Switch to 3D";
  return (
    <>
      <span className="tak-heading tak-mono" title="Map bearing">
        {heading}
      </span>
      <ActionIcon
        size="md"
        variant="default"
        aria-label={label}
        title={label}
        onClick={() => setTilted(map, !tilted)}
      >
        {tilted ? "2D" : "3D"}
      </ActionIcon>
    </>
  );
};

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
      <CameraButton map={map} />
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
