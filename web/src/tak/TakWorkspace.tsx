import "./tak.css";
import { Button, Drawer, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPencil } from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { useStoredSetting } from "../stored-setting.ts";
import { useIsMobile } from "../viewport.ts";
import { type ChatRoom, directRoom, isUnread, newChatEvent, READ_AT_KEY } from "./chat/chat.ts";
import { ChatDrawer } from "./chat/ChatDrawer.tsx";
import { useChatMessages } from "./chat/store.ts";
import { NO_CALLSIGN } from "./checklists/ChecklistDetail.tsx";
import { ChecklistsDrawer } from "./checklists/ChecklistsDrawer.tsx";
import { CommandBar, openCommandBar } from "./commands/CommandBar.tsx";
import { ContactsDrawer } from "./contacts/ContactsDrawer.tsx";
import { type Position, type TakItem, toChange } from "./core/cot.ts";
import { deleteEvent } from "./core/cot-edit.ts";
import { noCallsign } from "./core/identity.ts";
import { labelOf } from "./core/items.ts";
import { holdPositionSharing } from "./core/presence.ts";
import { loadTrack, sendCot } from "./core/session.ts";
import { trackFeatures } from "./core/tracks.ts";
import type { MapView } from "./core/view-param.ts";
import { DrawToolbar, UndoButton } from "./drawing/DrawToolbar.tsx";
import { editGeometryEvent, editTarget } from "./drawing/edit-geometry.ts";
import { MeasurePanel } from "./drawing/MeasurePanel.tsx";
import { centreOfItems, movedEvent, offsetBetween } from "./drawing/move-items.ts";
import { newRangeBearingEvent } from "./drawing/new-items.ts";
import { SelectionPanel } from "./drawing/SelectionPanel.tsx";
import { type Drawn, type Tool, useDrawing } from "./drawing/useDrawing.ts";
import { useDrawingWorkflow } from "./drawing/useDrawingWorkflow.tsx";
import { useMeasure } from "./drawing/useMeasure.ts";
import { EmergencyBanner } from "./emergency/EmergencyBanner.tsx";
import { EventDetails } from "./event-layers/EventDetails.tsx";
import { EventLayerFeeds } from "./event-layers/EventLayerFeeds.tsx";
import { breachEvent } from "./geofence/geofence.ts";
import { GeofenceBanner } from "./geofence/GeofenceBanner.tsx";
import { useGeofenceAlerts } from "./geofence/useGeofenceAlerts.ts";
import { InboxSection } from "./inbox/InboxSection.tsx";
import { useInbox } from "./inbox/store.ts";
import { ItemDetails } from "./items/ItemDetails.tsx";
import { ItemsDrawer } from "./items/ItemsDrawer.tsx";
import { useKeymap } from "./keys/useKeymap.ts";
import { LayersDrawer } from "./layers/LayersDrawer.tsx";
import { DEFAULT_BASEMAP, type MapSource } from "./map/basemaps.ts";
import { useGoToPin } from "./map/go-to-pin.ts";
import { MapCanvas } from "./map/MapCanvas.tsx";
import { PickChooser } from "./map/PickChooser.tsx";
import { StatusBar } from "./map/StatusBar.tsx";
import { AddToMissionButton } from "./missions/AddToMission.tsx";
import { MissionsDrawer } from "./missions/MissionsDrawer.tsx";
import { feedItemUids } from "./missions/store.ts";
import { draftItems } from "./picture.ts";
import { usePlans } from "./plans/plans.ts";
import { PlansDrawer } from "./plans/PlansDrawer.tsx";
import { OwnPositionPanel } from "./position/OwnPositionPanel.tsx";
import { useOwnPosition } from "./position/useOwnPosition.ts";
import { ReplayBanner, ReplayBar } from "./replay/ReplayBar.tsx";
import { DEFAULT_REPLAY_WINDOW_MS, useReplay } from "./replay/useReplay.ts";
import { useMapSettings } from "./settings.ts";
import { DETAILS_WIDTH, DRAWER_WIDTH, Panel, ResizeHandle } from "./ui/panel.tsx";
import { recipientGroups } from "./ui/SendTo.tsx";
import type { Selection } from "./use-selection.ts";
import { useTakMap } from "./use-tak-map.ts";
import { sendTestMarker } from "./workspace/dev-test-write.ts";
import { ConnectionBanner, MapButtons } from "./workspace/MapButtons.tsx";
import { SettingsDrawer, type SettingsPage } from "./workspace/SettingsDrawer.tsx";
import { ShortcutsDialog } from "./workspace/ShortcutsDialog.tsx";
import { describeStep } from "./workspace/undo.ts";
import { useMapTools } from "./workspace/use-map-tools.ts";
import { useTakWrites } from "./workspace/use-tak-writes.ts";
import { useWorkspaceKeys } from "./workspace/use-workspace-keys.ts";
import { workspaceCommands } from "./workspace/workspace-commands.tsx";
import {
  DRAWER_IDS,
  type DrawerId,
  DRAWERS,
  focusRailButton,
  WorkspaceRail,
} from "./workspace/WorkspaceRail.tsx";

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
export const TakWorkspace = ({ view, selection, onSelect }: Props) => {
  const settings = useMapSettings();
  const shownMissions = new Set(settings.shownMissions);
  const [trackedUids, setTrackedUids] = useState<ReadonlySet<string>>(new Set());
  const isMobile = useIsMobile();
  const [drawer, setDrawer] = useState<DrawerId | null>(isMobile ? null : "items");
  const [drawerWidth, setDrawerWidth] = useStoredSetting({
    key: "battlelog.tak.drawerWidth",
    defaultValue: DRAWER_WIDTH,
  });
  const [detailsWidth, setDetailsWidth] = useStoredSetting({
    key: "battlelog.tak.detailsWidth",
    defaultValue: DETAILS_WIDTH,
  });
  const [chooser, setChooser] = useState<{ uids: string[]; at: { x: number; y: number } }>();
  const [openMission, setOpenMission] = useState<string>();
  const [openPlan, setOpenPlan] = useState<string>();
  const [settingsPage, setSettingsPage] = useState<SettingsPage>();
  const browsedMission = drawer === "missions" ? openMission : undefined;
  const plans = usePlans();
  const activePlan = plans.plans.find((p) => p.id === plans.activeId);
  const replay = useReplay();
  const replaying = replay.windowMs !== undefined;
  const replayFrame = replaying ? replay.frame : undefined;
  // Until the active plan is read, a change would go to TAK instead of into the plan.
  const planReason =
    plans.activeId && !activePlan
      ? plans.status === "failed"
        ? "The active plan couldn't be read from this browser: reload, or switch to Live in Plans"
        : "Opening the active plan…"
      : undefined;
  const blockedReason = replaying ? "Replaying history: go back to live to change TAK" : planReason;
  const {
    status,
    callsign,
    sender,
    liveItems,
    tracks,
    sources: mapSources,
    sourceById,
    missions,
    selectedUid,
    selectedEventId,
    selectUid: setSelectedUid,
    selectEvent,
    eventLayers,
    shownLayers,
    layerEvents,
    onLayerEvents,
    eventFeatures,
    selectedEvent,
    truncatedLayers,
    items,
    missionItem,
    currentItem,
    mapRef,
    map,
    setMap,
    cursor,
    flyTo,
    centreOn,
  } = useTakMap({
    settings,
    shownMissions,
    browsedMissions: browsedMission ? [browsedMission] : [],
    selection,
    onSelect,
    shownLayerIds: settings.shownEventLayers,
    replay: replaying ? { frame: replayFrame } : undefined,
    activePlan,
  });
  const basemap = sourceById(settings.basemap) ?? (sourceById(DEFAULT_BASEMAP) as MapSource);
  const overlaySource = sourceById(settings.overlay);
  const hidden = settings.hidden;
  const { submitAll, submit, readOnlyReason, canChange, latestStep, undoReason, undo } =
    useTakWrites({
      activePlan,
      plans: plans.plans,
      missionItem,
      blockedReason,
      callsign,
      connection: status.connection,
    });
  const submitLabel = activePlan ? `Add to ${activePlan.name}` : "Save to TAK";
  const drawing = useDrawing(map);
  const measure = useMeasure(map, cursor);
  const selected = selectedUid ? currentItem(selectedUid) : undefined;
  const { keymap, shortcutOf } = useKeymap();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const contacts = recipientGroups(
    liveItems.filter((i) => i.team && i.callsign && i.callsign !== callsign),
  );
  const sendReason = !callsign
    ? noCallsign("draw on TAK")
    : status.connection !== "live"
      ? "Not connected to TAK"
      : undefined;
  const drawReason = blockedReason ?? sendReason;
  const fenceAlerts = useGeofenceAlerts(liveItems, callsign);
  // Mission, plan and group controls write to TAK directly: none of them while replaying.
  const writerUid = callsign && !replaying ? sender.uid : undefined;
  const chatMessages = useChatMessages();
  const [chatReadAt] = useStoredSetting<Record<string, number>>({
    key: READ_AT_KEY,
    defaultValue: {},
  });
  const unreadChats =
    drawer === "chat" ? 0 : chatMessages.filter((m) => isUnread(m, chatReadAt, sender.uid)).length;
  const [chatWith, setChatWith] = useState<ChatRoom>();
  const sharing = settings.sharePosition && !!callsign;
  useEffect(() => (sharing ? holdPositionSharing() : undefined), [sharing]);
  const ownPosition = useOwnPosition(
    map,
    settings.sharePosition && callsign
      ? { ...sender, team: settings.team, role: settings.role }
      : undefined,
  );
  const receivedPackages = useInbox().length;
  const badges: Partial<Record<DrawerId, number>> = {
    chat: unreadChats,
    plans: receivedPackages,
  };
  const chatContacts = liveItems
    .flatMap((i) =>
      i.team && i.callsign && i.callsign !== callsign
        ? [{ uid: i.uid, callsign: i.callsign, team: i.team }]
        : [],
    )
    .sort((a, b) => a.callsign.localeCompare(b.callsign));
  const nameFor = (label: string) =>
    `${label} ${liveItems.filter((i) => i.callsign?.startsWith(`${label} `)).length + 1}`;
  const {
    previewOf: drawingPreview,
    dialog: drawingDialog,
    setTacticalLook,
    setRingsLook,
  } = useDrawingWorkflow({ drawing, sender, nameFor, submit, submitLabel });
  const tools = useMapTools({
    drawing,
    measure,
    nameFor,
    setRingsLook,
    selectedUid,
    setSelectedUid,
  });
  const { grouped, toggleGrouped, addToGroup, clearGroup, setDrawOpen } = tools;
  const groupItems = items.filter((i) => grouped.has(i.uid));
  const movableItems = groupItems.filter((i) => canChange(i) && editTarget(i));
  const deletableItems = groupItems.filter(canChange);
  // Plan drafts exist only in this browser; TAK has nothing to file for them.
  const feedableItems = groupItems.filter((i) => !i.draft);
  const allMissions = missions.missions ?? [];
  const moveGroupTo = (target: Position) => {
    const by = offsetBetween(centreOfItems(movableItems), target);
    submitAll(movableItems.map((item) => movedEvent(item, by)));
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

  const { goTo, clear: clearGoToPin, pinned } = useGoToPin(mapRef);

  const pick = (item: TakItem) => {
    clearGroup();
    setSelectedUid(item.uid);
    centreOn(item);
    if (isMobile) setDrawer(null);
  };

  const toggleTrack = (uid: string) => {
    const next = new Set(trackedUids);
    if (next.delete(uid)) return setTrackedUids(next);
    setTrackedUids(next.add(uid));
    void loadTrack(uid);
  };

  const toggleReplay = () => {
    if (replaying) return replay.stop();
    drawing.clear();
    measure.stop();
    replay.setWindowMs(DEFAULT_REPLAY_WINDOW_MS);
  };
  const openChatWith = (item: TakItem) => {
    setChatWith(directRoom(item.uid, item.callsign ?? item.uid));
    setDrawer("chat");
  };
  const editShape = (item: TakItem) => {
    if (tools.laser) tools.stopMode();
    // The details sheet would cover the map being edited.
    if (drawing.edit(item) && isMobile) setSelectedUid(undefined);
  };

  /** Closes the drawer, handing focus back to its rail button rather than losing it to the page. */
  const closeDrawer = () => {
    if (drawer) focusRailButton(drawer);
    setDrawer(null);
  };
  const toggleDrawer = (id: DrawerId) => {
    setChatWith(undefined);
    setDrawer((open) => (open === id ? null : id));
  };

  const startTool = (tool: Tool) => {
    const reason = activePlan ? blockedReason : drawReason;
    if (reason) return notifications.show({ color: "warning", message: reason });
    setDrawOpen(true);
    tools.chooseTool(drawing.tool === tool ? undefined : tool);
  };
  const keyActions: Record<string, () => void> = {
    commandBar: openCommandBar,
    shortcuts: () => setShowShortcuts((open) => !open),
    undo: () => {
      setDrawOpen(true);
      undo();
    },
    centre: () => {
      if (selected) centreOn(selected);
      else if (selectedEvent?.locationPoint)
        flyTo([selectedEvent.locationPoint.lng, selectedEvent.locationPoint.lat]);
    },
    laser: tools.toggleLaser,
    drawingTools: tools.toggleDrawing,
    "draw.marker": () => startTool("marker"),
    "draw.route": () => startTool("route"),
    "draw.polygon": () => startTool("polygon"),
    measure: () => {
      setDrawOpen(true);
      tools.toggleMeasure();
    },
    lasso: () => {
      setDrawOpen(true);
      tools.toggleLasso();
    },
    mgrsGrid: () => settings.setMgrsGrid(!settings.mgrsGrid),
    tracks: () => settings.setShowAllTracks(!settings.showAllTracks),
    dim: () => settings.setDim(!settings.dim),
    replay: toggleReplay,
    locate: ownPosition.toggleLocate,
    ...Object.fromEntries(DRAWER_IDS.map((id) => [`drawer.${id}`, () => toggleDrawer(id)])),
  };

  useWorkspaceKeys({
    keymap,
    actions: keyActions,
    onEscape: () => {
      if (chooser) setChooser(undefined);
      else if (pinned()) clearGoToPin();
      else if (tools.laser) tools.stopMode();
      else if (measure.active) measure.stop();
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
    drawers: DRAWER_IDS.map((id) => ({ id, ...DRAWERS[id] })),
    shortcutOf,
    openDrawer: (id) => {
      setChatWith(undefined);
      setDrawer(id as DrawerId);
    },
    chooseTool: (tool) => {
      setDrawOpen(true);
      tools.chooseTool(tool);
    },
    drawReason: activePlan ? blockedReason : drawReason,
    measuring: measure.active,
    toggleMeasure: tools.toggleMeasure,
    lassoing: tools.lassoing,
    toggleLasso: tools.toggleLasso,
    laser: tools.laser,
    toggleLaser: tools.toggleLaser,
    toggleDrawing: tools.toggleDrawing,
    undo: () => {
      setDrawOpen(true);
      undo();
    },
    undoReason,
    replaying,
    toggleReplay,
    toggleLocate: ownPosition.toggleLocate,
    showShortcuts: () => setShowShortcuts(true),
    settings,
    sources: mapSources,
    basemapId: basemap.id,
    eventLayers,
    missions: missions.missions ?? [],
    openFeed: (name) => {
      setOpenMission(name);
      setDrawer("missions");
    },
    plans: plans.plans,
    activePlanId: plans.activeId ?? undefined,
    openPlan: (id) => {
      setOpenPlan(id);
      setDrawer("plans");
    },
    items,
    currentItem,
    coordFormat: settings.coordFormat,
    ownPosition: ownPosition.fix?.position,
    selfCallsign: callsign ?? undefined,
    pick,
    centreOn,
    goTo,
    chatWith: openChatWith,
    tracking: (uid) => settings.showAllTracks || trackedUids.has(uid),
    toggleTrack: settings.showAllTracks ? undefined : toggleTrack,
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
  });

  // Every drawer must have its content here: a new DrawerId without an entry fails to compile.
  const drawerContent: Record<DrawerId, () => ReactNode> = {
    chat: () => (
      <ChatDrawer
        messages={chatMessages}
        selfUid={sender.uid}
        contacts={chatContacts}
        sendReason={sendReason}
        team={settings.team}
        onSend={(text, room) => sendCot(newChatEvent(text, room, sender))}
        initialRoom={chatWith}
      />
    ),
    contacts: () => (
      <ContactsDrawer
        contacts={liveItems.filter((i) => i.team && i.uid !== sender.uid)}
        selfUid={sender.uid}
        map={map}
        ownPosition={ownPosition.fix?.position}
        onCenter={pick}
        onChat={openChatWith}
      >
        <OwnPositionPanel
          settings={settings}
          shareReason={callsign ? undefined : noCallsign("share")}
          error={ownPosition.error}
        />
      </ContactsDrawer>
    ),
    plans: () => (
      <PlansDrawer
        state={plans}
        draftsOf={(plan) => draftItems(plan, liveItems, { missionItem })}
        selectedUid={selectedUid}
        onPick={pick}
        publishReason={drawReason}
        sender={sender}
        contacts={contacts}
        missions={missions.missions ?? []}
        clientUid={writerUid}
        open={openPlan}
        onOpen={setOpenPlan}
        inbox={<InboxSection onOpenPlan={setOpenPlan} clientUid={writerUid} />}
      />
    ),
    checklists: () => (
      <ChecklistsDrawer
        writer={writerUid ? sender : undefined}
        readOnlyReason={blockedReason ?? NO_CALLSIGN}
      />
    ),
    missions: () => (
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
      />
    ),
    items: () => (
      <ItemsDrawer
        items={items}
        selectedUid={selectedUid}
        onPick={pick}
        grouped={grouped}
        onToggleGrouped={tools.busy ? undefined : (item) => toggleGrouped(item.uid)}
        hidden={settings.hidden}
        onToggleGroup={settings.toggleGroup}
        map={map}
        ownPosition={ownPosition.fix?.position}
        feeds={feedItemUids(missions)}
      />
    ),
    layers: () => (
      <LayersDrawer
        settings={settings}
        sources={mapSources}
        map={map}
        basemap={basemap}
        eventLayers={eventLayers}
        truncated={truncatedLayers}
      />
    ),
    settings: () => (
      <SettingsDrawer
        settings={settings}
        clientUid={writerUid}
        page={settingsPage}
        onPage={setSettingsPage}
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
            Dev: send test marker at map centre
          </Button>
        )}
      </SettingsDrawer>
    ),
  };

  const undoButton = (
    <UndoButton
      subject={latestStep && describeStep(latestStep)}
      destination={activePlan ? `plan ${activePlan.name}` : "TAK"}
      disabledReason={undoReason}
      onUndo={undo}
    />
  );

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
      planActive={!!activePlan}
      tracking={settings.showAllTracks || trackedUids.has(selected.uid)}
      onToggleTrack={settings.showAllTracks ? undefined : () => toggleTrack(selected.uid)}
      replayAt={replayFrame?.at}
      onOpenEvent={selectEvent}
      items={items}
      onSelectItem={setSelectedUid}
      onCenter={() => centreOn(selected)}
      onClose={() => setSelectedUid(undefined)}
    />
  );

  return (
    <div className="tak-workspace" data-mobile={isMobile || undefined}>
      <WorkspaceRail
        open={drawer}
        onToggle={toggleDrawer}
        badges={badges}
        shortcutOf={shortcutOf}
      />

      {!isMobile && drawer && (
        <aside
          className="tak-drawer"
          aria-label={DRAWERS[drawer].label}
          style={{ "--tak-panel-width": `${drawerWidth}px` } as CSSProperties}
        >
          <Panel title={DRAWERS[drawer].label} onClose={closeDrawer}>
            {drawerContent[drawer]()}
          </Panel>
          <ResizeHandle
            width={drawerWidth}
            onWidth={setDrawerWidth}
            defaultWidth={DRAWER_WIDTH}
            label="Drawer width"
          />
        </aside>
      )}

      <div className="tak-main">
        <MapCanvas
          cursor={cursor}
          preview={{ sketch: drawing.sketch, build: previewOf }}
          items={items.filter((i) => i.uid !== drawing.editing?.uid)}
          tracks={trackFeatures(
            settings.showAllTracks ? items : items.filter((i) => trackedUids.has(i.uid)),
            replayFrame?.tracks ?? tracks,
            hidden,
          )}
          hidden={hidden}
          basemap={basemap}
          overlay={overlaySource && { source: overlaySource, opacity: settings.overlayOpacity }}
          dim={settings.dim}
          mgrsGrid={settings.mgrsGrid}
          selectedUids={[...(selectedUid ? [selectedUid] : []), ...grouped]}
          onPick={({ uids, eventIds, at, position, shift }) => {
            if (tools.movingGroup) return moveGroupTo(position);
            if (tools.busy) return;
            if (shift) {
              if (uids[0]) toggleGrouped(uids[0]);
              return;
            }
            clearGroup();
            setChooser(uids.length > 1 ? { uids, at } : undefined);
            if (!uids.length && eventIds[0]) return selectEvent(eventIds[0]);
            setSelectedUid(uids.length > 1 ? selectedUid : uids[0]);
            if (!uids.length) selectEvent(undefined);
          }}
          onBoxSelect={!tools.busy && !tools.movingGroup ? addToGroup : undefined}
          onLasso={tools.lassoing && !tools.busy ? addToGroup : undefined}
          laser={tools.laser}
          onReady={(ready) => {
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
        <MapButtons
          map={map}
          locating={ownPosition.locating}
          onLocate={ownPosition.toggleLocate}
          replaying={replaying}
          onReplay={toggleReplay}
          coordFormat={settings.coordFormat}
        />
        <ShortcutsDialog
          opened={showShortcuts}
          onClose={() => setShowShortcuts(false)}
          onEdit={() => {
            setShowShortcuts(false);
            setSettingsPage("shortcuts");
            setDrawer("settings");
          }}
        />
        <div className="tak-overlay">
          {/* Search and draw together: the tools open right under the button that opens them. */}
          <div className="tak-command-row">
            <div className="tak-search-slot">
              <CommandBar {...commandBar} shortcut={shortcutOf("commandBar")} />
            </div>
            <UnstyledButton
              className="tak-draw-toggle"
              aria-pressed={tools.toolbarShown}
              aria-label="Drawing tools"
              onClick={tools.toggleDrawing}
              title="Drawing tools (D)"
            >
              <IconPencil size={18} stroke={1.5} />
              {!isMobile && <span>Draw</span>}
            </UnstyledButton>
          </div>
          <div className="tak-banners">
            <EmergencyBanner items={liveItems} map={map} onCenter={pick} />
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
          </div>
          {tools.toolbarShown && (
            <DrawToolbar
              tool={drawing.tool}
              onChoose={tools.chooseTool}
              graphic={drawing.graphic}
              symbol={drawing.symbol}
              onChooseSymbol={(symbol) => {
                tools.beforeDrawing();
                drawing.choose("marker", undefined, symbol);
              }}
              onChooseGraphic={(graphic) => {
                tools.beforeDrawing();
                drawing.choose(graphic && (graphic.shape === "line" ? "line" : "polygon"), graphic);
                if (graphic)
                  setTacticalLook({
                    name: nameFor(graphic.name),
                    affiliation: "friendly",
                    remarks: "",
                  });
              }}
              disabledReason={activePlan ? blockedReason : drawReason}
              planName={activePlan?.name}
              editing={
                drawing.editing && {
                  name: labelOf(drawing.editing),
                  saveLabel: submitLabel,
                  onCancel: drawing.clear,
                  onSave: () => {
                    const uid = drawing.editing?.uid;
                    const edited = drawing.edited();
                    drawing.clear();
                    if (!uid || !edited) return;
                    // From the item as it is now: what others changed while this was reshaped stays.
                    const current = items.find((i) => i.uid === uid);
                    if (current) submit(editGeometryEvent(current, edited));
                    else
                      notifications.show({
                        color: "warning",
                        message: "The item was deleted while you reshaped it; nothing was sent.",
                      });
                  },
                }
              }
              selection={
                groupItems.length > 0 ? (
                  <SelectionPanel
                    count={groupItems.length}
                    movable={movableItems.length}
                    deletable={deletableItems.length}
                    moving={tools.movingGroup}
                    onMove={tools.startMove}
                    onCancelMove={tools.stopMode}
                    onDelete={() => {
                      submitAll(deletableItems.map((item) => deleteEvent(item)));
                      clearGroup();
                    }}
                    onClear={clearGroup}
                    planName={activePlan?.name}
                  >
                    {writerUid && feedableItems.length > 0 && allMissions.length > 0 && (
                      <AddToMissionButton
                        items={feedableItems}
                        missions={allMissions}
                        clientUid={writerUid}
                      />
                    )}
                    {undoButton}
                  </SelectionPanel>
                ) : undefined
              }
              undo={undoButton}
              measuring={measure.active}
              lassoing={tools.lassoing}
              onToggleLasso={tools.toggleLasso}
              laser={tools.laser}
              onToggleLaser={tools.toggleLaser}
              onToggleMeasure={tools.toggleMeasure}
            >
              <MeasurePanel
                points={measure.points}
                closed={measure.closed}
                onClosedChange={measure.setClosed}
                cursor={cursor}
                onClear={measure.clear}
                onSave={() => {
                  const [from, to] = measure.points;
                  if (from && to) submit(newRangeBearingEvent([from, to], nameFor("R&B")));
                  measure.stop();
                }}
                saveDisabledReason={activePlan ? blockedReason : drawReason}
              />
            </DrawToolbar>
          )}
        </div>
        {replaying && <ReplayBar replay={replay} />}
        {chooser && (
          <PickChooser
            items={chooser.uids.flatMap((uid) => items.find((i) => i.uid === uid) ?? [])}
            at={chooser.at}
            onPick={(item) => {
              setChooser(undefined);
              setSelectedUid(item.uid);
            }}
            onClose={() => setChooser(undefined)}
          />
        )}
      </div>

      {!isMobile && (details || eventDetails) && (
        <aside
          className="tak-details"
          aria-label="Item details"
          style={{ "--tak-panel-width": `${detailsWidth}px` } as CSSProperties}
        >
          <div className="tak-details-body">{details || eventDetails}</div>
          <ResizeHandle
            width={detailsWidth}
            onWidth={setDetailsWidth}
            defaultWidth={DETAILS_WIDTH}
            label="Details width"
            edge="left"
          />
        </aside>
      )}

      {isMobile && (
        <>
          <Drawer
            opened={drawer !== null}
            onClose={() => setDrawer(null)}
            position="bottom"
            size="70%"
            // The panel shows the title; Mantine's stays, hidden, to name the dialog.
            title={drawer ? DRAWERS[drawer].label : undefined}
            styles={{ header: { display: "none" }, body: { height: "100%" } }}
          >
            {drawer && (
              <Panel title={DRAWERS[drawer].label} onClose={() => setDrawer(null)}>
                {drawerContent[drawer]()}
              </Panel>
            )}
          </Drawer>
          <Drawer
            opened={!!(details || eventDetails)}
            onClose={() => {
              setSelectedUid(undefined);
              selectEvent(undefined);
            }}
            position="bottom"
            size="60%"
            withCloseButton={false}
          >
            {details || eventDetails}
          </Drawer>
        </>
      )}

      {drawingDialog}
      <StatusBar
        cursor={cursor}
        status={status}
        callsign={callsign}
        coordFormat={settings.coordFormat}
        itemCount={items.length}
        planName={activePlan?.name}
      />
    </div>
  );
};
