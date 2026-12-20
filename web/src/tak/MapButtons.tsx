import { ActionIcon, Alert } from "@mantine/core";
import { IconCurrentLocation, IconGlobe, IconPlugConnectedX } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { bearingLabel, setTilted, use3D } from "./map/camera.ts";
import { TM35FIN } from "./map/tm35fin.ts";
import type { TakStatus } from "./session.ts";

const GlobeButton = ({ map }: { map: MapLibreMap }) => {
  const [projection, setProjection] = useState(() => map.getProjection()?.type);
  const localZoom = useRef(0);
  useEffect(() => {
    const refresh = () => setProjection(map.getProjection()?.type);
    map.on("projectiontransition", refresh);
    return () => {
      map.off("projectiontransition", refresh);
    };
  }, [map]);
  const globe = projection === "globe";
  const label =
    projection === TM35FIN
      ? "Select OpenStreetMap in Maps to use the globe"
      : globe
        ? "Return to flat map"
        : "Show globe";
  const toggle = () => {
    if (projection === TM35FIN) return;
    map.stop();
    const zoom = map.getZoom();
    const center = map.getCenter();
    // MapLibre scales the sphere by latitude, including during a drag.
    const { clientWidth, clientHeight } = map.getContainer();
    const scale = Math.cos((center.lat * Math.PI) / 180);
    const overview = Math.log2((Math.min(clientWidth, clientHeight) * Math.PI * scale) / 512);
    if (!globe) localZoom.current = zoom;
    map.setProjection({ type: globe ? "mercator" : "globe" });
    // Show curvature immediately, then keep the user's zoom if they explored closer.
    if (!globe || zoom <= overview + 0.01)
      map.easeTo({
        center,
        zoom: globe ? localZoom.current : Math.min(overview, zoom),
        duration: 600,
      });
  };
  return (
    <ActionIcon
      size="md"
      variant="default"
      aria-label={label}
      title={label}
      aria-pressed={globe}
      aria-disabled={projection === TM35FIN}
      onClick={toggle}
    >
      <IconGlobe size={18} />
    </ActionIcon>
  );
};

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
      <GlobeButton map={map} />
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
        : "Can't connect to TAK. Open BattleOps from the deploy app so your device certificate is used. TAK may also be unreachable."}
    </Alert>
  );
};
