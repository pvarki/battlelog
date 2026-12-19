import {
  Button,
  CloseButton,
  Group,
  Kbd,
  Paper,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconClock,
  IconDatabase,
  IconDownload,
  IconGridDots,
  IconLasso,
  IconSquare,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Position } from "../cot.ts";
import { area as areaOf, distance } from "../geo.ts";
import type { MapSource } from "../map/basemaps.ts";
import { projectionOf } from "../map/basemaps.ts";
import {
  type AreaRing,
  areaTiles,
  canSaveArea,
  deepestWithin,
  downloadSeconds,
  dragCorner,
  estimatedBytes,
  formatBytes,
  formatCount,
  MAX_AREA_TILES,
  type ScreenPoint,
  templateOf,
} from "../map/offline-area.ts";
import {
  downloadArea,
  stopAreaSelection,
  useOfflineAreas,
  useStorageEstimate,
} from "./save-area.ts";

type Props = {
  map?: MapLibreMap;
  sources: MapSource[];
  basemap: MapSource;
  terrain?: MapSource;
  /** The area is being chosen: whatever covers the map should make room. */
  onOpen: () => void;
};

/** Most areas open at a detail that downloads in a minute or two. */
const DEFAULT_TILES = 2000;
/** Levels below the one on screen: cheap, and they keep zooming out offline from going blank. */
const LEVELS_BELOW = 2;
const DEFAULT_MAX_ZOOM = 19;
const INSET = 0.18;
const LASSO_STEP_PX = 6;

/** ATAK's Select Area and Download: a rectangle or lasso on the map, how deep, and what it costs. */
export const AreaSelection = ({ map, sources, basemap, onOpen, terrain }: Props) => {
  const { selecting } = useOfflineAreas();
  const opened = !!selecting;
  const openCallback = useRef(onOpen);
  openCallback.current = onOpen;
  useEffect(() => {
    if (opened) openCallback.current();
  }, [opened]);
  if (!map || !selecting) return null;
  return createPortal(
    <AreaSelector
      terrain={terrain}
      map={map}
      sources={sources}
      basemap={basemap}
      sourceId={selecting.sourceId}
    />,
    map.getContainer(),
  );
};

const screenOf = (map: MapLibreMap, at: Position): ScreenPoint => {
  const { x, y } = map.project(at);
  return [x, y];
};
const groundOf = (map: MapLibreMap, [x, y]: ScreenPoint): Position =>
  map.unproject([x, y]).toArray() as Position;

/** Clear of the Download area card: to its left on a wide map, above it on a narrow one. */
const CARD_CLEARANCE_PX = 400;
const WIDE_MAP_PX = 760;

const visibleRectangle = (map: MapLibreMap): AreaRing => {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const wide = w > WIDE_MAP_PX;
  const left = w * INSET;
  const top = h * INSET;
  const right = wide ? w - CARD_CLEARANCE_PX : w * (1 - INSET);
  const bottom = wide ? h * (1 - INSET) : Math.max(top + 80, h - CARD_CLEARANCE_PX);
  const corners: ScreenPoint[] = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
  return corners.map((c) => groundOf(map, c));
};

const sizeLabel = (ring: AreaRing, rectangle: boolean) => {
  if (!rectangle) return `${(areaOf(ring) / 1_000_000).toFixed(1)} km²`;
  const [a, b, c] = ring as [Position, Position, Position];
  const km = (m: number) => (m / 1000).toFixed(1);
  return `${km(distance(a, b))} × ${km(distance(b, c))} km`;
};

const useRedrawOnMove = (map: MapLibreMap) => {
  const [, setFrame] = useState(0);
  useEffect(() => {
    const redraw = () => setFrame((n) => n + 1);
    map.on("move", redraw);
    map.on("resize", redraw);
    return () => {
      map.off("move", redraw);
      map.off("resize", redraw);
    };
  }, [map]);
};

/** Freehand outline on the map while `active`; the map stops panning meanwhile. */
const useLassoDrawing = (
  map: MapLibreMap,
  active: boolean,
  onOutline: (outline: ScreenPoint[] | undefined, done: boolean) => void,
) => {
  const callback = useRef(onOutline);
  callback.current = onOutline;
  useEffect(() => {
    const report = (outline: ScreenPoint[] | undefined, done: boolean) =>
      callback.current(outline, done);
    if (!active) return;
    const container = map.getCanvasContainer();
    let pointer: number | undefined;
    let outline: ScreenPoint[] | undefined;
    const pointOf = (e: PointerEvent): ScreenPoint => {
      const rect = container.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    const onMove = (e: PointerEvent) => {
      if (!outline || e.pointerId !== pointer) return;
      const point = pointOf(e);
      const [lx, ly] = outline.at(-1) as ScreenPoint;
      if (Math.hypot(point[0] - lx, point[1] - ly) < LASSO_STEP_PX) return;
      outline = [...outline, point];
      report(outline, false);
    };
    const stopListening = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      stopListening();
      const drawn = e.type === "pointercancel" ? undefined : outline;
      outline = undefined;
      report(drawn && drawn.length >= 3 ? drawn : undefined, true);
    };
    const onDown = (e: PointerEvent) => {
      if (!e.isPrimary) {
        outline = undefined;
        report(undefined, false);
        return;
      }
      if (e.button !== 0) return;
      pointer = e.pointerId;
      outline = [pointOf(e)];
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
    };
    container.addEventListener("pointerdown", onDown);
    container.style.touchAction = "none";
    container.style.cursor = "crosshair";
    map.dragPan.disable();
    return () => {
      container.removeEventListener("pointerdown", onDown);
      stopListening();
      container.style.touchAction = "";
      container.style.cursor = "";
      map.dragPan.enable();
    };
  }, [map, active]);
};

const AreaSelector = ({
  map,
  sources,
  basemap,
  sourceId,
  terrain,
}: Required<Pick<Props, "map">> & Omit<Props, "map" | "onOpen"> & { sourceId?: string }) => {
  useRedrawOnMove(map);
  const { areas } = useOfflineAreas();
  const storage = useStorageEstimate();
  const saveable = sources.filter(canSaveArea);
  const [chosenId, setChosenId] = useState(
    sourceId ?? (canSaveArea(basemap) ? basemap.id : saveable[0]?.id),
  );
  const source = saveable.find((s) => s.id === chosenId);
  const [name, setName] = useState(`Area ${areas.length + 1}`);
  const [ring, setRing] = useState<AreaRing>(() => visibleRectangle(map));
  const [rectangle, setRectangle] = useState(true);
  const [lassoing, setLassoing] = useState(false);
  const [sketch, setSketch] = useState<ScreenPoint[]>();
  const [openedAtZoom] = useState(() => Math.floor(map.getZoom()));
  const [chosenDepth, setChosenDepth] = useState<number>();

  useLassoDrawing(map, lassoing, (outline, done) => {
    setSketch(done ? undefined : outline);
    if (!done) return;
    setLassoing(false);
    if (!outline) return;
    setRing(outline.map((p) => groundOf(map, p)));
    setRectangle(false);
  });

  const template = source && templateOf(source);
  const minZoom = source?.spec.minzoom ?? 0;
  const maxZoom = Math.max(minZoom, source?.spec.maxzoom ?? DEFAULT_MAX_ZOOM);
  const fromZoom = Math.min(maxZoom, Math.max(minZoom, openedAtZoom - LEVELS_BELOW));
  const toZoom = Math.min(
    maxZoom,
    Math.max(
      fromZoom,
      chosenDepth ??
        (template ? deepestWithin(ring, fromZoom, maxZoom, template, DEFAULT_TILES) : fromZoom),
    ),
  );
  const [include, setInclude] = useState(true);
  const available =
    terrain && canSaveArea(terrain) && source && projectionOf(source) === projectionOf(terrain)
      ? terrain
      : undefined;
  const maxDem = available?.spec.maxzoom ?? toZoom;
  const minDem = available?.spec.minzoom ?? 0;
  const elevation =
    available && include
      ? {
          template: templateOf(available),
          fromZoom: Math.max(minDem, Math.min(fromZoom - 1, maxDem)),
          toZoom: Math.max(minDem, Math.min(toZoom + 1, maxDem)),
        }
      : undefined;
  const baseTiles = template ? areaTiles(ring, fromZoom, toZoom, template).length : 0;
  const demTiles = elevation
    ? areaTiles(ring, elevation.fromZoom, elevation.toZoom, elevation.template).length
    : 0;
  const tiles = baseTiles + demTiles;
  const bytes =
    (template ? estimatedBytes(baseTiles, template) : 0) +
    (elevation ? estimatedBytes(demTiles, elevation.template) : 0);
  const link = (navigator as { connection?: { downlink?: number } }).connection?.downlink;
  const room = storage && storage.quota - storage.usage;

  const refusal = !source
    ? "None of these maps can be downloaded: only online tile maps from other sites can."
    : tiles > MAX_AREA_TILES
      ? `More than ${formatCount(MAX_AREA_TILES)} tiles: lower the detail or choose a smaller area.`
      : room !== undefined && bytes > room
        ? `About ${formatBytes(bytes)}, more than the ${formatBytes(room)} this browser still allows: lower the detail or choose a smaller area.`
        : undefined;

  const download = () => {
    if (!source || refusal) return;
    stopAreaSelection();
    void downloadArea({
      elevation,
      name: name.trim() || "Area",
      source,
      area: ring,
      fromZoom,
      toZoom,
    });
    notifications.show({
      message: `Downloading ${name.trim() || "Area"}: progress in Maps → Offline.`,
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lassoing) setLassoing(false);
        else stopAreaSelection();
      }
      const onControl =
        e.target instanceof HTMLElement &&
        e.target.closest("button, [aria-haspopup], [role=option]");
      if (e.key === "Enter" && !onControl) download();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const corners = ring.map((p) => screenOf(map, p));
  const outline = sketch ?? (lassoing ? [] : corners);
  const top = Math.min(...corners.map(([, y]) => y));
  const label = !lassoing &&
    corners.length > 0 && {
      at: [corners.reduce((sum, [x]) => sum + x, 0) / corners.length, top],
      text: sizeLabel(ring, rectangle),
    };

  const dragFrom = (i: number) => (down: ReactPointerEvent) => {
    down.preventDefault();
    down.stopPropagation();
    const rect = map.getCanvasContainer().getBoundingClientRect();
    const start = corners;
    const onMove = (e: PointerEvent) =>
      setRing(
        dragCorner(start, i, [e.clientX - rect.left, e.clientY - rect.top]).map((p) =>
          groundOf(map, p),
        ),
      );
    const onUp = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  };

  return (
    <>
      <svg className="tak-area-select" aria-hidden>
        <polygon className="tak-area-halo" points={outline.map((p) => p.join(",")).join(" ")} />
        <polygon points={outline.map((p) => p.join(",")).join(" ")} />
      </svg>
      {rectangle &&
        !lassoing &&
        corners.map(([x, y], i) => (
          <div
            key={`corner-${i}`}
            className="tak-area-handle"
            style={{ left: x, top: y }}
            onPointerDown={dragFrom(i)}
            role="presentation"
          />
        ))}
      {label && (
        <div className="tak-area-size" style={{ left: label.at[0], top: label.at[1] }}>
          {label.text}
        </div>
      )}
      <Paper className="tak-area-card" shadow="md" p="sm" withBorder>
        <Stack gap="xs">
          <Group justify="space-between" wrap="nowrap">
            <Group gap={6} wrap="nowrap">
              <IconDownload size={16} />
              <Text fw={600} fz="sm">
                Download area
              </Text>
            </Group>
            <CloseButton size="sm" aria-label="Close" onClick={stopAreaSelection} />
          </Group>
          {lassoing ? (
            <Text fz="sm">Draw around the area on the map. Esc goes back.</Text>
          ) : (
            <>
              <TextInput
                size="xs"
                label="Name"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <Select
                size="xs"
                label="Map"
                data={saveable.map((s) => ({ value: s.id, label: s.label }))}
                value={source?.id ?? null}
                onChange={(id) => {
                  if (!id) return;
                  setChosenId(id);
                  setChosenDepth(undefined);
                }}
                allowDeselect={false}
                comboboxProps={{ withinPortal: false }}
              />
              {available && (
                <Switch
                  size="xs"
                  label={"Include terrain · " + available.label}
                  checked={include}
                  onChange={(e) => setInclude(e.currentTarget.checked)}
                />
              )}
              {source && (
                <Group gap="sm" wrap="nowrap">
                  <Text fz="xs" c="dimmed">
                    Detail
                  </Text>
                  <Slider
                    style={{ flex: 1 }}
                    min={fromZoom}
                    max={maxZoom}
                    value={toZoom}
                    onChange={setChosenDepth}
                    label={null}
                    aria-label="Detail: deepest zoom level"
                  />
                  <Text fz="xs" style={{ whiteSpace: "nowrap" }}>
                    zoom {fromZoom}–{toZoom}
                  </Text>
                </Group>
              )}
              <Group gap={6} grow wrap="nowrap">
                <Cost icon={<IconGridDots size={14} />} value={formatCount(tiles)} unit="tiles" />
                <Cost icon={<IconDatabase size={14} />} value={formatBytes(bytes)} unit="about" />
                {link ? (
                  <Cost
                    icon={<IconClock size={14} />}
                    value={formatDuration(downloadSeconds(bytes, link))}
                    unit="on this link"
                  />
                ) : null}
              </Group>
              {refusal && (
                <Text fz="xs" c="warning.4">
                  {refusal}
                </Text>
              )}
            </>
          )}
          <Group gap="xs">
            {!lassoing && (
              <Button
                size="xs"
                leftSection={<IconDownload size={14} />}
                rightSection={<Kbd size="xs">Enter</Kbd>}
                disabled={!!refusal}
                onClick={download}
              >
                Download
              </Button>
            )}
            {rectangle || lassoing ? (
              <Button
                size="xs"
                variant="default"
                leftSection={<IconLasso size={14} />}
                aria-pressed={lassoing}
                onClick={() => setLassoing(!lassoing)}
              >
                {lassoing ? "Cancel lasso" : "Lasso"}
              </Button>
            ) : (
              <Button
                size="xs"
                variant="default"
                leftSection={<IconSquare size={14} />}
                onClick={() => {
                  setRing(visibleRectangle(map));
                  setRectangle(true);
                }}
              >
                Rectangle
              </Button>
            )}
          </Group>
        </Stack>
      </Paper>
    </>
  );
};

const formatDuration = (seconds: number) =>
  seconds < 60
    ? "< 1 min"
    : seconds < 3600
      ? `${Math.round(seconds / 60)} min`
      : `${(seconds / 3600).toFixed(1)} h`;

const Cost = ({ icon, value, unit }: { icon: ReactNode; value: string; unit: string }) => (
  <Stack gap={0} align="center" className="tak-area-cost">
    {icon}
    <Text fz="sm" fw={600}>
      {value}
    </Text>
    <Text fz={10} c="dimmed">
      {unit}
    </Text>
  </Stack>
);
