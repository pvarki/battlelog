import { notifications } from "@mantine/notifications";
import {
  IconArrowBackUp,
  IconCamera,
  IconClipboardList,
  IconCrosshair,
  IconCurrentLocation,
  IconFolders,
  IconHistory,
  IconKeyboard,
  IconMap,
  IconMapPin,
  IconPencil,
  IconPlus,
  IconPrinter,
  IconRoute,
  IconVideo,
  IconX,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { ComponentType } from "react";
import type { Command } from "./commands/commands.ts";
import { type CoordFormat, formatCoord, parseCoord } from "./coords.ts";
import type { Position, TakItem } from "./cot.ts";
import { BRIGHTNESS, nextBrightness } from "./display.ts";
import { download } from "./download.ts";
import { type Tool, TOOLS } from "./drawing/useDrawing.ts";
import type { EventLayer } from "./event-layers/layers.ts";
import { bearing, distance } from "./geo.ts";
import { anchorOf, describeType, hasPosition, labelOf } from "./items.ts";
import { startAreaSelection } from "./layers/save-area.ts";
import { goToView } from "./layers/saved-views.ts";
import type { MapSource } from "./map/basemaps.ts";
import { mapImageBlob, printImage } from "./map/map-image.ts";
import type { Mission } from "./missions/missions.ts";
import { createPlan, type Plan, setActivePlan } from "./plans/plans.ts";
import type { MapSettings } from "./settings.ts";
import { formatBearingIn, formatRange, type Units } from "./units.ts";
import { openVideoList } from "./video/store.ts";

const ICON = 16;
const MAX_ITEMS = 20;
const ITEM = "item:";

type Drawer = { id: string; label: string; Icon: ComponentType<{ size?: number }> };

/** What the command bar can reach in the workspace; each field is the workspace's own handler. */
export type WorkspaceCommands = {
  drawers: Drawer[];
  /** An action's shortcut as the viewer has set it. */
  shortcutOf: (actionId: string) => string | undefined;
  openDrawer: (id: string) => void;
  /** The drawing tools on offer: the drone plugins' only where they are used. */
  tools: Tool[];
  chooseTool: (tool: Tool) => void;
  drawReason: string | undefined;
  measuring: boolean;
  toggleMeasure: () => void;
  /** The R&B line tool is waiting for its ends. */
  rabPicking: boolean;
  toggleRab: () => void;
  lassoing: boolean;
  toggleLasso: () => void;
  laser: boolean;
  toggleLaser: () => void;
  toggleDrawing: () => void;
  undo: () => void;
  undoReason: string | undefined;
  replaying: boolean;
  toggleReplay: () => void;
  toggleLocate: () => void;
  /** The uid the map is locked on, if any. */
  lockedUid: string | undefined;
  lockOn: (item: TakItem) => void;
  lockOnSelf: () => void;
  unlock: () => void;
  /** Starts placing the user's own position with a map click. */
  placeSelf: () => void;
  /** Opens the My position card. */
  openOwnPosition: () => void;
  /** Bloodhound on an item: whether it's the target and how to toggle; undefined where it can't be one. */
  bloodhound: (item: TakItem) => { active: boolean; onToggle: () => void } | undefined;
  /** Starts Bloodhound with the next map click choosing the target, or stops it. */
  houndActive: boolean;
  toggleHound: () => void;
  showShortcuts: () => void;
  settings: MapSettings;
  sources: MapSource[];
  basemapId: string;
  eventLayers: EventLayer[] | null;
  missions: Mission[];
  openFeed: (name: string) => void;
  plans: Plan[];
  activePlanId: string | undefined;
  openPlan: (id: string) => void;
  items: TakItem[];
  currentItem: (uid: string) => TakItem | undefined;
  coordFormat: CoordFormat;
  units: Units;
  ownPosition: Position | undefined;
  selfCallsign: string | undefined;
  pick: (item: TakItem) => void;
  centreOn: (item: TakItem) => void;
  goTo: (position: Position) => void;
  /** Opens the Go to coordinates card. */
  openGoTo: () => void;
  /** The next map click drops the Red X. */
  placingRedX: boolean;
  toggleRedX: () => void;
  dropRedX: (position: Position) => void;
  /** Whether the centre designator is shown now, the device's default included. */
  centreDesignator: boolean;
  chatWith: (item: TakItem) => void;
  tracking: (uid: string) => boolean;
  toggleTrack: ((uid: string) => void) | undefined;
  /** Opens Track details: the track list and the user's own track. */
  openTracks: () => void;
  editShape: (item: TakItem) => { run: () => void; reason: string | undefined } | undefined;
  map: MapLibreMap | undefined;
};

const fileStamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");

const imageFailed = (err: unknown) =>
  notifications.show({
    color: "danger",
    title: "Couldn't make the map image",
    message: err instanceof Error ? err.message : String(err),
  });

const onOff = (on: boolean) => (on ? "On" : "Off");

const copy = (text: string, what: string) =>
  navigator.clipboard.writeText(text).then(
    () => notifications.show({ color: "success", message: `${what} copied` }),
    () => notifications.show({ color: "danger", message: `Couldn't copy the ${what}` }),
  );

/** The workspace as commands: static ones, the ones a query finds, and lookup for recents. */
export const workspaceCommands = (w: WorkspaceCommands) => {
  const where = (item: TakItem) => {
    if (!w.ownPosition || !hasPosition(item)) return "";
    const at = anchorOf(item);
    return ` · ${formatRange(distance(w.ownPosition, at), w.units.distance)} ${formatBearingIn(bearing(w.ownPosition, at), w.units, w.ownPosition)}`;
  };

  const itemActions = (item: TakItem): Command[] => {
    const name = labelOf(item);
    const edit = w.editShape(item);
    const hound = w.bloodhound(item);
    const isContact = !!item.team && !!item.callsign && item.callsign !== w.selfCallsign;
    return [
      { id: "details", group: "Items" as const, label: "Show details", run: () => w.pick(item) },
      {
        id: "centre",
        group: "Items" as const,
        label: "Centre the map on it",
        shortcut: w.shortcutOf("centre"),
        run: () => w.centreOn(item),
      },
      ...(hasPosition(item)
        ? [
            w.lockedUid === item.uid
              ? { id: "follow", group: "Items" as const, label: "Stop following", run: w.unlock }
              : {
                  id: "follow",
                  group: "Items" as const,
                  label: "Follow it",
                  keywords: ["lock"],
                  run: () => w.lockOn(item),
                },
          ]
        : []),
      ...(hound
        ? [
            {
              id: "bloodhound",
              group: "Items" as const,
              label: hound.active ? "Stop Bloodhound" : "Bloodhound it",
              keywords: ["eta", "navigate", "goto"],
              run: hound.onToggle,
            },
          ]
        : []),
      ...(isContact
        ? [
            {
              id: "chat",
              group: "Items" as const,
              label: `Chat with ${name}`,
              run: () => w.chatWith(item),
            },
          ]
        : []),
      ...(w.toggleTrack
        ? [
            {
              id: "track",
              group: "Items" as const,
              label: w.tracking(item.uid) ? "Hide its track" : "Show its track",
              run: () => w.toggleTrack?.(item.uid),
            },
          ]
        : []),
      ...(edit
        ? [
            {
              id: "edit",
              group: "Items" as const,
              label: "Edit shape",
              disabledReason: edit.reason,
              run: edit.run,
            },
          ]
        : []),
      ...(hasPosition(item)
        ? [
            {
              id: "copy-coord",
              group: "Items" as const,
              label: "Copy coordinate",
              detail: formatCoord(anchorOf(item), w.coordFormat),
              run: () => void copy(formatCoord(anchorOf(item), w.coordFormat), "Coordinate"),
            },
          ]
        : []),
      {
        id: "copy-uid",
        group: "Items" as const,
        label: "Copy UID",
        run: () => void copy(item.uid, "UID"),
      },
    ] satisfies Command[];
  };

  const itemCommand = (item: TakItem): Command => ({
    id: ITEM + item.uid,
    group: "Items" as const,
    label: labelOf(item),
    detail: describeType(item) + where(item),
    icon: <IconMapPin size={ICON} />,
    run: () => w.pick(item),
    actions: () => itemActions(item),
  });

  const search = (query: string): Command[] => {
    const q = query.trim().toLowerCase();
    const centre = w.map?.getCenter();
    const position = parseCoord(query, centre && [centre.lng, centre.lat]);
    const coordinate: Command[] = position
      ? [
          {
            id: "goto",
            group: "Coordinates",
            label: `Go to ${formatCoord(position, w.coordFormat)}`,
            icon: <IconCrosshair size={ICON} />,
            // Matched by parsing, not by label.
            keywords: [q],
            run: () => w.goTo(position),
          },
          {
            id: "redx-at",
            group: "Coordinates",
            label: `Red X at ${formatCoord(position, w.coordFormat)}`,
            icon: <IconX size={ICON} />,
            keywords: [q],
            run: () => w.dropRedX(position),
          },
        ]
      : [];
    const items = w.items
      .filter((i) => labelOf(i).toLowerCase().includes(q) || i.uid.toLowerCase() === q)
      .slice(0, MAX_ITEMS)
      .map((i) => ({ ...itemCommand(i), keywords: [i.uid] }));
    return [...coordinate, ...items];
  };

  const { settings } = w;
  const drawIcon = <IconPencil size={ICON} />;
  const mapIcon = <IconMap size={ICON} />;
  const commands: Command[] = [
    ...w.drawers.map(({ id, label, Icon }) => ({
      id: `drawer:${id}`,
      group: "Go to" as const,
      label,
      shortcut: w.shortcutOf(`drawer.${id}`),
      icon: <Icon size={ICON} />,
      run: () => w.openDrawer(id),
    })),
    ...w.tools.map((tool) => ({
      id: `draw:${tool}`,
      group: "Draw" as const,
      label: TOOLS[tool].label,
      shortcut: w.shortcutOf(`draw.${tool}`),
      keywords: ["draw", "new"],
      icon: drawIcon,
      disabledReason: w.drawReason,
      run: () => w.chooseTool(tool),
    })),
    {
      id: "draw:measure",
      group: "Draw",
      label: w.measuring ? "Stop measuring" : "Measure",
      shortcut: w.shortcutOf("measure"),
      keywords: ["distance", "range", "bearing"],
      icon: drawIcon,
      run: w.toggleMeasure,
    },
    {
      id: "draw:rab",
      group: "Draw",
      label: w.rabPicking ? "Stop R&B line" : "R&B line",
      shortcut: w.shortcutOf("rab"),
      keywords: ["range", "bearing", "distance", "measure"],
      icon: drawIcon,
      run: w.toggleRab,
    },
    {
      id: "draw:lasso",
      group: "Draw",
      label: w.lassoing ? "Stop lasso select" : "Lasso select",
      shortcut: w.shortcutOf("lasso"),
      keywords: ["select"],
      icon: drawIcon,
      run: w.toggleLasso,
    },
    {
      id: "draw:laser",
      group: "Draw",
      label: w.laser ? "Stop laser pointer" : "Laser pointer",
      shortcut: w.shortcutOf("laser"),
      keywords: ["point", "pen", "brief"],
      icon: drawIcon,
      run: w.toggleLaser,
    },
    {
      id: "map:mgrs",
      group: "Map",
      label: "MGRS grid",
      shortcut: w.shortcutOf("mgrsGrid"),
      detail: onOff(settings.mgrsGrid),
      keywords: ["grid"],
      icon: mapIcon,
      run: () => settings.setMgrsGrid(!settings.mgrsGrid),
    },
    {
      id: "map:download-area",
      group: "Map",
      label: "Download a map area",
      keywords: ["offline", "save", "tiles", "cache"],
      icon: mapIcon,
      run: () => startAreaSelection(),
    },
    {
      id: "map:tracks",
      group: "Map",
      label: "Tracks",
      shortcut: w.shortcutOf("tracks"),
      detail: onOff(settings.showAllTracks),
      icon: mapIcon,
      run: () => settings.setShowAllTracks(!settings.showAllTracks),
    },
    {
      id: "map:trackDetails",
      group: "Map",
      label: "Track details",
      keywords: ["track", "record", "my track", "breadcrumbs", "export"],
      icon: mapIcon,
      run: w.openTracks,
    },
    {
      id: "map:dim",
      group: "Map",
      label: "Map brightness",
      shortcut: w.shortcutOf("dim"),
      detail: `${BRIGHTNESS[settings.brightness]} · next ${BRIGHTNESS[nextBrightness(settings.brightness)]}`,
      keywords: ["day", "dim", "night", "dark"],
      icon: mapIcon,
      run: () => settings.setBrightness(nextBrightness(settings.brightness)),
    },
    {
      id: "map:goto",
      group: "Map",
      label: "Go to coordinates…",
      shortcut: w.shortcutOf("goTo"),
      keywords: ["mgrs", "utm", "lat", "lon", "coordinate"],
      icon: <IconCrosshair size={ICON} />,
      run: w.openGoTo,
    },
    {
      id: "map:redx",
      group: "Map",
      label: w.placingRedX ? "Stop dropping the Red X" : "Red X",
      shortcut: w.shortcutOf("redX"),
      keywords: ["point", "range", "bearing"],
      icon: <IconX size={ICON} />,
      run: w.toggleRedX,
    },
    {
      id: "map:centre-designator",
      group: "Map",
      label: "Centre designator",
      detail: onOff(w.centreDesignator),
      keywords: ["crosshair", "centre", "center"],
      icon: mapIcon,
      run: () => settings.setCentreDesignator(!w.centreDesignator),
    },
    {
      id: "map:offscreen",
      group: "Map",
      label: "Off-screen indicators",
      detail: onOff(settings.offscreenIndicators),
      keywords: ["edge", "team", "alerts"],
      icon: mapIcon,
      run: () => settings.setOffscreenIndicators(!settings.offscreenIndicators),
    },
    ...w.sources.map((source) => ({
      id: `map:basemap:${source.id}`,
      group: "Map" as const,
      label: source.label,
      detail: source.id === w.basemapId ? "Background map now" : "Background map",
      keywords: ["background", "basemap"],
      icon: mapIcon,
      run: () => settings.setBasemap(source.id),
    })),
    ...settings.savedViews.map((view) => ({
      id: `map:view:${view.id}`,
      group: "Map" as const,
      label: view.name,
      detail: "Saved view",
      keywords: ["favourite", "view", "go"],
      icon: mapIcon,
      run: () =>
        w.map && goToView(w.map, view, w.sources, settings.setBasemap, settings.setTerrain),
    })),
    ...(w.eventLayers ?? []).map((layer) => ({
      id: `map:layer:${layer.eventId}`,
      group: "Map" as const,
      label: layer.definition.name || "(unnamed)",
      detail: `BattleLog layer · ${onOff(settings.shownEventLayers.has(layer.eventId))}`,
      keywords: ["layer"],
      icon: mapIcon,
      run: () => settings.toggleEventLayer(layer.eventId),
    })),
    ...w.missions.map((mission) => ({
      id: `feed:${mission.name}`,
      group: "Data Sync feeds" as const,
      label: mission.name,
      detail: mission.description,
      keywords: ["feed", "mission", ...mission.keywords],
      icon: <IconFolders size={ICON} />,
      run: () => w.openFeed(mission.name),
    })),
    ...w.plans.map((plan) => {
      const active = plan.id === w.activePlanId;
      return {
        id: `plan:${plan.id}`,
        group: "Plans" as const,
        label: plan.name,
        detail: active ? "Drawing into it now" : `${plan.entries.length} items`,
        keywords: ["plan"],
        icon: <IconClipboardList size={ICON} />,
        run: () => w.openPlan(plan.id),
        actions: (): Command[] => [
          { id: "open", group: "Plans", label: "Open", run: () => w.openPlan(plan.id) },
          {
            id: "activate",
            group: "Plans",
            label: active ? "Stop drawing into it" : "Draw and edit into it",
            run: () => setActivePlan(active ? undefined : plan.id),
          },
        ],
      };
    }),
    {
      id: "action:new-plan",
      group: "Actions",
      label: "New plan",
      icon: <IconPlus size={ICON} />,
      run: () => w.openPlan(createPlan(`Plan ${w.plans.length + 1}`).id),
    },
    {
      id: "action:drawing-tools",
      group: "Actions",
      label: "Drawing tools",
      shortcut: w.shortcutOf("drawingTools"),
      icon: drawIcon,
      run: w.toggleDrawing,
    },
    {
      id: "action:undo",
      group: "Actions",
      label: "Undo",
      shortcut: w.shortcutOf("undo"),
      icon: <IconArrowBackUp size={ICON} />,
      disabledReason: w.undoReason,
      run: w.undo,
    },
    {
      id: "action:replay",
      group: "Actions",
      label: w.replaying ? "Back to live" : "Replay history",
      shortcut: w.shortcutOf("replay"),
      keywords: ["history", "time"],
      icon: <IconHistory size={ICON} />,
      run: w.toggleReplay,
    },
    {
      id: "action:video",
      group: "Actions",
      label: "Video",
      detail: "Saved streams and video links",
      keywords: ["stream", "camera", "drone", "uas", "alias", "webrtc", "hls"],
      icon: <IconVideo size={ICON} />,
      run: openVideoList,
    },
    {
      id: "action:locate",
      group: "Actions",
      label: "Locate me",
      shortcut: w.shortcutOf("locate"),
      keywords: ["gps", "position"],
      icon: <IconCrosshair size={ICON} />,
      run: w.toggleLocate,
    },
    w.lockedUid
      ? {
          id: "action:follow",
          group: "Actions",
          label: "Stop following",
          keywords: ["lock", "unlock"],
          icon: <IconCrosshair size={ICON} />,
          run: w.unlock,
        }
      : {
          id: "action:follow",
          group: "Actions",
          label: "Follow my position",
          keywords: ["lock", "self"],
          icon: <IconCrosshair size={ICON} />,
          disabledReason: w.ownPosition
            ? undefined
            : "Your position is unknown: share it, use Locate me or set it on the map",
          run: w.lockOnSelf,
        },
    {
      id: "action:bloodhound",
      group: "Actions",
      label: w.houndActive ? "Stop Bloodhound" : "Bloodhound…",
      keywords: ["eta", "navigate", "goto", "target"],
      icon: <IconRoute size={ICON} />,
      run: w.toggleHound,
    },
    {
      id: "action:my-position",
      group: "Actions",
      label: "My position",
      keywords: ["gps", "callsign", "team", "role", "share", "hide", "self"],
      icon: <IconCurrentLocation size={ICON} />,
      run: w.openOwnPosition,
    },
    {
      id: "action:place-self",
      group: "Actions",
      label: "Set my position on the map",
      keywords: ["gps", "manual", "position"],
      icon: <IconMapPin size={ICON} />,
      run: w.placeSelf,
    },
    {
      id: "action:map-image",
      group: "Actions",
      label: "Save the map as an image",
      keywords: ["screenshot", "picture", "png", "export"],
      icon: <IconCamera size={ICON} />,
      disabledReason: w.map ? undefined : "The map is still loading",
      run: () =>
        w.map &&
        void mapImageBlob(w.map, w.coordFormat).then(
          (blob) => download(blob, `battlelog-map-${fileStamp()}.png`),
          imageFailed,
        ),
    },
    {
      id: "action:print-map",
      group: "Actions",
      label: "Print the map",
      keywords: ["paper", "image"],
      icon: <IconPrinter size={ICON} />,
      disabledReason: w.map ? undefined : "The map is still loading",
      run: () => w.map && void mapImageBlob(w.map, w.coordFormat).then(printImage, imageFailed),
    },
    {
      id: "action:shortcuts",
      group: "Actions",
      label: "Keyboard shortcuts",
      shortcut: w.shortcutOf("shortcuts"),
      keywords: ["help", "keys"],
      icon: <IconKeyboard size={ICON} />,
      run: w.showShortcuts,
    },
  ];

  const byId = (id: string) => {
    if (!id.startsWith(ITEM)) return commands.find((c) => c.id === id);
    const item = w.currentItem(id.slice(ITEM.length));
    return item && itemCommand(item);
  };

  return { commands, search, byId };
};
