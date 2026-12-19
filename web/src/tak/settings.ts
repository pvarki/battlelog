import { useStoredSetting } from "../stored-setting.ts";
import type { CoordFormat } from "./coords.ts";
import { type Brightness, type Density, isBrightness, isDensity } from "./display.ts";
import { DEFAULT_BASEMAP } from "./map/basemaps.ts";
import type { CustomSource } from "./map/custom-sources.ts";
import { DEFAULT_NORTH_REF, isNorthRef, type NorthRef } from "./north.ts";
import { SAVING_KEY } from "./picture-cache.ts";
import { DEFAULT_ROLE, DEFAULT_TEAM } from "./position/self-sa.ts";

/** Which north bearings are shown from; every reader of it follows a change at once. */
export const useNorthRef = () => {
  const [stored, setNorthRef] = useStoredSetting<NorthRef>({
    key: "battlelog.tak.northRef",
    defaultValue: DEFAULT_NORTH_REF,
  });
  return [isNorthRef(stored) ? stored : DEFAULT_NORTH_REF, setNorthRef] as const;
};

export const TEAM_SETTING = { key: "battlelog.tak.team", defaultValue: DEFAULT_TEAM };

/** Per-viewer map preferences, remembered in this browser only. */
export const useMapSettings = () => {
  const [northRef, setNorthRef] = useNorthRef();
  const [coordFormat, setCoordFormat] = useStoredSetting<CoordFormat>({
    key: "battlelog.tak.coordFormat",
    defaultValue: "mgrs",
  });
  const [basemap, setBasemap] = useStoredSetting<string>({
    key: "battlelog.tak.basemap",
    defaultValue: DEFAULT_BASEMAP,
  });
  const [overlay, setOverlay] = useStoredSetting<string | null>({
    key: "battlelog.tak.overlay",
    defaultValue: null,
  });
  const [overlayOpacity, setOverlayOpacity] = useStoredSetting({
    key: "battlelog.tak.overlayOpacity",
    defaultValue: 0.6,
  });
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
  const toggleMission = (name: string) =>
    setShownMissionList((list) =>
      list.includes(name) ? list.filter((n) => n !== name) : [...list, name],
    );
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
    basemap,
    setBasemap,
    overlay,
    setOverlay,
    overlayOpacity,
    setOverlayOpacity,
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
    hidden,
    setHidden,
    shownMissions,
    toggleMission,
    shownEventLayers,
    setShownEventLayers: (ids: Iterable<string>) => setShownEventLayerList([...ids]),
    toggleEventLayer,
    sharePosition,
    setSharePosition,
    team,
    setTeam,
    role,
    setRole,
  };
};

export type MapSettings = ReturnType<typeof useMapSettings>;
