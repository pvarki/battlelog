import "./tak.css";
import { Button, Drawer, Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconMapPin, IconRoute, IconX } from "@tabler/icons-react";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { openGuide, useAutoGuide } from "../guides/store.ts";
import { useOpendefencePlugins } from "../opendefence-plugins.ts";
import { useStoredSetting } from "../stored-setting.ts";
import { ACCENT } from "../theme.ts";
import { useNow } from "../use-now.ts";
import { useIsMobile } from "../viewport.ts";
import { NEEDS_POSITION } from "./bloodhound/bloodhound.ts";
import { BloodhoundChip } from "./bloodhound/BloodhoundChip.tsx";
import { useBloodhound } from "./bloodhound/useBloodhound.ts";
import { type ChatRoom, directRoom, isUnread, newChatEvent, READ_AT_KEY } from "./chat/chat.ts";
import { ChatDrawer } from "./chat/ChatDrawer.tsx";
import { useChatMessages } from "./chat/store.ts";
import { NO_CALLSIGN } from "./checklists/ChecklistDetail.tsx";
import { ChecklistsDrawer } from "./checklists/ChecklistsDrawer.tsx";
import { deleteEvent } from "./commands.ts";
import { CommandBar, openCommandBar } from "./commands/CommandBar.tsx";
import { useTakSession } from "./connect.ts";
import { ContactsDrawer } from "./contacts/ContactsDrawer.tsx";
import { recipientGroups } from "./contacts/SendTo.tsx";
import { formatCoord } from "./coords.ts";
import { checkAreaSave } from "./corridors/area-edit.ts";
import { AreaConflict } from "./corridors/AreaConflict.tsx";
import { endCorridor, readdPublished, sendCorridorChange } from "./corridors/CorridorActions.tsx";
import { type CorridorContext, CorridorForm, LAST_FEED_KEY } from "./corridors/CorridorForm.tsx";
import { droneDrawerFeeds } from "./corridors/drone-feed.ts";
import { useUnits } from "./corridors/units.ts";
import { type Position, type TakItem, toChange } from "./cot.ts";
import { sendTestMarker } from "./dev-test-write.ts";
import { nextBrightness } from "./display.ts";
import { TouchDensity } from "./DisplayControls.tsx";
import { DrawMenu } from "./drawing/DrawMenu.tsx";
import { DrawReadout } from "./drawing/DrawReadout.tsx";
import { DrawToolbar, UndoButton } from "./drawing/DrawToolbar.tsx";
import { editGeometryEvent, editTarget } from "./drawing/edit-geometry.ts";
import { MarkButton } from "./drawing/MarkPalette.tsx";
import { MeasurePanel } from "./drawing/MeasurePanel.tsx";
import { centreOfItems, movedEvent, offsetBetween } from "./drawing/move-items.ts";
import { endAt, positionsOf } from "./drawing/rab.ts";
import { RabCard } from "./drawing/RabCard.tsx";
import { canHaveRings } from "./drawing/rings-look.ts";
import { SelectionPanel } from "./drawing/SelectionPanel.tsx";
import type { TacticalGraphic } from "./drawing/tactical-graphics.ts";
import { type Drawn, type Tool, useDrawing } from "./drawing/useDrawing.ts";
import { useDrawingWorkflow } from "./drawing/useDrawingWorkflow.tsx";
import { useMeasure } from "./drawing/useMeasure.ts";
import { useRabLine } from "./drawing/useRabLine.ts";
import { DronesDrawer } from "./DronesDrawer.tsx";
import { ownEmergencyUid } from "./emergency/emergency.ts";
import { EmergencyBanner } from "./emergency/EmergencyBanner.tsx";
import {
  EmergencyCorner,
  PickEmergencyBanner,
  useRaiseEmergency,
} from "./emergency/RaiseEmergency.tsx";
import { EventDetails } from "./event-layers/EventDetails.tsx";
import { EventLayerFeeds, StaleLayersBanner } from "./event-layers/EventLayerFeeds.tsx";
import { useShownEventLayers } from "./event-layers/useShownEventLayers.ts";
import { breachEvent } from "./geofence/geofence.ts";
import { GeofenceBanner } from "./geofence/GeofenceBanner.tsx";
import { useGeofenceAlerts } from "./geofence/useGeofenceAlerts.ts";
import { takSender } from "./identity.ts";
import { withAges } from "./item-ages.ts";
import { anchorOf, hasPosition, labelOf } from "./items.ts";
import { useItemListSettings } from "./items/FilterControls.tsx";
import { tagKey } from "./items/hashtags.ts";
import {
  type ActionExtra,
  deletable,
  isPointItem,
  itemActions,
  type MoreAction,
  type RingAction,
  ringActions,
} from "./items/item-actions.ts";
import { ItemDetails } from "./items/ItemDetails.tsx";
import { ItemsDrawer } from "./items/ItemsDrawer.tsx";
import { tagEvents } from "./items/tagging.ts";
import { TrackDetails } from "./items/TrackDetails.tsx";
import { OWN_TRACK, useTrackView } from "./items/use-track-view.ts";
import { useKeymap } from "./keys/useKeymap.ts";
import { AreaSelection } from "./layers/AreaSelection.tsx";
import { LayersDrawer } from "./layers/LayersDrawer.tsx";
import { nextViewName, viewOf } from "./layers/saved-views.ts";
import { ActionRing } from "./map/ActionRing.tsx";
import { DEFAULT_BASEMAP, type MapSource, projectionOf, useMapSources } from "./map/basemaps.ts";
import { centreOnItem, flyToPosition, setCameraMode } from "./map/camera.ts";
import { CentreDesignator } from "./map/CentreDesignator.tsx";
import { createCursor } from "./map/cursor.ts";
import { lockPosition, useLockOn } from "./map/follow.ts";
import { GoToCard } from "./map/GoToCard.tsx";
import { LockChip } from "./map/LockChip.tsx";
import { drawnOverlays } from "./map/map-overlays.ts";
import { MapCanvas, viewOf as cameraView } from "./map/MapCanvas.tsx";
import { MapMenu } from "./map/MapMenu.tsx";
import { OffscreenIndicators } from "./map/OffscreenIndicators.tsx";
import { PickChooser } from "./map/PickChooser.tsx";
import { redXLabel } from "./map/redx.ts";
import { RedX } from "./map/RedX.tsx";
import { demMap, terrainProblem } from "./map/terrain.ts";
import { useTerrain } from "./map/terrain-layer.ts";
import { ConnectionBanner, MapButtons } from "./MapButtons.tsx";
import { MapChrome } from "./MapChrome.tsx";
import { MissionsDrawer } from "./missions/MissionsDrawer.tsx";
import { OnlyFeedChip } from "./missions/OnlyFeedChip.tsx";
import { feedItemUids, useMissions, useMissionsSync } from "./missions/store.ts";
import { useMissionSubscriptions } from "./missions/writes.ts";
import { isUnreadNotice, type Notice } from "./notifications/notices.ts";
import { NoticeSources } from "./notifications/NoticeSources.tsx";
import { NotificationsDrawer } from "./notifications/NotificationsDrawer.tsx";
import { useNotices } from "./notifications/store.ts";
import { SidePanel } from "./panel.tsx";
import { draftItems, mapItems, workspacePicture } from "./picture.ts";
import { PlanAccountGate } from "./plans/PlanAccountGate.tsx";
import { LOCAL_PLAN_ID, LOCAL_PLAN_NAME, planAccountLocked, usePlans } from "./plans/plans.ts";
import { PlansDrawer } from "./plans/PlansDrawer.tsx";
import { pluginFeatures } from "./plugin-features.ts";
import { positionSharing } from "./position/own-position.ts";
import { OwnPositionPanel } from "./position/OwnPositionPanel.tsx";
import { useOwnPosition } from "./position/useOwnPosition.ts";
import { replayMarks } from "./replay/replay.ts";
import { ReplayBanner, ReplayBar } from "./replay/ReplayBar.tsx";
import { DEFAULT_REPLAY_WINDOW_MS, useReplay } from "./replay/useReplay.ts";
import {
  holdPositionSharing,
  sendCot,
  setTakPresence,
  takStore,
  useTakItems,
  useTakStatus,
  useTakTracks,
} from "./session.ts";
import { useMapSettings } from "./settings.ts";
import { SettingsDrawer, type SettingsPage } from "./SettingsDrawer.tsx";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";
import { StatusBar } from "./StatusBar.tsx";
import type { MapView } from "./tools.ts";
import { describeStep } from "./undo.ts";
import { useMapTools } from "./use-map-tools.ts";
import { type Selection, useCentreWhenReady, useSelection } from "./use-selection.ts";
import { useTakWrites } from "./use-tak-writes.ts";
import { useWorkspaceKeys } from "./use-workspace-keys.ts";
import { VideoDock } from "./video/VideoDock.tsx";
import { workspaceCommands } from "./workspace-commands.tsx";
import { type DrawerId, focusRailButton, panelTitle, WorkspaceRail } from "./WorkspaceRail.tsx";

/** What the map is locked on: an item's uid, or the user's own. */
type Lock = { uid: string; name: string };

type Props = {
  /** Where the map opens, e.g. from an "Open in Map" link; absent = where this browser left it. */
  view?: MapView;
  /** Held in the page's URL, so a link can open the map on something. */
  selection?: Selection;
  onSelect?: (selection: Selection) => void;
};

/**
 * The TAK client on the Map page: map, item list, layers, drawing and item
 * details around one shared TAK session. Dashboards show `TakMapView` instead.
 */
export const TakWorkspace = (props: Props) => (
  <PlanAccountGate>
    {(callsign, canvasKey) => (
      <AccountWorkspace {...props} callsign={callsign} canvasKey={canvasKey} />
    )}
  </PlanAccountGate>
);

const AccountWorkspace = ({
  view,
  selection,
  onSelect,
  callsign,
  canvasKey,
}: Props & { callsign: string; canvasKey: number }) => {
  useTakSession();
  const picture = useTakItems();
  const tracks = useTakTracks();
  const status = useTakStatus();
  const now = useNow(60_000);
  // Other tabs announce this same user; BattleLog never lists itself.
  const liveItems = picture.filter((i) => i.uid !== takSender(callsign).uid);
  const settings = useMapSettings();
  const clientUid = callsign ? takSender(callsign).uid : undefined;
  // What works with the OpenDefence ATAK plugins: the Drones drawer and its tools, only where the
  // deployment uses them, and the corridor tool and list only while the setup doesn't switch them off.
  const plugins = useOpendefencePlugins() === true;
  const units = useUnits(plugins);
  const features = pluginFeatures(plugins, units.areasOn);
  const { corridors: corridorTool, drawerIds, hiddenActions } = features;
  const mapSources = useMapSources(settings.customSources, clientUid);
  const sourceById = (id: string | null) => mapSources.find((s) => s.id === id);
  const basemap = sourceById(settings.basemap) ?? (sourceById(DEFAULT_BASEMAP) as MapSource);
  const hidden = settings.hidden;
  const shownMissions = new Set(settings.shownMissions);
  const isMobile = useIsMobile();
  // First visit on this browser: the map's own tour. Phones lay the map out
  // differently, without the rail it points at.
  useAutoGuide("map", !isMobile);
  const [drawer, setDrawer] = useState<DrawerId | null>(isMobile ? null : "items");
  // `[` folds the panel to the rail; opening a drawer or selecting something unfolds it.
  const [collapsed, setCollapsed] = useState(false);
  const {
    selectedUid,
    selectedEventId,
    selectUid,
    selectEvent: selectEventId,
    pendingCentre,
  } = useSelection({ selection, onSelect });
  const setSelectedUid = (uid: string | undefined) => {
    if (uid) {
      setCollapsed(false);
      trackView.close();
    }
    selectUid(uid);
  };
  const selectEvent = (eventId: string | undefined) => {
    if (eventId) setCollapsed(false);
    selectEventId(eventId);
  };
  const [chooser, setChooser] = useState<{
    uids: string[];
    at: { x: number; y: number };
    position: Position;
  }>();
  const [openMission, setOpenMission] = useState<string>();
  const [openPlan, setOpenPlan] = useState<string>();
  const [settingsPage, setSettingsPage] = useState<SettingsPage>();
  const browsedMission = drawer === "missions" ? openMission : undefined;
  const [corridorFeed] = useStoredSetting({ key: LAST_FEED_KEY, defaultValue: "" });
  const missions = useMissions();
  // The Drones drawer lists the UAV feed, found by name, and the feed corridors last went to, even when
  // the map doesn't show them.
  const listedFeeds = droneDrawerFeeds(
    drawer === "drones",
    (missions.missions ?? []).map((m) => m.name),
    corridorFeed,
  );
  useMissionsSync(
    [...shownMissions, ...(browsedMission ? [browsedMission] : []), ...listedFeeds],
    clientUid,
  );
  useMissionSubscriptions([...shownMissions], clientUid);
  const plans = usePlans();
  const activePlan = plans.plans.find((p) => p.id === plans.activeId);
  const targetPlan = activePlan ?? plans.plans.find((p) => p.id === LOCAL_PLAN_ID);
  const targetName = activePlan?.name ?? LOCAL_PLAN_NAME;
  const localDraftOf = (uid: string) => targetPlan?.entries.find((e) => e.event.uid === uid);
  const replay = useReplay();
  const replaying = replay.windowMs !== undefined;
  const replayFrame = replaying ? replay.frame : undefined;
  // Wait for the selected plan to load before enabling edits.
  const planReason =
    plans.activeId && !activePlan
      ? plans.status === "failed"
        ? "The active plan couldn't be read from this browser: reload, or switch to My drafts in Plans"
        : "Opening the active plan…"
      : undefined;
  const blockedReason = replaying ? "Replaying history: go back to live to change TAK" : planReason;
  const shownLayerIds = settings.shownEventLayers;
  const {
    eventLayers,
    shownLayers,
    staleLayers,
    layerEvents,
    onLayerEvents,
    eventFeatures,
    selectedEvent,
    truncatedLayers,
  } = useShownEventLayers({ shownLayerIds, replayAt: replayFrame?.at, selectedEventId });
  const { items, missionItem, currentItem, onTak } = workspacePicture({
    replaying,
    replayItems: replayFrame?.items,
    selfUid: takSender(callsign).uid,
    liveItems,
    missions,
    shownMissions,
    activePlan: targetPlan,
    onlyFeed: settings.onlyFeed,
  });
  const {
    writeReason,
    submitAll,
    submit,
    forget,
    attachPhoto,
    readOnlyReason,
    canChange,
    latestStep,
    undoReason,
    undo,
  } = useTakWrites({
    activePlan,
    plans,
    missionItem,
    blockedReason,
    callsign,
  });
  const submitLabel = `Save to ${targetName}`;
  const resumeCamera = useRef<(MapView & { pitch: number; threeD: boolean }) | undefined>(
    undefined,
  );
  const mapRef = useRef<MapLibreMap>(undefined);
  const [map, setMap] = useState<MapLibreMap>();
  const dem = settings.dems.find(
    (d) =>
      settings.terrain.enabled &&
      d.id === settings.terrain.source &&
      !terrainProblem(d, projectionOf(basemap)),
  );
  useTerrain(map, dem, settings.terrain, () => {
    settings.setTerrain({ ...settings.terrain, enabled: false });
    notifications.show({
      color: "warning",
      message:
        "Elevation unavailable here. Showing the flat map. Re-enable terrain in Maps to retry.",
    });
  });
  const drawing = useDrawing(map);
  const [cursor] = useState(createCursor);
  const measure = useMeasure(map, cursor);
  const selected = selectedUid ? currentItem(selectedUid) : undefined;
  const drawnItems = mapItems(items, selected);
  const { keymap, shortcutOf } = useKeymap();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const contacts = recipientGroups(
    liveItems.filter((i) => i.team && i.callsign && i.callsign !== callsign),
  );
  const sendReason = !callsign
    ? "No callsign: open BattleLog from the deploy app to draw on TAK"
    : status.connection !== "live"
      ? "Not connected to TAK"
      : undefined;
  const drawReason = blockedReason ?? sendReason;
  const fenceAlerts = useGeofenceAlerts(liveItems, callsign);
  const sender = takSender(callsign);
  // Mission, plan and group controls write to TAK directly: none of them while replaying.
  const writerUid = callsign && !replaying ? sender.uid : undefined;
  const chatMessages = useChatMessages();
  const [chatReadAt] = useStoredSetting<Record<string, number>>({
    key: READ_AT_KEY,
    defaultValue: {},
  });
  // Under open details the chat is out of sight: its messages stay unread.
  const chatShown = drawer === "chat" && !collapsed && !selectedUid && !selectedEventId;
  const unreadChats = chatShown
    ? 0
    : chatMessages.filter((m) => isUnread(m, chatReadAt, sender.uid)).length;
  const [chatWith, setChatWith] = useState<ChatRoom>();
  const sharing = settings.sharePosition && !!callsign;
  useEffect(() => {
    const self = takSender(callsign);
    setTakPresence(callsign ? { ...self, team: settings.team, role: settings.role } : undefined);
  }, [callsign, settings.team, settings.role]);
  useEffect(() => (sharing ? holdPositionSharing() : undefined), [sharing]);
  const [ownCardOpen, setOwnCardOpen] = useState(false);
  const ownPosition = useOwnPosition(
    map,
    settings.sharePosition && callsign
      ? { ...sender, team: settings.team, role: settings.role }
      : undefined,
    {
      hidden: settings.hidePosition,
      watch: ownCardOpen,
      onMarkerClick: () => setOwnCardOpen(true),
    },
  );
  const raiseEmergency = useRaiseEmergency(map, sender, ownPosition.fix);
  const trackView = useTrackView({
    items,
    tracks: replayFrame?.tracks ?? tracks,
    liveTracks: tracks,
    hidden,
    showAll: settings.showAllTracks,
    ownFix: ownPosition.gpsFix?.position,
    replaying,
  });
  const hound = useBloodhound(map, ownPosition.fix, items);
  const self = { uid: sender.uid, position: ownPosition.fix?.position };
  const rabPositionOf = positionsOf(items, self);
  const rab = useRabLine(map, cursor, items, self, rabPositionOf, settings.units);
  const ownEmergency = callsign ? ownEmergencyUid(sender) : undefined;
  const notices = useNotices();
  const badges: Partial<Record<DrawerId, number>> = {
    chat: unreadChats,
    notifications: drawer === "notifications" ? 0 : notices.filter(isUnreadNotice).length,
  };
  const chatContacts = liveItems
    .flatMap((i) =>
      i.team && i.callsign && i.callsign !== callsign
        ? [{ uid: i.uid, callsign: i.callsign, team: i.team, role: i.role }]
        : [],
    )
    .sort((a, b) => a.callsign.localeCompare(b.callsign));
  const nameFor = (label: string) =>
    `${label} ${liveItems.filter((i) => i.callsign?.startsWith(`${label} `)).length + 1}`;
  const [corridorForm, setCorridorForm] = useState<{ item: TakItem; reopen: boolean }>();
  // The corridor as it was when "Edit area" began, and the later copy Save found over it.
  const [areaStart, setAreaStart] = useState<TakItem>();
  const [areaMoved, setAreaMoved] = useState<TakItem>();
  const corridorWrites = {
    sender,
    clientUid: writerUid,
    missions: missions.missions ?? [],
    // Every change is staged in a plan or My drafts; feeds hear of it when it is sent.
    planActive: true,
    planName: targetName,
    units: units.units,
    submitAll,
  };
  const listedCorridors = listedFeeds.flatMap((feed) => {
    const contents = missions.contents.get(feed);
    return contents?.kind === "loaded"
      ? contents.items.filter((i) => i.corridor && (takStore.deletedAt(i.uid) ?? -1) < i.time)
      : [];
  });
  const corridorItems =
    listedCorridors.length > 0 && !replaying ? [...items, ...listedCorridors] : items;
  const corridors: CorridorContext = {
    sender,
    clientUid: writerUid,
    names: items.flatMap((i) => i.callsign ?? []),
    missions,
    planName: targetName,
    disabledReason: writeReason,
    currentItem,
    onTak,
    submitAll,
    forget,
  };
  const {
    previewOf: drawingPreview,
    dialog: drawingDialog,
    setTacticalLook,
    setRingsLook,
    startRingsOn,
    ringsEditedUid,
  } = useDrawingWorkflow({ map, drawing, sender, nameFor, submit, submitLabel, corridors });
  const tools = useMapTools({
    drawing,
    measure,
    rab,
    nameFor,
    setRingsLook,
    selectedUid,
    setSelectedUid,
  });
  const { grouped, toggleGrouped, addToGroup, clearGroup } = tools;
  const groupItems = items.filter((i) => grouped.has(i.uid));
  const movableItems = groupItems.filter((i) => canChange(i) && editTarget(i));
  // An area is never deleted: ending it is the only way to finish one.
  const deletableItems = groupItems.filter((i) => canChange(i) && deletable(i));
  const areas = groupItems.filter((i) => i.corridor).length;
  const moveGroupTo = (target: Position) => {
    const by = offsetBetween(centreOfItems(movableItems), target);
    void submitAll(movableItems.map((item) => movedEvent(item, by)));
    tools.stopMode();
  };
  const movedPreview = (target: Position) => {
    const by = offsetBetween(centreOfItems(movableItems), target);
    return movableItems.flatMap((item) => {
      const change = toChange(movedEvent(item, by));
      return change?.kind === "upsert" ? [change.item] : [];
    });
  };
  const previewOf = (sketch: Drawn | undefined, cursor: Position | undefined): TakItem[] =>
    tools.movingGroup ? (cursor ? movedPreview(cursor) : []) : drawingPreview(sketch, cursor);
  const callsignOf = (uid: string) => liveItems.find((i) => i.uid === uid)?.callsign;
  const missionsOf = (uid: string) =>
    (missions.missions ?? []).filter((m) => m.itemUids.includes(uid)).map((m) => m.name);

  // ATAK's lock: kept centred until something else moves the map, then offered back.
  const [lock, setLock] = useState<Lock>();
  const [relock, setRelock] = useState<Lock>();
  const lockOn = (target: Lock) => {
    setRelock(undefined);
    setLock(target);
  };
  const unlock = (offerRelock: boolean) => {
    if (!lock) return;
    setRelock(offerRelock ? lock : undefined);
    setLock(undefined);
  };
  const lockedItemGone =
    !!lock && lock.uid !== sender.uid && !items.some((i) => i.uid === lock.uid);
  useEffect(() => {
    if (!lockedItemGone || !lock) return;
    notifications.show({ message: `Stopped following ${lock.name}: no longer on the map` });
    setLock(undefined);
  }, [lockedItemGone, lock]);
  useLockOn(
    map,
    lock && lockPosition(lock.uid, items, { uid: sender.uid, position: ownPosition.fix?.position }),
  );
  const lockOnSelf = () => lockOn({ uid: sender.uid, name: "my position" });
  const lockOnItem = (item: TakItem) => lockOn({ uid: item.uid, name: labelOf(item) });
  /** ATAK's Bloodhound tracks from the user's own position, so it needs one first. */
  const needsPosition = () => {
    if (ownPosition.fix) return false;
    notifications.show({ color: "warning", message: NEEDS_POSITION });
    return true;
  };
  const houndOf = (item: TakItem) => {
    if (!isPointItem(item) || !hasPosition(item) || item.uid === sender.uid) return undefined;
    const active = hound.item?.uid === item.uid;
    return {
      active,
      onToggle: () => {
        if (active) return hound.stop();
        if (needsPosition()) return;
        if (tools.pickingHoundTarget) tools.stopMode();
        hound.houndItem(item.uid);
      },
    };
  };
  const toggleHound = () => {
    if (hound.target) return hound.stop();
    if (tools.pickingHoundTarget) return tools.stopMode();
    if (needsPosition()) return;
    setPlacingSelf(false);
    tools.pickHoundTarget();
    if (isMobile) setDrawer(null);
  };
  const [placingSelf, setPlacingSelf] = useState(false);
  const placeSelf = () => {
    // One click, one meaning: no tool may take the placing click too.
    tools.stopMode();
    measure.stop();
    if (drawing.tool && !drawing.drawn) drawing.clear();
    setPlacingSelf(true);
    if (isMobile) setDrawer(null);
  };
  const shareReason = callsign
    ? undefined
    : "No callsign: open BattleLog from the deploy app to share";
  const sharingState = positionSharing({
    sharing,
    hidden: settings.hidePosition,
    gpsFix: ownPosition.gpsFix,
    fix: ownPosition.fix,
  });
  const locate = () => {
    if (!ownPosition.locating && lock?.uid !== sender.uid) unlock(true);
    ownPosition.toggleLocate();
  };

  const flyTo = (position: Position) => {
    unlock(true);
    return mapRef.current && flyToPosition(mapRef.current, position);
  };

  // A searched coordinate keeps a pin until the next search, Esc, or a click on it.
  const goToPin = useRef<Marker>(undefined);
  const clearGoToPin = () => {
    goToPin.current?.remove();
    goToPin.current = undefined;
  };
  const goTo = (position: Position) => {
    flyTo(position);
    clearGoToPin();
    const map = mapRef.current;
    if (!map) return;
    const pin = new Marker({ color: ACCENT }).setLngLat(position).addTo(map);
    pin.getElement().title = "Searched coordinate: click to remove";
    pin.getElement().addEventListener("click", clearGoToPin);
    goToPin.current = pin;
  };

  // ATAK's Red X: one at a time, in this browser only.
  const [redX, setRedX] = useState<Position>();
  const [goToCard, setGoToCard] = useState<{ initial?: Position }>();
  const toggleRedX = () => {
    if (tools.placingRedX) return tools.stopMode();
    setPlacingSelf(false);
    tools.placeRedX();
    if (isMobile) setDrawer(null);
  };
  const markAt = (position: Position) => {
    if (writeReason) return notifications.show({ color: "warning", message: writeReason });
    tools.beforeDrawing();
    drawing.markAt(position);
  };
  const houndTo = (position: Position) => {
    if (needsPosition()) return;
    tools.stopMode();
    hound.houndPoint(position);
  };

  const centreOn = (item: TakItem) => {
    if (lock?.uid !== item.uid) unlock(true);
    return mapRef.current && centreOnItem(mapRef.current, item);
  };

  useCentreWhenReady(pendingCentre, (target) => {
    if (!mapRef.current) return false;
    const item = target.tak ? currentItem(target.tak) : undefined;
    const point =
      target.event && selectedEvent?.eventId === target.event && selectedEvent?.locationPoint;
    if (item) centreOn(item);
    else if (point) flyTo([point.lng, point.lat]);
    return !!(item || point);
  });

  const pick = (item: TakItem) => {
    clearGroup();
    setSelectedUid(item.uid);
    centreOn(item);
    if (isMobile) setDrawer(null);
  };

  const toggleReplay = () => {
    if (replaying) return replay.stop();
    drawing.clear();
    measure.stop();
    replay.setWindowMs(DEFAULT_REPLAY_WINDOW_MS);
  };
  const openNotice = (notice: Notice) => {
    const item = notice.uid ? currentItem(notice.uid) : undefined;
    if (item) return pick(item);
    if (!notice.feed) return;
    setOpenMission(notice.feed);
    openDrawer("missions");
  };
  const { setFilters: setItemFilters } = useItemListSettings();
  const showTagged = (tag: string) => {
    setItemFilters({ tags: [tagKey(tag)] });
    setChatWith(undefined);
    openDrawer("items");
  };
  const openChatWith = (item: TakItem) => {
    setChatWith(directRoom(item.uid, item.callsign ?? item.uid));
    openDrawer("chat");
  };
  const editShape = (picked: TakItem) => {
    if (tools.laser) tools.stopMode();
    // A corridor is reshaped from its latest copy, whichever list the pick came from.
    const item = currentItem(picked.uid) ?? picked;
    if (!drawing.edit(item)) return;
    setAreaStart(item.corridor ? item : undefined);
    setAreaMoved(undefined);
    // The details sheet would cover the map being edited.
    if (isMobile) setSelectedUid(undefined);
  };
  /**
   * Saves the reshaped outline. A corridor's latest copy is the base, so what others changed besides the
   * outline stays; when they changed the outline too, the user chooses first, as in the corridor's form.
   */
  const saveEdit = (overrule = false) => {
    const uid = drawing.editing?.uid;
    const edited = drawing.edited();
    // From the item as it is now: what others changed while this was reshaped stays.
    const current = uid ? currentItem(uid) : undefined;
    const check = checkAreaSave({ start: areaStart, current, edited, overrule });
    // Phones refuse some outlines: the edit stays open to fix it. Another's change to it is the user's to choose about.
    if (check.kind === "problem")
      return notifications.show({ color: "warning", message: check.message });
    if (check.kind === "moved") return setAreaMoved(check.held);
    drawing.clear();
    if (!uid || !edited) return;
    if (current?.corridor)
      void sendCorridorChange(editGeometryEvent(current, edited), labelOf(current), corridorWrites);
    else if (current) submit(editGeometryEvent(current, edited));
    else
      notifications.show({
        color: "warning",
        message: "The item was deleted while you reshaped it; nothing was sent.",
      });
  };

  // ATAK's radial menu: a tap, right-click or long press on an item opens it.
  // A shape's ring opens where it was pressed, as ATAK's does; a point's on the point.
  const [ring, setRing] = useState<{ uid: string; at?: Position }>();
  const ringUid = ring?.uid;
  const ringItem = ringUid ? currentItem(ringUid) : undefined;
  const ringAnchor = ringItem && (ring?.at ?? anchorOf(ringItem));
  const [mapMenu, setMapMenu] = useState<{ at: { x: number; y: number }; position: Position }>();
  /** A ring choice the details panel carries out with its own dialogs. */
  const [detailsRequest, setDetailsRequest] = useState<MoreAction>();
  const actionExtra = (item: TakItem): ActionExtra => ({
    canMove: !!editTarget(item),
    bloodhound: !!houndOf(item),
    rangeBearing: true,
    rings: !writeReason && canHaveRings(item),
    track: !settings.showAllTracks,
  });
  const openRing = (item: TakItem, pressedAt?: Position) => {
    setChooser(undefined);
    setMapMenu(undefined);
    setRing({ uid: item.uid, at: isPointItem(item) ? undefined : pressedAt });
  };
  const runRing = (item: TakItem, anchor: Position, action: RingAction) => {
    setRing(undefined);
    switch (action) {
      case "details":
        return setSelectedUid(item.uid);
      case "chat":
        return openChatWith(item);
      case "track":
        return trackView.toggleListed(item.uid);
      case "follow":
        return lock?.uid === item.uid ? unlock(false) : lockOnItem(item);
      case "bloodhound":
        return houndOf(item)?.onToggle();
      case "move":
        setSelectedUid(item.uid);
        return editShape(item);
      case "rangeBearing":
        return tools.rabFrom(endAt(anchor, item));
      case "rings":
        return startRingsOn("rings", item, items);
      default:
        setSelectedUid(item.uid);
        return setDetailsRequest(action);
    }
  };
  /** Right-click or long press: the ring on an item, the map's own menu elsewhere. */
  const openMenu = (uids: string[], at: { x: number; y: number }, position: Position) => {
    if (tools.busy || tools.mode || raiseEmergency.picking || placingSelf) return;
    // A marker over an area is what was meant, as ATAK hit-tests points first.
    const under = uids.flatMap((uid) => currentItem(uid) ?? []);
    const item = under.find(isPointItem) ?? under[0];
    if (item) return openRing(item, position);
    setChooser(undefined);
    setRing(undefined);
    setMapMenu({ at, position });
  };
  /** The menu key: the ring on the selection, or the map's menu at its centre. */
  const openMenuByKey = () => {
    const item = selectedUid ? currentItem(selectedUid) : undefined;
    if (item && hasPosition(item)) return openRing(item);
    const m = mapRef.current;
    if (!m) return;
    const { lng, lat } = m.getCenter();
    openMenu([], m.project([lng, lat]), [lng, lat]);
  };

  /** A drawer asked for is shown: details covering it close. */
  const openDrawer = (id: DrawerId) => {
    setCollapsed(false);
    setSelectedUid(undefined);
    selectEvent(undefined);
    setDrawer(id);
  };
  /** Closes the drawer, handing focus back to its rail button rather than losing it to the page. */
  const closeDrawer = () => {
    if (drawer) focusRailButton(drawer);
    setDrawer(null);
  };
  const toggleDrawer = (id: DrawerId) => {
    setChatWith(undefined);
    const covered = !!(selectedUid || selectedEventId);
    if (drawer === id && !collapsed && !covered) return setDrawer(null);
    openDrawer(id);
  };

  const [markOpen, setMarkOpen] = useState(false);
  const openMark = () => {
    if (writeReason) return notifications.show({ color: "warning", message: writeReason });
    setMarkOpen(true);
  };
  const startTool = (tool: Tool) => {
    if (writeReason) return notifications.show({ color: "warning", message: writeReason });
    tools.chooseTool(drawing.tool === tool ? undefined : tool);
  };
  const chooseGraphic = (graphic: TacticalGraphic) => {
    tools.beforeDrawing();
    drawing.choose(graphic.shape === "line" ? "line" : "polygon", graphic);
    setTacticalLook({ name: nameFor(graphic.name), affiliation: "friendly", remarks: "" });
  };
  const keyActions: Record<string, () => void> = {
    itemMenu: openMenuByKey,
    commandBar: openCommandBar,
    panel: () => setCollapsed((folded) => !folded),
    shortcuts: () => setShowShortcuts((open) => !open),
    undo,
    centre: () => {
      if (selected) centreOn(selected);
      else if (selectedEvent?.locationPoint)
        flyTo([selectedEvent.locationPoint.lng, selectedEvent.locationPoint.lat]);
    },
    laser: tools.toggleLaser,
    drawingTools: tools.toggleDrawing,
    "draw.marker": () => (markOpen ? setMarkOpen(false) : openMark()),
    "draw.route": () => startTool("route"),
    "draw.polygon": () => startTool("polygon"),
    "draw.corridor": () => startTool("corridor"),
    measure: tools.toggleMeasure,
    rab: tools.toggleRab,
    lasso: tools.toggleLasso,
    mgrsGrid: () => settings.setMgrsGrid(!settings.mgrsGrid),
    tracks: () => settings.setShowAllTracks(!settings.showAllTracks),
    dim: () => settings.setBrightness(nextBrightness(settings.brightness)),
    replay: toggleReplay,
    locate,
    goTo: () => setGoToCard({}),
    redX: toggleRedX,
    ...features.drawerKeys(toggleDrawer),
  };

  useWorkspaceKeys({
    keymap: features.shownKeys(keymap),
    actions: keyActions,
    onEscape: () => {
      if (markOpen) setMarkOpen(false);
      else if (raiseEmergency.picking) raiseEmergency.stopPicking();
      else if (placingSelf) setPlacingSelf(false);
      else if (chooser) setChooser(undefined);
      else if (ring) setRing(undefined);
      else if (mapMenu) setMapMenu(undefined);
      else if (goToPin.current) clearGoToPin();
      else if (replaying) replay.stop();
      else if (tools.laser) tools.stopMode();
      else if (measure.active) measure.stop();
      else if (rab.shown) rab.close();
      else if (drawing.editing) drawing.clear();
      else if (drawing.tool && !drawing.drawn) drawing.clear();
      else if (tools.mode) tools.stopMode();
      else if (grouped.size) clearGroup();
      else if (selectedUid) setSelectedUid(undefined);
      else if (selectedEventId) selectEvent(undefined);
      else closeDrawer();
    },
  });

  const commandBar = workspaceCommands({
    drawers: features.drawers,
    shortcutOf,
    tools: features.tools,
    openDrawer: (id) => {
      setChatWith(undefined);
      openDrawer(id as DrawerId);
    },
    chooseTool: tools.chooseTool,
    drawReason: writeReason,
    measuring: measure.active,
    toggleMeasure: tools.toggleMeasure,
    rabPicking: rab.picking,
    toggleRab: tools.toggleRab,
    lassoing: tools.lassoing,
    toggleLasso: tools.toggleLasso,
    laser: tools.laser,
    toggleLaser: tools.toggleLaser,
    toggleDrawing: tools.toggleDrawing,
    undo,
    undoReason,
    replaying,
    toggleReplay,
    toggleLocate: locate,
    lockedUid: lock?.uid,
    lockOn: lockOnItem,
    lockOnSelf,
    unlock: () => unlock(false),
    placeSelf,
    openOwnPosition: () => setOwnCardOpen(true),
    bloodhound: houndOf,
    houndActive: !!hound.target || tools.pickingHoundTarget,
    toggleHound,
    showShortcuts: () => setShowShortcuts(true),
    settings,
    sources: mapSources,
    basemapId: basemap.id,
    eventLayers,
    missions: missions.missions ?? [],
    openFeed: (name) => {
      setOpenMission(name);
      openDrawer("missions");
    },
    plans: plans.plans,
    activePlanId: plans.activeId ?? undefined,
    openPlan: (id) => {
      setOpenPlan(id);
      openDrawer("plans");
    },
    items,
    currentItem,
    coordFormat: settings.coordFormat,
    units: settings.units,
    ownPosition: ownPosition.fix?.position,
    selfCallsign: callsign ?? undefined,
    pick,
    centreOn,
    goTo,
    openGoTo: () => setGoToCard({}),
    placingRedX: tools.placingRedX,
    toggleRedX,
    dropRedX: setRedX,
    centreDesignator: settings.centreDesignator ?? isMobile,
    chatWith: openChatWith,
    tracking: trackView.tracking,
    toggleTrack: trackView.toggleTrack,
    openTracks: () => trackView.open(trackView.listed[0]?.uid ?? OWN_TRACK),
    editShape: (item) =>
      editTarget(item)
        ? {
            run: () => {
              setSelectedUid(item.uid);
              editShape(item);
            },
            reason: readOnlyReason(item),
          }
        : undefined,
    map,
  });

  const drawerContent = (id: DrawerId) =>
    id === "chat" ? (
      <ChatDrawer
        messages={chatMessages}
        selfUid={sender.uid}
        contacts={chatContacts}
        sendReason={sendReason}
        team={settings.team}
        role={settings.role}
        onSend={(text, room, links) =>
          sendCot(newChatEvent(text, room, sender, undefined, undefined, links))
        }
        initialRoom={chatWith}
        items={items}
        onShowItem={isMobile ? pick : centreOn}
        onShowPosition={(position) => {
          goTo(position);
          if (isMobile) setDrawer(null);
        }}
        ownPosition={ownPosition.fix?.position}
        map={map}
        coordFormat={settings.coordFormat}
      />
    ) : id === "contacts" ? (
      <ContactsDrawer
        contacts={liveItems.filter((i) => i.team && i.uid !== sender.uid)}
        selfUid={sender.uid}
        team={settings.team}
        map={map}
        ownPosition={ownPosition.fix?.position}
        onOpen={pick}
        onCenter={centreOn}
        onChat={openChatWith}
        onChatRoom={(room) => {
          setChatWith(room);
          openDrawer("chat");
        }}
      />
    ) : id === "plans" ? (
      <PlansDrawer
        state={plans}
        draftsOf={(plan) => draftItems(plan, liveItems)}
        selectedUid={selectedUid}
        onPick={pick}
        publishReason={drawReason}
        sender={sender}
        contacts={contacts}
        clientUid={writerUid}
        // Published, the plan's corridor changes reach the feeds that hold them, as every other write does.
        // Broadcast, the plan's corridor changes reach the feeds that already hold them.
        onPublished={(events, replaces) =>
          void readdPublished(events, corridorWrites, undefined, {
            stopped: planAccountLocked,
            replaces,
            feedsUnknown: !missions.missions,
          })
        }
        open={openPlan}
        onOpen={setOpenPlan}
      />
    ) : id === "drones" ? (
      <DronesDrawer items={corridorItems} selectedUid={selectedUid} onPick={pick} />
    ) : id === "checklists" ? (
      <ChecklistsDrawer
        writer={writerUid ? sender : undefined}
        readOnlyReason={blockedReason ?? NO_CALLSIGN}
      />
    ) : id === "notifications" ? (
      <NotificationsDrawer
        subscribed={shownMissions.size > 0}
        active={!collapsed}
        callsignOf={callsignOf}
        itemOf={currentItem}
        from={ownPosition.fix?.position}
        onOpen={openNotice}
        onShow={(notice) => {
          const item = notice.uid ? currentItem(notice.uid) : undefined;
          if (item) centreOn(item);
        }}
        onOpenPlan={(id) => {
          setOpenPlan(id);
          openDrawer("plans");
        }}
        process={{
          contacts,
          missions: missions.missions ?? [],
          clientUid: writerUid,
          sender,
          readOnlyReason,
          sendReason: drawReason,
          onSubmit: submit,
        }}
      />
    ) : id === "missions" ? (
      <MissionsDrawer
        state={missions}
        shown={settings.shownMissions}
        onToggleShown={settings.toggleMission}
        open={openMission}
        onOpen={setOpenMission}
        selectedUid={selectedUid}
        onPick={pick}
        callsignOf={callsignOf}
        clientUid={writerUid}
        onlyFeed={settings.onlyFeed}
        onOnlyFeed={settings.setOnlyFeed}
      />
    ) : id === "items" ? (
      <ItemsDrawer
        items={items}
        selectedUid={selectedUid}
        onPick={pick}
        grouped={grouped}
        onToggleGrouped={tools.busy ? undefined : (item) => toggleGrouped(item.uid)}
        settings={settings}
        eventLayers={eventLayers ?? []}
        selfUid={writerUid}
        lassoing={tools.lassoing}
        onToggleLasso={tools.busy ? undefined : tools.toggleLasso}
        map={map}
        ownPosition={ownPosition.fix?.position}
        feeds={feedItemUids(missions)}
        onSelectItems={tools.busy ? undefined : tools.selectGroup}
      />
    ) : id === "layers" ? (
      <LayersDrawer
        settings={settings}
        sources={mapSources}
        map={map}
        basemap={basemap}
        eventLayers={eventLayers}
        truncated={truncatedLayers}
      />
    ) : (
      <SettingsDrawer
        settings={settings}
        clientUid={writerUid}
        page={settingsPage}
        onPage={setSettingsPage}
        hiddenActions={hiddenActions}
      >
        {import.meta.env.DEV && callsign && (
          <Button
            size="xs"
            variant="default"
            onClick={() => {
              const center = mapRef.current?.getCenter();
              if (center) void sendTestMarker([center.lng, center.lat], callsign);
            }}
          >
            Dev: broadcast test marker at map centre
          </Button>
        )}
      </SettingsDrawer>
    );

  const undoButton = (
    <UndoButton
      subject={latestStep && describeStep(latestStep)}
      destination={targetName}
      disabledReason={undoReason}
      onUndo={undo}
    />
  );

  const closeDetails = () => {
    trackView.close();
    setSelectedUid(undefined);
    selectEvent(undefined);
  };
  const eventPoint = selectedEvent?.locationPoint;
  const eventDetails = !selected && selectedEvent && (
    <EventDetails
      key={selectedEvent.eventId}
      event={selectedEvent}
      layerNames={shownLayers
        .filter((l) =>
          layerEvents.get(l.eventId)?.events.some((e) => e.eventId === selectedEvent.eventId),
        )
        .map((l) => l.definition.name)}
      coordFormat={settings.coordFormat}
      onCenter={eventPoint ? () => flyTo([eventPoint.lng, eventPoint.lat]) : undefined}
      onClose={() => selectEvent(undefined)}
    />
  );

  const details = selected && (
    <ItemDetails
      map={map}
      dem={dem}
      key={selected.uid}
      item={selected}
      coordFormat={settings.coordFormat}
      missions={missionsOf(selected.uid)}
      allMissions={missions.missions ?? []}
      clientUid={writerUid}
      readOnlyReason={readOnlyReason(selected)}
      callsign={callsign}
      contacts={contacts}
      sendReason={drawReason}
      onSubmit={submit}
      submitLabel={submitLabel}
      onEditShape={editTarget(selected) ? () => editShape(selected) : undefined}
      editShapeLoading={!drawing.ready}
      localPhotos={localDraftOf(selected.uid)?.photos}
      onKeepPhoto={(photo) => attachPhoto(selected, photo)}
      tracking={trackView.tracking(selected.uid)}
      onToggleTrack={trackView.toggleTrack && (() => trackView.toggleTrack?.(selected.uid))}
      onOpenTrack={() => trackView.open(selected.uid)}
      replayAt={replayFrame?.at}
      onOpenEvent={selectEvent}
      items={items}
      onSelectItem={setSelectedUid}
      onTag={showTagged}
      areaTool={corridorTool}
      corridorEdits={
        selected.corridor && {
          onEdit: () => setCorridorForm({ item: selected, reopen: false }),
          onReopen: () => setCorridorForm({ item: selected, reopen: true }),
          onEnd: () => void endCorridor(selected, corridorWrites),
        }
      }
      onCenter={() => centreOn(selected)}
      following={lock?.uid === selected.uid}
      onFollow={() => (lock?.uid === selected.uid ? unlock(false) : lockOnItem(selected))}
      bloodhound={houndOf(selected)}
      onRings={
        !writeReason && canHaveRings(selected)
          ? (kind) => {
              startRingsOn(kind, selected, items);
              // On a phone the details sheet would cover the card.
              if (isMobile) setSelectedUid(undefined);
            }
          : undefined
      }
      onChat={() => openChatWith(selected)}
      from={ownPosition.fix?.position}
      onClose={() => setSelectedUid(undefined)}
      onRangeBearing={
        hasPosition(selected) ? () => tools.rabFrom(endAt(anchorOf(selected), selected)) : undefined
      }
      request={detailsRequest}
      onRequestHandled={() => setDetailsRequest(undefined)}
    />
  );

  const trackDetails = trackView.openUid && (
    <TrackDetails
      key={trackView.openUid}
      view={trackView}
      uid={trackView.openUid}
      replaying={replaying}
      distanceUnit={settings.units.distance}
      onReplay={(start, end) => {
        drawing.clear();
        measure.stop();
        replay.replayRange(start, end);
        // On a phone the sheet would cover the replayed map.
        if (isMobile) closeDetails();
      }}
      onClose={trackView.close}
    />
  );
  const shownDetails = trackDetails || details || eventDetails;
  const panelList = drawer && !(drawer === "chat" && shownDetails) && drawerContent(drawer);

  return (
    <div
      className="tak-workspace"
      data-mobile={isMobile || undefined}
      data-connection={status.connection}
    >
      <NoticeSources
        invitations={missions.invitations.filter((name) => !shownMissions.has(name))}
        onOpenUpdates={() => openDrawer("notifications")}
      />
      <WorkspaceRail
        ids={drawerIds}
        onMoreSettings={
          isMobile
            ? () => {
                setSettingsPage(undefined);
                openDrawer("settings");
              }
            : undefined
        }
        onGuide={isMobile ? undefined : () => openGuide("map")}
        open={!isMobile && collapsed ? null : drawer}
        onToggle={toggleDrawer}
        badges={badges}
        shortcutOf={shortcutOf}
      />

      {!isMobile && (drawer || shownDetails) && (
        <SidePanel
          hidden={collapsed}
          title={drawer ? panelTitle(drawer) : ""}
          onClose={closeDrawer}
          onBack={closeDetails}
          list={panelList}
          details={shownDetails}
        />
      )}

      <div className="tak-main">
        <MapCanvas
          key={canvasKey}
          cursor={cursor}
          preview={{ sketch: drawing.sketch, build: previewOf }}
          items={[
            ...(status.connection === "down" && !replaying
              ? withAges(drawnItems, now)
              : drawnItems
            ).filter((i) => i.uid !== drawing.editing?.uid && i.uid !== ringsEditedUid),
            ...(hound.waypoint ? [hound.waypoint] : []),
          ]}
          tracks={trackView.features}
          hidden={hidden}
          basemap={basemap}
          overlays={drawnOverlays(settings.overlays, mapSources, basemap)}
          brightness={settings.brightness}
          mgrsGrid={settings.mgrsGrid}
          selectedUids={[
            ...new Set([selectedUid, ringUid].filter((u) => u !== undefined)),
            ...grouped,
          ]}
          onPick={({ uids, eventIds, at, position, shift }) => {
            if (raiseEmergency.picking) return;
            if (placingSelf) {
              setPlacingSelf(false);
              return ownPosition.placeManually(position);
            }
            if (tools.pickingHoundTarget) {
              tools.stopMode();
              const target = uids.map(currentItem).find((i) => i && houndOf(i));
              return target ? hound.houndItem(target.uid) : hound.houndPoint(position);
            }
            if (tools.placingRedX) {
              tools.stopMode();
              return setRedX(position);
            }
            if (tools.movingGroup) return moveGroupTo(position);
            if (tools.busy) return;
            if (shift) {
              if (uids[0]) toggleGrouped(uids[0]);
              return;
            }
            clearGroup();
            setChooser(uids.length > 1 ? { uids, at, position } : undefined);
            const item = uids.length === 1 && uids[0] ? currentItem(uids[0]) : undefined;
            if (item) return openRing(item, position);
            if (uids.length) return;
            if (eventIds[0]) return selectEvent(eventIds[0]);
            setSelectedUid(undefined);
            selectEvent(undefined);
          }}
          onMenu={({ uids, at, position }) => openMenu(uids, at, position)}
          onBoxSelect={!tools.busy && !tools.movingGroup ? addToGroup : undefined}
          onLasso={tools.lassoing && !tools.busy ? addToGroup : undefined}
          laser={tools.laser}
          onReady={(ready) => {
            const previous = mapRef.current;
            if (!ready && previous) {
              resumeCamera.current = {
                ...cameraView(previous),
                pitch: previous.getPitch(),
                threeD: previous.getMaxPitch() > 0,
              };
            }
            if (ready && resumeCamera.current) {
              const { threeD, ...camera } = resumeCamera.current;
              setCameraMode(ready, threeD);
              ready.jumpTo(camera);
            }
            mapRef.current = ready;
            setMap(ready);
          }}
          view={view}
          // An "Open in Map" link moves this map like any other visit would.
          rememberView
          replayAt={replayFrame?.at}
          events={eventFeatures}
          selectedEventId={selectedEventId}
        />
        <EventLayerFeeds
          layers={shownLayers}
          replayWindowMs={replay.windowMs ?? 0}
          onEvents={onLayerEvents}
        />
        {map && redX && (
          <RedX
            key={redX.join()}
            map={map}
            at={redX}
            label={redXLabel(redX, ownPosition.fix?.position, settings.coordFormat, settings.units)}
            coordinates={formatCoord(redX, settings.coordFormat)}
            onMark={() => markAt(redX)}
            onRangeBearing={() => tools.rabFrom({ at: redX })}
            onBloodhound={() => houndTo(redX)}
            onAdjust={() => setGoToCard({ initial: redX })}
            onRemove={() => setRedX(undefined)}
          />
        )}
        {map && (settings.centreDesignator ?? isMobile) && (
          <CentreDesignator map={map} coordFormat={settings.coordFormat} />
        )}
        {map && settings.offscreenIndicators && !replaying && (
          <OffscreenIndicators
            map={map}
            items={liveItems}
            team={settings.team}
            selfUid={sender.uid}
            houndUid={hound.item?.uid}
            ownPosition={ownPosition.fix?.position}
            distanceUnit={settings.units.distance}
            now={now}
            onShow={centreOn}
          />
        )}
        <MapButtons map={map} locating={ownPosition.locating} onLocate={locate} />
        <AreaSelection
          terrain={dem && demMap(dem)}
          map={map}
          sources={mapSources}
          basemap={basemap}
          onOpen={() => isMobile && setDrawer(null)}
        />
        {ownCardOpen && (
          <OwnPositionPanel
            settings={settings}
            callsign={callsign}
            shareReason={shareReason}
            error={ownPosition.error}
            gpsFix={ownPosition.gpsFix}
            manualFix={ownPosition.manualFix}
            lastFixAt={ownPosition.lastFixAt}
            coordFormat={settings.coordFormat}
            onPlace={placeSelf}
            onUseGps={ownPosition.retryGps}
            onCentre={() => ownPosition.fix && flyTo(ownPosition.fix.position)}
            onClose={() => setOwnCardOpen(false)}
          />
        )}
        <EmergencyCorner
          // SOS is the one action replay keeps: it goes back to live first.
          raise={
            replaying
              ? {
                  ...raiseEmergency,
                  choose: () => {
                    replay.stop();
                    raiseEmergency.choose();
                  },
                }
              : raiseEmergency
          }
          own={liveItems.find((i) => i.uid === ownEmergency)}
          reason={sendReason}
          coordFormat={settings.coordFormat}
        />
        <ShortcutsDialog
          opened={showShortcuts}
          hiddenActions={hiddenActions}
          onClose={() => setShowShortcuts(false)}
          onEdit={() => {
            setShowShortcuts(false);
            setSettingsPage("shortcuts");
            openDrawer("settings");
          }}
        />
        <div className="tak-overlay">
          {/* Search and draw together: the tools open right under the button that opens them. */}
          <MapChrome
            search={<CommandBar {...commandBar} shortcut={shortcutOf("commandBar")} />}
            mark={
              !replaying && (
                <MarkButton
                  opened={markOpen}
                  onChange={(open) => (open ? openMark() : setMarkOpen(false))}
                  value={drawing.tool === "marker" ? drawing.mark : undefined}
                  onPick={(mark) => {
                    tools.beforeDrawing();
                    drawing.choose("marker", undefined, mark);
                  }}
                  markKey={shortcutOf("draw.marker")}
                  compact={isMobile}
                />
              )
            }
            draw={
              !replaying && (
                <DrawMenu
                  opened={tools.menuOpen}
                  onChange={tools.setMenuOpen}
                  active={tools.toolbarShown || rab.shown}
                  disabledReason={writeReason}
                  droneTools={corridorTool}
                  onChoose={startTool}
                  onChooseGraphic={chooseGraphic}
                  onMeasure={tools.toggleMeasure}
                  onRab={tools.toggleRab}
                  onLasso={tools.toggleLasso}
                  onLaser={tools.toggleLaser}
                  mapImage={commandBar.byId("action:map-image")}
                  undo={{ run: undo, reason: undoReason }}
                  shortcut={shortcutOf("drawingTools")}
                  compact={isMobile}
                />
              )
            }
            plans={plans.plans}
            activePlan={activePlan}
            onManagePlans={() => openDrawer("plans")}
            compact={isMobile}
          />
          {placingSelf ? (
            <Group className="tak-map-prompt" gap="xs" wrap="nowrap">
              <IconMapPin size={14} color="var(--mantine-color-accent-4)" />
              <Text fz="sm" role="status">
                {isMobile ? "Tap" : "Click"} the map to set your position
              </Text>
              <Button size="compact-sm" variant="default" onClick={() => setPlacingSelf(false)}>
                Cancel
              </Button>
            </Group>
          ) : tools.pickingHoundTarget ? (
            <Group className="tak-map-prompt" gap="xs" wrap="nowrap">
              <IconRoute size={14} color="var(--mantine-color-accent-4)" />
              <Text fz="sm" role="status">
                {isMobile ? "Tap" : "Click"} an item or the map to set the Bloodhound target
              </Text>
              <Button size="compact-sm" variant="default" onClick={tools.stopMode}>
                Cancel
              </Button>
            </Group>
          ) : tools.placingRedX ? (
            <Group className="tak-map-prompt" gap="xs" wrap="nowrap">
              <IconX size={14} color="var(--mantine-color-danger-5)" />
              <Text fz="sm" role="status">
                {isMobile ? "Tap" : "Click"} the map to drop the Red X
              </Text>
              <Button size="compact-sm" variant="default" onClick={tools.stopMode}>
                Cancel
              </Button>
            </Group>
          ) : (
            (lock ?? relock) && (
              <LockChip
                name={(lock ?? relock)?.name ?? ""}
                locked={!!lock}
                onUnlock={() => unlock(false)}
                onRelock={() => relock && lockOn(relock)}
                onDismiss={() => setRelock(undefined)}
              />
            )
          )}
          {settings.onlyFeed && (
            <OnlyFeedChip name={settings.onlyFeed} onShowAll={() => settings.setOnlyFeed(null)} />
          )}
          {rab.shown && (
            <RabCard
              rab={rab}
              positionOf={rabPositionOf}
              name={nameFor("R&B")}
              keepReason={writeReason}
              onKeep={submit}
              contacts={contacts}
              sendReason={sendReason}
              hound={hound}
              selfUid={sender.uid}
              isMobile={isMobile}
              northRef={settings.northRef}
            />
          )}
          {goToCard && (
            <GoToCard
              initial={goToCard.initial}
              near={() => {
                const centre = mapRef.current?.getCenter();
                return centre && [centre.lng, centre.lat];
              }}
              coordFormat={settings.coordFormat}
              onGo={goTo}
              onMark={markAt}
              onRedX={setRedX}
              onClose={() => setGoToCard(undefined)}
            />
          )}
          {hound.target && (
            <BloodhoundChip
              hound={hound}
              coordFormat={settings.coordFormat}
              hasPosition={!!ownPosition.fix}
            />
          )}
          <div className="tak-banners">
            <EmergencyBanner
              items={liveItems}
              map={map}
              onCenter={pick}
              onMessage={(uid, name) => {
                setChatWith(directRoom(uid, name));
                openDrawer("chat");
              }}
              ownUid={ownEmergency}
              ownPosition={(ownPosition.fix ?? raiseEmergency.last?.fix)?.position}
            />
            <PickEmergencyBanner raise={raiseEmergency} />
            <GeofenceBanner
              alerts={fenceAlerts.alerts}
              unwatched={fenceAlerts.unwatched}
              items={liveItems}
              isDismissed={fenceAlerts.isDismissed}
              onShow={(uid) => {
                const item = currentItem(uid);
                if (item) pick(item);
              }}
              onDismiss={fenceAlerts.dismiss}
              onDismissReceived={fenceAlerts.dismissReceived}
              onSend={(alert) => {
                // Not shown locally: it would come back as a received alert about our own crossing.
                const sent = sendCot(breachEvent(alert, sender), { local: false });
                notifications.show(
                  sent
                    ? { color: "success", message: "Breach alert sent to TAK" }
                    : { color: "danger", message: "Not connected to TAK" },
                );
                if (sent) fenceAlerts.dismiss(alert.id);
              }}
              sendReason={blockedReason ?? sendReason}
            />
            {replaying && <ReplayBanner replay={replay} />}
            <ConnectionBanner status={status} />
            {staleLayers && <StaleLayersBanner />}
          </div>
          <VideoDock
            items={liveItems}
            contacts={contacts}
            sender={sender}
            sendReason={sendReason}
            submitReason={writeReason}
            onSubmit={submit}
            onShowItem={pick}
            coordFormat={settings.coordFormat}
            map={map}
            isMobile={isMobile}
          />
          {tools.toolbarShown && (
            <DrawToolbar
              tool={drawing.tool}
              graphic={drawing.graphic}
              onStop={tools.stopTool}
              editing={
                drawing.editing && {
                  name: labelOf(drawing.editing),
                  saveLabel: submitLabel,
                  onCancel: drawing.clear,
                  onRotate: drawing.rotate,
                  onSave: () => saveEdit(),
                  notice: areaMoved && (
                    <AreaConflict
                      by={areaMoved.corridor?.by ?? "someone else"}
                      onLoad={() => editShape(areaMoved)}
                      onKeep={() => saveEdit(true)}
                    />
                  ),
                }
              }
              selection={
                groupItems.length > 0 ? (
                  <SelectionPanel
                    items={groupItems}
                    movable={movableItems.length}
                    deletable={deletableItems.length}
                    areas={areas}
                    moving={tools.movingGroup}
                    onMove={tools.startMove}
                    onCancelMove={tools.stopMode}
                    onDelete={() => {
                      void submitAll(deletableItems.map((item) => deleteEvent(item)));
                      clearGroup();
                    }}
                    onClear={clearGroup}
                    onTag={(tag) => submitAll(tagEvents(deletableItems, tag))}
                    planName={targetName}
                    contacts={contacts}
                    sendReason={drawReason}
                    allMissions={missions.missions ?? []}
                    clientUid={writerUid}
                  >
                    {undoButton}
                  </SelectionPanel>
                ) : undefined
              }
              measuring={measure.active}
              lassoing={tools.lassoing}
              laser={tools.laser}
            >
              <MeasurePanel
                map={map}
                dem={dem}
                points={measure.points}
                closed={measure.closed}
                onClosedChange={measure.setClosed}
                cursor={cursor}
                onClear={measure.clear}
                onRab={() => {
                  const [from, to] = measure.points;
                  measure.stop();
                  if (from && to) rab.open({ from: { at: from }, to: { at: to } });
                }}
              />
            </DrawToolbar>
          )}
        </div>
        {map && drawing.tool && !drawing.drawn && (
          <DrawReadout
            map={map}
            tool={drawing.tool}
            sketch={drawing.sketch}
            onUndoPoint={drawing.undoPoint}
            onFinish={drawing.finish}
            compact={isMobile}
          />
        )}
        {replaying && <ReplayBar replay={replay} marks={replayMarks(layerEvents, chatMessages)} />}
        {chooser && (
          <PickChooser
            items={chooser.uids.flatMap((uid) => items.find((i) => i.uid === uid) ?? [])}
            at={chooser.at}
            onPick={(item) => openRing(item, chooser.position)}
            onClose={() => setChooser(undefined)}
          />
        )}
        {map && ringItem && ringAnchor && hasPosition(ringItem) && (
          <ActionRing
            key={ringItem.uid}
            map={map}
            item={ringItem}
            anchor={ringAnchor}
            slots={ringActions(
              ringItem,
              itemActions(ringItem, {
                readOnlyReason: readOnlyReason(ringItem),
                callsign,
                clientUid: writerUid,
                missionCount: missions.missions?.length ?? 0,
                areaTool: corridorTool,
              }),
              actionExtra(ringItem),
            )}
            following={lock?.uid === ringItem.uid}
            houndActive={!!houndOf(ringItem)?.active}
            tracking={trackView.tracking(ringItem.uid)}
            onRun={(action) => runRing(ringItem, ringAnchor, action)}
            onClose={() => setRing(undefined)}
            from={ownPosition.fix?.position}
            units={settings.units}
            touch={isMobile}
          />
        )}
        {map && mapMenu && (
          <MapMenu
            {...mapMenu}
            coordFormat={settings.coordFormat}
            onMark={() => markAt(mapMenu.position)}
            markReason={writeReason}
            onMeasure={() => tools.measureFrom(mapMenu.position)}
            onBloodhound={() => {
              if (needsPosition()) return;
              tools.stopMode();
              hound.houndPoint(mapMenu.position);
            }}
            onSaveView={() => {
              const name = nextViewName(settings.savedViews);
              settings.setSavedViews([
                ...settings.savedViews,
                viewOf(map, name, basemap.id, settings.terrain),
              ]);
              notifications.show({ color: "success", message: `Saved as ${name}` });
            }}
            onClose={() => setMapMenu(undefined)}
          />
        )}
      </div>

      {isMobile && (
        <Drawer
          opened={drawer !== null || !!shownDetails}
          onClose={() => {
            setDrawer(null);
            closeDetails();
          }}
          position="bottom"
          size={drawer ? "70%" : "60%"}
          // The panel shows the title; Mantine's stays, hidden, to name the dialog.
          title={drawer ? panelTitle(drawer) : "Details"}
          styles={{ header: { display: "none" }, body: { height: "100%", padding: 0 } }}
        >
          <SidePanel
            sheet
            title={drawer ? panelTitle(drawer) : ""}
            onClose={() => setDrawer(null)}
            onBack={closeDetails}
            list={panelList}
            details={shownDetails}
          />
        </Drawer>
      )}

      {drawingDialog}
      {corridorForm && (
        <CorridorForm
          {...corridors}
          subject={corridorForm}
          onClose={() => setCorridorForm(undefined)}
        />
      )}
      <StatusBar
        elevationMap={map}
        dem={dem}
        cursor={cursor}
        status={status}
        callsign={callsign}
        coordFormat={settings.coordFormat}
        itemCount={items.length}
        planName={activePlan?.name}
        sharing={sharingState}
        accuracy={ownPosition.gpsFix?.accuracy}
        manualAt={ownPosition.manualFix?.time}
        shareReason={shareReason}
        onOpenSharing={() => setOwnCardOpen(true)}
        onSetPosition={placeSelf}
        brightness={settings.brightness}
        onBrightness={settings.setBrightness}
        brightnessKey={shortcutOf("dim")}
        replayAt={replayFrame?.at}
      />
      <TouchDensity density={settings.density} />
    </div>
  );
};
