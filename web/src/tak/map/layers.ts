import type { Feature, FeatureCollection } from "geojson";
import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { Position, Sensor, TakItem } from "../cot.ts";
import { bearing as bearingOf, destination, distance } from "../geo.ts";
import { anchorOf, hasPosition, labelOf, statusOf } from "../items.ts";
import { groupOf, isItemHidden } from "../overlays.ts";
import { stateAt } from "../protocol/corridor-card.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";
import { iconsetsVersion } from "./iconsets.ts";
import { BETWEEN_SPOKES, bullseyeMarks, bullseyeRadii, circleLine, ellipseLine } from "./rings.ts";
import { geoJsonSource, SOURCE_NAMES, type SourceName } from "./sources.ts";
import {
  arrowhead,
  iconFor,
  labelImage,
  type LabelStyle,
  type MapImage,
  referenceDot,
} from "./symbols.ts";
import {
  labelMinZoom,
  markTacticalDrawn,
  pruneTactical,
  tacticalFeatures,
  tacticalReady,
} from "./tactical.ts";
import { inTm35fin, tm35finConvergence } from "./tm35fin.ts";

// ATAK hides marker names beyond 10 m per pixel, about zoom 12 at Finnish latitudes.
const MARKER_LABEL_MIN_ZOOM = 12;

/** For a label layer: each label waits for its own `minZoom`, a marker's or its shape's size. */
export const LABEL_ZOOM_FILTER: FilterSpecification = [
  ">=",
  ["zoom"],
  ["coalesce", ["get", "minZoom"], 0],
];

/**
 * Items as the GeoJSON sources the map draws, following ATAK's conventions:
 * marker names under the icon; closed shapes get a centre dot carrying their
 * name; open lines and measurements are labelled only when the drawing has
 * labels switched on; route waypoints show as named dots.
 */

export type Sources = Record<SourceName, FeatureCollection> & {
  /** Some graphic is still rendering: drawn plain for now, onTacticalRendered tells when it's ready. */
  graphicsPending: boolean;
};

const DEFAULT_STROKE = "#ffffff";
const RANGE_BEARING_COLOR = "#ff0000";
const SPI_LINE = "#cccccc";
const LABEL_GAP = 2;
// Drawn last = on top: people over units over markers.
const DRAW_ORDER = [
  "shapes",
  "navigation",
  "other",
  "markers/spot",
  "markers/unknown",
  "markers/neutral",
  "markers/friendly",
  "markers/hostile",
  "markers/team",
  "alerts",
];

const RAD = Math.PI / 180;
// A corridor that can't be flown in now, closed or not yet started, is drawn this much fainter.
const CORRIDOR_FADE = 0.35;

const corridorState = (item: TakItem, now: number) =>
  item.corridor ? stateAt(item.corridor, Math.floor(now / 1000)) : undefined;

/** Ended corridors are left off the map, except one selected (say, from the Drones drawer). */
export const withoutEndedCorridors = (
  items: TakItem[],
  now: number,
  selectedUids: readonly string[],
): TakItem[] => {
  const hide = (item: TakItem) =>
    corridorState(item, now) === "ended" && !selectedUids.includes(item.uid);
  // The same array when nothing is hidden, so the map sees nothing new.
  return items.some(hide) ? items.filter((item) => !hide(item)) : items;
};

/**
 * Rotation for text along a segment on a map turned to `bearing`, whose up is
 * `gridNorth` degrees from true north, flipped so it never reads upside down on screen.
 */
const textAngle = (
  [lon1, lat1]: Position,
  [lon2, lat2]: Position,
  bearing: number,
  gridNorth: number,
) => {
  const east = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * RAD);
  const north = lat2 - lat1;
  const onScreen =
    ((((-Math.atan2(north, east) / RAD - gridNorth - bearing + 540) % 360) + 360) % 360) - 180;
  const upright = onScreen > 90 ? onScreen - 180 : onScreen < -90 ? onScreen + 180 : onScreen;
  return upright + bearing;
};

/**
 * ATAK's tactical overlay colours for a rectangle's four sides (`ring` closed,
 * first edge = front), worked out the way ATAK does: white front, black back,
 * and red/green on whichever sides are left/right of the front.
 */
export const tacticalOverlayColors = (ring: Position[]): string[] => {
  const mids = [0, 1, 2, 3].map((i) => midpoint(ring[i] as Position, ring[i + 1] as Position));
  const [front, right, back, left] = mids as [Position, Position, Position, Position];
  const heading = compassBearing(back, front);
  const toFront = (from: Position) => (((compassBearing(from, front) - heading) % 360) + 360) % 360;
  const leftIsLeft = toFront(left) < 180 && toFront(right) > 180;
  return [
    "#ffffff",
    leftIsLeft ? "#00ff00" : "#ff0000",
    "#000000",
    leftIsLeft ? "#ff0000" : "#00ff00",
  ];
};

const compassBearing = ([lon1, lat1]: Position, [lon2, lat2]: Position) => {
  const east = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * RAD);
  return (((Math.atan2(east, lat2 - lat1) / RAD) % 360) + 360) % 360;
};

const midpoint = ([lon1, lat1]: Position, [lon2, lat2]: Position): Position => [
  (lon1 + lon2) / 2,
  (lat1 + lat2) / 2,
];

/** An R&B line's label from `from`, e.g. "→ 45°M   1.20 km"; the arrow is which way it runs on the map. */
export const rangeBearingText = (
  { range, bearing }: NonNullable<TakItem["rangeBearing"]>,
  units: Units,
  from: Position,
) =>
  `${bearing >= 180 ? "←" : "→"} ${formatBearingIn(bearing, units, from)}   ${formatRange(range, units.distance)}`;

export const samePosition = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/**
 * An R&B line drawn where its ends are now: ATAK keeps a dynamic line on the
 * items it names (anchorUID, rangeUID) and only re-sends it when edited. The
 * same item comes back while its ends are where it was sent, so its drawing stays cached.
 */
export const followingEnds = (item: TakItem, byUid: ReadonlyMap<string, TakItem>): TakItem => {
  const rb = item.rangeBearing;
  if (!rb || item.geometry.type !== "LineString") return item;
  const [start, end] = item.geometry.coordinates;
  if (!start || !end) return item;
  const at = (uid: string | undefined) => {
    const followed = uid ? byUid.get(uid) : undefined;
    return followed && hasPosition(followed) ? anchorOf(followed) : undefined;
  };
  const from = at(rb.anchorUid) ?? start;
  const to = at(rb.rangeUid) ?? end;
  if (samePosition(from, start) && samePosition(to, end)) return item;
  return {
    ...item,
    geometry: { type: "LineString", coordinates: [from, to] },
    rangeBearing: { ...rb, range: distance(from, to), bearing: bearingOf(from, to) },
  };
};

/** ATAK's sensor field of view: a wedge from the sensor out to its range, centred on its azimuth. */
export const sensorCone = (origin: Position, { azimuth, fov, range }: Sensor): Position[] => {
  const steps = Math.min(72, Math.max(2, Math.ceil(fov / 5)));
  const arc = Array.from({ length: steps + 1 }, (_, i) =>
    destination(origin, range, azimuth - fov / 2 + (fov * i) / steps),
  );
  return [origin, ...arc, origin];
};

/** The average of a ring's corners; good enough to place a name inside a drawn area. */
const centreOf = (ring: Position[]): Position => {
  const corners = ring.slice(0, -1);
  const sum = corners.reduce(([x, y], [lon, lat]) => [x + lon, y + lat], [0, 0]);
  return [sum[0] / corners.length, sum[1] / corners.length];
};

const point = (coordinates: Position, properties: Record<string, unknown>): Feature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates },
  properties,
});

/** Where an item's rings are centred now: on the point of the item they follow, while it's shown. */
const followedCentre = (item: TakItem, byUid: ReadonlyMap<string, TakItem>) => {
  const anchor = item.anchorUid ? byUid.get(item.anchorUid) : undefined;
  return anchor?.geometry.type === "Point" ? anchor.geometry.coordinates : undefined;
};

/** One item's share of each source; `pending` while its tactical graphic is still rendering. */
type ItemFeatures = Record<SourceName, Feature[]> & { pending: boolean };

/** What an item's drawing depends on besides the item itself, which never changes in place. */
type DrawContext = {
  now: number;
  bearing: number;
  units: Units;
  tm35fin: boolean;
  byUid: ReadonlyMap<string, TakItem>;
};

const featuresOf = (
  map: MapLibreMap,
  item: TakItem,
  group: string[],
  { now, bearing, units, tm35fin, byUid }: DrawContext,
): ItemFeatures => {
  const out: ItemFeatures = {
    points: [],
    shapes: [],
    markerLabels: [],
    lineLabels: [],
    decorations: [],
    tactical: [],
    pending: false,
  };
  const { points, shapes, markerLabels, lineLabels, decorations, tactical } = out;
  // Drafts get a dashed outline so they can't pass for what TAK has.
  const draft = item.draft === true;
  const gridNorth = (at: Position) => (tm35fin ? tm35finConvergence(at) : 0);
  const icon = (uid: string, at: Position, image: MapImage, order: number) =>
    points.push(point(at, { uid, icon: image.id, offset: image.offset, order, draft }));

  /** A name centred under an icon, as ATAK draws marker labels. */
  const nameUnder = (
    uid: string,
    at: Position,
    text: string,
    under: MapImage,
    minZoom = MARKER_LABEL_MIN_ZOOM,
  ) => {
    const label = labelImage(text);
    const iconBottom = under.height / 2 + under.offset[1];
    markerLabels.push(
      point(at, {
        uid,
        icon: label.id,
        offset: [0, iconBottom + LABEL_GAP + label.height / 2],
        minZoom,
      }),
    );
  };

  const alongLine = (
    uid: string,
    from: Position,
    to: Position,
    text: string,
    style: LabelStyle = "marker",
    minZoom = 0,
  ) =>
    lineLabels.push(
      point(midpoint(from, to), {
        uid,
        icon: labelImage(text, style).id,
        rotate: textAngle(from, to, bearing, gridNorth(from)),
        minZoom,
      }),
    );

  const { uid } = item;
  const stale = statusOf(item, now) !== "online";
  const name = labelOf(item);
  const stroke = item.stroke?.color ?? (item.rangeBearing ? RANGE_BEARING_COLOR : DEFAULT_STROKE);
  const g = item.geometry;

  const graphic = g.type === "Point" ? undefined : tacticalFeatures(map, item, bearing);
  if (!graphic && !tacticalReady(item)) out.pending = true;
  if (graphic) {
    tactical.push(...graphic);
    return out;
  }

  const radii = item.rangeRings ?? (item.bullseye ? bullseyeRadii(item.bullseye) : undefined);
  if (g.type === "Point" && radii) {
    const centre = followedCentre(item, byUid) ?? g.coordinates;
    const strokeLine = (coordinates: Position[], strokeWidth: number) =>
      shapes.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates },
        properties: {
          uid,
          draft,
          stroke,
          strokeOpacity: item.stroke?.opacity ?? 1,
          strokeWidth,
          strokeStyle: "solid",
          fillOpacity: 0,
        },
      });
    const labelsFrom = labelMinZoom(circleLine(centre, Math.max(...radii)));
    const label = (at: Position, text: string) =>
      lineLabels.push(
        point(at, { uid, icon: labelImage(text).id, rotate: 0, minZoom: labelsFrom }),
      );
    const ringLabelBearing = item.bullseye ? BETWEEN_SPOKES : 0;
    for (const radius of radii) {
      strokeLine(circleLine(centre, radius), item.strokeWidth ?? 2);
      label(destination(centre, radius, ringLabelBearing), formatRange(radius, units.distance));
    }
    if (item.bullseye) {
      const marks = bullseyeMarks(centre, item.bullseye, units.northRef);
      for (const spoke of marks.lines) strokeLine(spoke, 1);
      for (const bearingLabel of marks.labels) label(bearingLabel.at, bearingLabel.text);
    }
    // On an item, the item is the centre: its own icon and name stand for the rings'.
    if (item.anchorUid) return out;
    const dot = referenceDot(stroke);
    icon(uid, centre, dot, -1);
    nameUnder(uid, centre, name, dot, labelsFrom);
    return out;
  }

  if (g.type === "Point" && !item.ellipse) {
    const image = iconFor(item, stale);
    icon(uid, g.coordinates, image, DRAW_ORDER.indexOf(group.slice(0, 2).join("/")));
    if (!item.hideLabel) nameUnder(uid, g.coordinates, name, image);
    // Stale footprints, cones and lines would show where the camera no longer looks.
    if (item.footprint && !stale) {
      shapes.push({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [[...item.footprint, item.footprint[0] as Position]],
        },
        properties: {
          uid,
          stroke,
          strokeOpacity: 1,
          strokeWidth: 2,
          strokeStyle: "solid",
          fill: stroke,
          fillOpacity: 0.15,
        },
      });
    }
    if (item.sensor && !stale) {
      shapes.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [sensorCone(g.coordinates, item.sensor)] },
        properties: {
          uid,
          stroke: item.sensor.stroke.color,
          strokeOpacity: item.sensor.stroke.opacity,
          strokeWidth: 1,
          strokeStyle: "solid",
          fill: item.sensor.fill.color,
          fillOpacity: item.sensor.fill.opacity,
        },
      });
    }
    const sensor = item.sensorUid ? byUid.get(item.sensorUid) : undefined;
    if (sensor?.geometry.type === "Point" && !stale && statusOf(sensor, now) === "online") {
      shapes.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: [sensor.geometry.coordinates, g.coordinates],
        },
        properties: {
          uid,
          stroke: SPI_LINE,
          strokeOpacity: 1,
          strokeWidth: 1,
          strokeStyle: "solid",
          fillOpacity: 0,
        },
      });
    }
    return out;
  }

  const ring =
    g.type === "Point" && item.ellipse
      ? ellipseLine(g.coordinates, item.ellipse)
      : g.type === "Polygon"
        ? (g.coordinates[0] ?? [])
        : undefined;
  const line = g.type === "LineString" ? g.coordinates : undefined;
  const overlay =
    item.tacticalOverlay && ring?.length === 5 ? tacticalOverlayColors(ring) : undefined;
  const state = corridorState(item, now);
  const fade = state === "closed" || state === "upcoming" ? CORRIDOR_FADE : 1;
  shapes.push({
    type: "Feature",
    geometry: ring
      ? { type: "Polygon", coordinates: [ring] }
      : { type: "LineString", coordinates: line ?? [] },
    properties: {
      uid,
      draft,
      fence: !!(ring && item.geofence),
      stroke,
      // With ATAK's tactical overlay the sides are drawn below, one colour each.
      strokeOpacity: overlay ? 0 : (item.stroke?.opacity ?? 1) * fade,
      strokeWidth: item.strokeWidth ?? 3,
      strokeStyle: item.rangeBearing ? "outlined" : (item.strokeStyle ?? "solid"),
      // ATAK fills closed shapes only.
      fill: item.fill?.color ?? DEFAULT_STROKE,
      fillOpacity: ring ? (item.fill?.opacity ?? 0) * fade : 0,
    },
  });

  for (const [i, color] of (overlay ?? []).entries()) {
    shapes.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [ring?.[i] as Position, ring?.[i + 1] as Position],
      },
      properties: {
        uid,
        draft,
        stroke: color,
        strokeOpacity: 1,
        strokeWidth: (item.strokeWidth ?? 3) + 1,
        strokeStyle: "outlined",
        fillOpacity: 0,
      },
    });
  }

  if (ring) {
    const centre = g.type === "Point" ? g.coordinates : centreOf(ring);
    const dot = referenceDot(stroke);
    const labelsFrom = labelMinZoom(ring);
    icon(uid, centre, dot, -1);
    nameUnder(uid, centre, name, dot, labelsFrom);
    if (item.labelsOn && item.ellipse) {
      const { major, minor } = item.ellipse;
      const text =
        major === minor
          ? formatRange(major, units.distance)
          : `W: ${formatRange(minor * 2, units.distance)}  L: ${formatRange(major * 2, units.distance)}`;
      const top = ring.reduce((a, b) => (b[1] > a[1] ? b : a));
      lineLabels.push(
        point(top, { uid, icon: labelImage(text).id, rotate: 0, minZoom: labelsFrom }),
      );
    }
    if (item.labelsOn && item.type === "u-d-r") {
      for (let i = 0; i + 1 < ring.length; i++) {
        const [a, b] = [ring[i] as Position, ring[i + 1] as Position];
        alongLine(uid, a, b, formatRange(distance(a, b), units.distance), "marker", labelsFrom);
      }
    }
    return out;
  }

  if (!line || line.length < 2) return out;
  if (item.rangeBearing) {
    const [from, to] = [line[0] as Position, line[1] as Position];
    alongLine(uid, from, to, rangeBearingText(item.rangeBearing, units, from), "emphasis");
    decorations.push(
      point(to, {
        uid,
        icon: arrowhead(stroke).id,
        rotate: item.rangeBearing.bearing - gridNorth(to),
      }),
    );
    return out;
  }
  if (item.labelsOn) {
    const middle = Math.floor((line.length - 1) / 2);
    const [a, b] = [line[middle] as Position, line[middle + 1] as Position];
    alongLine(uid, a, b, name, "marker", labelMinZoom(line));
  }
  for (const waypoint of item.waypoints ?? []) {
    const dot = referenceDot(stroke);
    icon(uid, waypoint.position, dot, -1);
    nameUnder(uid, waypoint.position, waypoint.name, dot);
  }
  return out;
};

type Cached = ItemFeatures & { context: string };

// Per map: each registers its own tactical images, so features drawn for one can't be shown on another.
const drawings = new WeakMap<MapLibreMap, WeakMap<TakItem, Cached>>();

/** The inputs besides the item that change its drawing: when they're the same, so is the drawing. */
const contextOf = (item: TakItem, { now, bearing, units, tm35fin, byUid }: DrawContext) => {
  const sensor = item.sensorUid ? byUid.get(item.sensorUid) : undefined;
  return [
    statusOf(item, now),
    bearing,
    units.northRef,
    units.angle,
    units.distance,
    tm35fin,
    iconsetsVersion(),
    sensor ? `${statusOf(sensor, now)}${JSON.stringify(sensor.geometry.coordinates)}` : "",
    JSON.stringify(followedCentre(item, byUid) ?? ""),
    // Time alone opens and closes a corridor, which fades it.
    corridorState(item, now) ?? "",
  ].join("|");
};

/** An item's features, redrawn only when the item or what it depends on changed. */
const cachedFeaturesOf = (
  map: MapLibreMap,
  item: TakItem,
  group: string[],
  context: DrawContext,
): ItemFeatures => {
  let cache = drawings.get(map);
  if (!cache) {
    cache = new WeakMap();
    drawings.set(map, cache);
  }
  const key = contextOf(item, context);
  const hit = cache.get(item);
  if (hit?.context === key) {
    // The graphic it shows is still in use: pruning must keep it.
    markTacticalDrawn(item);
    return hit;
  }
  const features = featuresOf(map, item, group, context);
  // A graphic still rendering is drawn plain for now; the next redraw has the real one.
  if (!features.pending) cache.set(item, { ...features, context: key });
  return features;
};

/** The picture by item: which are drawn, and each one's features. */
const pictureOf = (
  map: MapLibreMap,
  items: TakItem[],
  hidden: ReadonlySet<string>,
  now: number,
  bearing: number,
  units: Units,
  cached: boolean,
) => {
  const shown = items.flatMap((item) => {
    return isItemHidden(item, hidden) || !hasPosition(item) ? [] : [{ item, group: groupOf(item) }];
  });
  // Only shown items, so a hidden drone takes its SPI line with it.
  const byUid = new Map(shown.map(({ item }) => [item.uid, item]));
  const context: DrawContext = { now, bearing, units, tm35fin: inTm35fin(map), byUid };
  const drawn = new Map<string, ItemFeatures>();
  for (const { item: sent, group } of shown) {
    const item = followingEnds(sent, byUid);
    drawn.set(
      item.uid,
      cached ? cachedFeaturesOf(map, item, group, context) : featuresOf(map, item, group, context),
    );
  }
  return drawn;
};

const collection = (features: Feature[]): FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

const sourcesOf = (drawn: ReadonlyMap<string, ItemFeatures>): Sources => {
  const sources = Object.fromEntries(
    SOURCE_NAMES.map((name) => [name, collection([...drawn.values()].flatMap((f) => f[name]))]),
  ) as Record<SourceName, FeatureCollection>;
  return { ...sources, graphicsPending: [...drawn.values()].some((f) => f.pending) };
};

/** The drawing preview: a few items, drawn afresh. */
export const toSources = (
  map: MapLibreMap,
  items: TakItem[],
  hidden: ReadonlySet<string>,
  now: number,
  /** The map's rotation, so line labels stay readable when it turns. */
  bearing: number,
  units: Units,
): Sources => sourcesOf(pictureOf(map, items, hidden, now, bearing, units, false));

/** A feature's id in its source: the item's uid and its place among that item's features there. */
const featureId = (uid: string, index: number) => `${uid}\u0000${index}`;

const withIds = (uid: string, features: Feature[]) =>
  features.map((f, i) => ({ ...f, id: featureId(uid, i) }));

/**
 * What one source needs to go from `shown` to `drawn`: the features of items
 * that changed or arrived (same ids replace), and ids an item no longer has.
 * Unchanged items are the same object, so they cost nothing.
 */
export const sourceDiff = (
  shown: ReadonlyMap<string, Pick<ItemFeatures, SourceName>>,
  drawn: ReadonlyMap<string, Pick<ItemFeatures, SourceName>>,
  name: SourceName,
) => {
  const remove: string[] = [];
  const add: Feature[] = [];
  for (const [uid, before] of shown) {
    const after = drawn.get(uid);
    if (after === before) continue;
    for (let i = after?.[name].length ?? 0; i < before[name].length; i++)
      remove.push(featureId(uid, i));
  }
  for (const [uid, after] of drawn) {
    if (shown.get(uid) !== after) add.push(...withIds(uid, after[name]));
  }
  return { remove, add };
};

/**
 * Draws the picture onto the `${prefix}-…` sources and keeps it drawn: each
 * redraw works out only the items that changed and sends the map just those,
 * so a position report costs one item, not the whole picture.
 */
export const createPictureDrawer = (map: MapLibreMap, prefix: string) => {
  let shown = new Map<string, ItemFeatures>();
  let started = false;
  return (
    items: TakItem[],
    hidden: ReadonlySet<string>,
    now: number,
    bearing: number,
    units: Units,
  ): { graphicsPending: boolean } => {
    const drawn = pictureOf(map, items, hidden, now, bearing, units, true);
    pruneTactical();
    const source = (name: SourceName) => geoJsonSource(map, `${prefix}-${name}`);
    if (!started) {
      started = true;
      for (const name of SOURCE_NAMES) {
        source(name).setData(
          collection([...drawn].flatMap(([uid, features]) => withIds(uid, features[name]))),
        );
      }
    } else {
      for (const name of SOURCE_NAMES) {
        const diff = sourceDiff(shown, drawn, name);
        if (diff.remove.length || diff.add.length) void source(name).updateData(diff);
      }
    }
    shown = drawn;
    return { graphicsPending: [...drawn.values()].some((f) => f.pending) };
  };
};
