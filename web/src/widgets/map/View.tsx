import { Button, Tooltip } from "@mantine/core";
import { IconLock } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { dashboardRoute } from "../../routes.tsx";
import { hiddenExcept } from "../../tak/core/overlays.ts";
import { DEFAULT_BASEMAP } from "../../tak/map/basemaps.ts";
import { viewOf } from "../../tak/map/MapCanvas.tsx";
import { TakMapView } from "../../tak/TakMapView.tsx";
import { effectiveMap, type MapConfig, SAME_AS_MAP_PAGE } from "./widget.ts";

const MapWidgetView = ({ config, editMode, updateConfig }: WidgetViewProps<MapConfig>) => {
  const [map, setMap] = useState<MapLibreMap>();
  const { event, tak } = dashboardRoute.useSearch();
  const navigate = dashboardRoute.useNavigate();
  const effective = effectiveMap(config);
  // Locking is offered once the map has moved from where it opened or was last locked.
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!map) return;
    const onMove = () => setMoved(true);
    map.on("moveend", onMove);
    return () => {
      map.off("moveend", onMove);
    };
  }, [map]);
  // Leaving edit mode shows what viewers get: back to the locked view, flat as a map opens.
  const wasEditing = useRef(editMode);
  useEffect(() => {
    const left = wasEditing.current && !editMode;
    wasEditing.current = editMode;
    if (!left || !map || !config.view) return;
    map.jumpTo({ ...config.view, pitch: 0 });
    setMoved(false);
  }, [editMode, map, config.view]);
  return (
    <div className="tak-widget">
      <TakMapView
        view={config.view}
        // Left unset, the first map: the one placing it sees what viewers get.
        basemap={
          config.basemap === SAME_AS_MAP_PAGE ? undefined : (config.basemap ?? DEFAULT_BASEMAP)
        }
        overlay={config.overlay}
        dim={config.dim}
        mgrsGrid={config.mgrsGrid}
        tracks={config.tracks}
        hiddenGroups={config.groups?.length ? hiddenExcept(config.groups) : undefined}
        missions={config.missions}
        eventLayers={config.eventLayers}
        follow={config.follow}
        symbolScale={effective.symbolScale}
        controls={effective.controls}
        // Whoever edits the dashboard can always frame the map to lock it; the limits are for viewers.
        move={editMode || effective.move}
        zoom={editMode || effective.zoom}
        select={effective.select}
        cardActions={effective.cardActions}
        selection={{ event, tak }}
        // An event picked here keeps the TAK selection that widgets following it narrow to.
        onSelect={
          effective.shareSelection
            ? (next) =>
                navigate({
                  search: (prev) =>
                    next.event ? { ...prev, event: next.event } : { ...prev, ...next },
                  replace: true,
                })
            : undefined
        }
        centreOnSelection={effective.centreOnSelection}
        answerPicks={effective.answerPicks}
        onMap={setMap}
      />
      {editMode && map && (
        <Tooltip
          label={
            moved
              ? "Every viewer starts from this view and can still move the map. Turn it off in the widget's settings, under Where it looks."
              : "Move the map to where every viewer should start, then lock it."
          }
          multiline
          w={260}
        >
          <Button
            className="tak-widget-pin"
            size="xs"
            leftSection={<IconLock size={14} />}
            // data-disabled rather than disabled, so the tooltip still says why.
            data-disabled={!moved || undefined}
            onClick={() => {
              if (!moved) return;
              updateConfig({ ...config, view: viewOf(map) });
              setMoved(false);
            }}
          >
            Lock map here
          </Button>
        </Tooltip>
      )}
    </div>
  );
};

export default MapWidgetView;
