import { useStoredSetting } from "../stored-setting.ts";
import type { CoordFormat } from "./coords.ts";
import { type Brightness, type Density, isBrightness, isDensity } from "./display.ts";
import { type SavedView, validViews } from "./layers/saved-views.ts";
import { DEFAULT_BASEMAP } from "./map/basemaps.ts";
import type { CustomSource } from "./map/custom-sources.ts";
import { legacyOverlays, type MapOverlay, validOverlays } from "./map/map-overlays.ts";
import { type Dem, demSchema, flat, terrainSchema, type TerrainSettings } from "./map/terrain.ts";
import { DEFAULT_NORTH_REF, isNorthRef, type NorthRef } from "./north.ts";
import { SAVING_KEY } from "./picture-cache.ts";
import { DEFAULT_ROLE, DEFAULT_TEAM } from "./position/self-sa.ts";
import {
  type AngleUnit,
  DEFAULT_UNITS,
  type DistanceUnit,
  isAngleUnit,
  isDistanceUnit,
  type Units,
} from "./units.ts";

/** Which north bearings are shown from; every reader of it follows a change at once. */
export const useNorthRef = () => {
  const [stored, setNorthRef] = useStoredSetting<NorthRef>({
    key: "battlelog.tak.northRef",
    defaultValue: DEFAULT_NORTH_REF,
  });
  return [isNorthRef(stored) ? stored : DEFAULT_NORTH_REF, setNorthRef] as const;
};

export const TEAM_SETTING = { key: "battlelog.tak.team", defaultValue: DEFAULT_TEAM };

// Earlier versions kept one overlay; it becomes the first of the list.
const LEGACY_OVERLAY = "battlelog.tak.overlay";
const LEGACY_OPACITY = "battlelog.tak.overlayOpacity";

const storedJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};

const useAngleUnit = () => {
  const [stored, set] = useStoredSetting<AngleUnit>({
    key: "battlelog.tak.angleUnit",
    defaultValue: DEFAULT_UNITS.angle,
  });
  return [isAngleUnit(stored) ? stored : DEFAULT_UNITS.angle, set] as const;
};

const useDistanceUnit = () => {
  const [stored, set] = useStoredSetting<DistanceUnit>({
    key: "battlelog.tak.distanceUnit",
    defaultValue: DEFAULT_UNITS.distance,
  });
  return [isDistanceUnit(stored) ? stored : DEFAULT_UNITS.distance, set] as const;
};

/** The app-wide units every range and bearing is shown in. */
export const useUnits = (): Units => {
  const [northRef] = useNorthRef();
  const [angle] = useAngleUnit();
  const [distance] = useDistanceUnit();
  return { northRef, angle, distance };
};

/** Per-viewer map preferences, remembered in this browser only. */
export const useMapSettings = () => {
  const [northRef, setNorthRef] = useNorthRef();
  const [angleUnit, setAngleUnit] = useAngleUnit();
  const [distanceUnit, setDistanceUnit] = useDistanceUnit();
  const units: Units = { northRef, angle: angleUnit, distance: distanceUnit };
  const [coordFormat, setCoordFormat] = useStoredSetting<CoordFormat>({
    key: "battlelog.tak.coordFormat",
    defaultValue: "mgrs",
  });
  const [basemap, setBasemap] = useStoredSetting<string>({
    key: "battlelog.tak.basemap",
    defaultValue: DEFAULT_BASEMAP,
  });
  const [storedDems, setDems] = useStoredSetting<Dem[]>({
    key: "battlelog.tak.terrainSources",
    defaultValue: [],
  });
  const dems = storedDems.filter((d) => demSchema.safeParse(d).success);
  const [storedTerrain, setTerrain] = useStoredSetting<TerrainSettings>({
    key: "battlelog.tak.terrain",
    defaultValue: flat,
  });
  const terrain = terrainSchema.safeParse(storedTerrain).success ? storedTerrain : flat;
  const [storedOverlays, setOverlays] = useStoredSetting<MapOverlay[]>({
    key: "battlelog.tak.overlays",
    defaultValue: legacyOverlays(storedJson(LEGACY_OVERLAY), storedJson(LEGACY_OPACITY)),
  });
  const overlays = validOverlays(storedOverlays);
  const [storedViews, setSavedViews] = useStoredSetting<SavedView[]>({
    key: "battlelog.tak.savedViews",
    defaultValue: [],
  });
  const savedViews = validViews(storedViews);
  const [customSources, setCustomSources] = useStoredSetting<CustomSource[]>({
    key: "battlelog.tak.mapSources",
    defaultValue: [],
  });
  const [savePicture, setSavePicture] = useStoredSetting({
    key: SAVING_KEY,
    defaultValue: true,
  });
  const [storedBrightness, setBrightness] = useStoredSetting<Brightness>({
    key: "battlelog.tak.brightness",
    defaultValue: "day",
  });
  const brightness = isBrightness(storedBrightness) ? storedBrightness : "day";
  const [storedDensity, setDensity] = useStoredSetting<Density>({
    key: "battlelog.tak.density",
    defaultValue: "auto",
  });
  const density = isDensity(storedDensity) ? storedDensity : "auto";
  const [mgrsGrid, setMgrsGrid] = useStoredSetting({
    key: "battlelog.tak.mgrsGrid",
    defaultValue: false,
  });
  const [showAllTracks, setShowAllTracks] = useStoredSetting({
    key: "battlelog.tak.showAllTracks",
    defaultValue: false,
  });
  // null until chosen: on where the pointer can't show the coordinates (a phone), off elsewhere.
  const [centreDesignator, setCentreDesignator] = useStoredSetting<boolean | null>({
    key: "battlelog.tak.centreDesignator",
    defaultValue: null,
  });
  const [offscreenIndicators, setOffscreenIndicators] = useStoredSetting({
    key: "battlelog.tak.offscreenIndicators",
    defaultValue: true,
  });
  const [hiddenList, setHiddenList] = useStoredSetting<string[]>({
    key: "battlelog.tak.hiddenGroups",
    defaultValue: [],
  });
  const hidden = new Set(hiddenList);
  const setHidden = (next: ReadonlySet<string>) => setHiddenList([...next]);
  const [shownMissionList, setShownMissionList] = useStoredSetting<string[]>({
    key: "battlelog.tak.shownMissions",
    defaultValue: [],
  });
  const shownMissions = new Set(shownMissionList);
  const [onlyFeed, setOnlyFeedStored] = useStoredSetting<string | null>({
    key: "battlelog.tak.onlyFeed",
    defaultValue: null,
  });
  const toggleMission = (name: string) => {
    if (shownMissions.has(name) && onlyFeed === name) setOnlyFeedStored(null);
    setShownMissionList((list) =>
      list.includes(name) ? list.filter((n) => n !== name) : [...list, name],
    );
  };
  /** ATAK's "show non-feed content" off: the map draws only this feed's items. */
  const setOnlyFeed = (name: string | null) => {
    if (name) setShownMissionList((list) => (list.includes(name) ? list : [...list, name]));
    setOnlyFeedStored(name);
  };
  const [shownEventLayerList, setShownEventLayerList] = useStoredSetting<string[]>({
    key: "battlelog.tak.shownEventLayers",
    defaultValue: [],
  });
  const shownEventLayers = new Set(shownEventLayerList);
  const toggleEventLayer = (eventId: string) =>
    setShownEventLayerList((list) =>
      list.includes(eventId) ? list.filter((id) => id !== eventId) : [...list, eventId],
    );
  const [sharePosition, setSharePosition] = useStoredSetting({
    key: "battlelog.tak.sharePosition",
    defaultValue: false,
  });
  const [hidePosition, setHidePosition] = useStoredSetting({
    key: "battlelog.tak.hidePosition",
    defaultValue: false,
  });
  const [team, setTeam] = useStoredSetting(TEAM_SETTING);
  const [role, setRole] = useStoredSetting({
    key: "battlelog.tak.role",
    defaultValue: DEFAULT_ROLE,
  });
  return {
    coordFormat,
    setCoordFormat,
    northRef,
    setNorthRef,
    angleUnit,
    setAngleUnit,
    distanceUnit,
    setDistanceUnit,
    units,
    basemap,
    setBasemap,
    dems,
    setDems,
    terrain,
    setTerrain,
    overlays,
    setOverlays,
    savedViews,
    setSavedViews,
    customSources,
    setCustomSources,
    savePicture,
    setSavePicture,
    brightness,
    setBrightness,
    density,
    setDensity,
    mgrsGrid,
    setMgrsGrid,
    showAllTracks,
    setShowAllTracks,
    centreDesignator,
    setCentreDesignator,
    offscreenIndicators,
    setOffscreenIndicators,
    hidden,
    setHidden,
    shownMissions,
    toggleMission,
    onlyFeed,
    setOnlyFeed,
    shownEventLayers,
    setShownEventLayers: (ids: Iterable<string>) => setShownEventLayerList([...ids]),
    toggleEventLayer,
    sharePosition,
    setSharePosition,
    hidePosition,
    setHidePosition,
    team,
    setTeam,
    role,
    setRole,
  };
};

export type MapSettings = ReturnType<typeof useMapSettings>;
