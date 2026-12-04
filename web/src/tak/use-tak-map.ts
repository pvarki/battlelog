import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { useTakSession } from "./connect.ts";
import type { Position, TakItem } from "./core/cot.ts";
import { takSender, useTakIdentity } from "./core/identity.ts";
import { setTakPresence } from "./core/presence.ts";
import { useTakItems, useTakStatus, useTakTracks } from "./core/session.ts";
import { useShownEventLayers } from "./event-layers/useShownEventLayers.ts";
import { useMapSources } from "./map/basemaps.ts";
import { centreOnItem, flyToPosition } from "./map/camera.ts";
import { createCursor } from "./map/cursor.ts";
import { useMissions, useMissionsSync } from "./missions/store.ts";
import { useMissionSubscriptions } from "./missions/writes.ts";
import { workspacePicture } from "./picture.ts";
import type { Plan } from "./plans/plans.ts";
import type { useMapSettings } from "./settings.ts";
import { type Selection, useCentreWhenReady, useSelection } from "./use-selection.ts";

/**
 * What every TAK map is built on, the Map page and dashboard views alike: the
 * held session and its picture, who the user is (announced to TAK), the map
 * sources, the missions shown, the selection and the BattleLog layers, and the
 * map with its camera. A view adds only what it offers on top.
 */
export const useTakMap = ({
  settings,
  shownMissions,
  browsedMissions = [],
  selection,
  onSelect,
  centreOnSelection,
  shownLayerIds,
  replay,
  activePlan,
}: {
  /** The viewer's map settings, which the view's own choices are usually made from. */
  settings: ReturnType<typeof useMapSettings>;
  /** Missions whose items are drawn; also subscribed to, for their changes. */
  shownMissions: ReadonlySet<string>;
  /** Missions loaded besides, e.g. one open in a drawer. */
  browsedMissions?: string[];
  selection?: Selection;
  onSelect?: (selection: Selection) => void;
  centreOnSelection?: boolean;
  shownLayerIds: ReadonlySet<string>;
  /** Set while replaying: the live picture gives way at once, the frame shows once it has loaded. */
  replay?: { frame: { at: number; items: TakItem[] } | undefined };
  activePlan?: Plan;
}) => {
  useTakSession();
  const picture = useTakItems();
  const tracks = useTakTracks();
  const status = useTakStatus();
  const identity = useTakIdentity();
  const { callsign, sender, clientUid } = identity;
  // Other tabs announce this same user; BattleLog never lists itself.
  const liveItems = picture.filter((i) => i.uid !== sender.uid);
  // Identity only, never a position: TAK routes Data Sync updates to whoever announces themselves.
  useEffect(() => {
    setTakPresence(
      callsign ? { ...takSender(callsign), team: settings.team, role: settings.role } : undefined,
    );
  }, [callsign, settings.team, settings.role]);
  const sources = useMapSources(settings.customSources, clientUid);
  const sourceById = (id: string | null | undefined) => sources.find((s) => s.id === id);

  useMissionsSync([...shownMissions, ...browsedMissions], clientUid);
  useMissionSubscriptions([...shownMissions], clientUid);
  const missions = useMissions();

  const selected = useSelection({ selection, onSelect, centreOnSelection });
  const layers = useShownEventLayers({
    shownLayerIds,
    replayAt: replay?.frame?.at,
    selectedEventId: selected.selectedEventId,
  });
  const { items, missionItem, currentItem } = workspacePicture({
    replaying: !!replay,
    replayItems: replay?.frame?.items,
    selfUid: sender.uid,
    liveItems,
    missions,
    shownMissions,
    activePlan,
  });

  const mapRef = useRef<MapLibreMap>(undefined);
  const [map, setMap] = useState<MapLibreMap>();
  const [cursor] = useState(createCursor);
  const flyTo = (position: Position) => mapRef.current && flyToPosition(mapRef.current, position);
  const centreOn = (item: TakItem) => mapRef.current && centreOnItem(mapRef.current, item);

  useCentreWhenReady(selected.pendingCentre, (target) => {
    if (!mapRef.current) return false;
    const item = target.tak ? currentItem(target.tak) : undefined;
    const event = layers.selectedEvent;
    const point = target.event && event?.eventId === target.event && event?.locationPoint;
    if (item) centreOn(item);
    else if (point) flyTo([point.lng, point.lat]);
    return !!(item || point);
  });

  return {
    status,
    ...identity,
    liveItems,
    tracks,
    sources,
    sourceById,
    missions,
    ...selected,
    ...layers,
    items,
    missionItem,
    currentItem,
    mapRef,
    map,
    setMap,
    cursor,
    flyTo,
    centreOn,
  };
};
