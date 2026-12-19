import { strToU8, zipSync } from "fflate";
import { TM35FIN } from "../coords.ts";
import type { CotEvent, Position, TakColor, TakItem } from "../cot.ts";
import {
  defaultWaypointNames,
  newMarkerEvent,
  newRouteEvent,
  newShapeEvent,
  type ShapeStyle,
} from "../drawing/new-items.ts";
import type { Sender } from "../identity.ts";
import { anchorOf, describeType, hasPosition, labelOf } from "../items.ts";
import { ellipseLine } from "../map/rings.ts";
import { escapeXml } from "../protocol/cot-xml.ts";

/**
 * KML, GPX and GeoJSON overlays as ATAK drawings, and KML from them:
 * placemarks, waypoints and points become spot markers, lines and tracks
 * u-d-f lines, polygons closed u-d-f shapes and GPX routes b-m-r routes,
 * keeping names, descriptions and colours.
 */

export const MAX_FEATURES = 10_000;
const DEFAULT_COLOR = "#ffffff";
const DEFAULT_WEIGHT = 3;

const parseXml = (xml: string): Document => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) throw new Error("Not a readable file");
  return doc;
};

/** Matches by local name, so prefixed (`kml:Placemark`) and default-namespace files read alike. */
const descendants = (root: Document | Element, name: string): Element[] =>
  Array.from(root.getElementsByTagName("*")).filter((el) => el.localName === name);

const child = (parent: Element | undefined, name: string): Element | undefined =>
  parent && Array.from(parent.children).find((el) => el.localName === name);

const childText = (parent: Element | undefined, name: string) =>
  child(parent, name)?.textContent?.trim() ?? "";

/** KML and GPX descriptions are often HTML; remarks are plain text. */
const plainText = (html: string) =>
  html.includes("<")
    ? (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").trim()
    : html;

const isPosition = ([lon, lat]: number[]) =>
  Number.isFinite(lon) &&
  Number.isFinite(lat) &&
  Math.abs(lat as number) <= 90 &&
  Math.abs(lon as number) <= 180;

/** KML's `lon,lat[,alt]` tuples separated by whitespace. */
const kmlCoordinates = (text: string | null | undefined): Position[] =>
  (text ?? "")
    .trim()
    .split(/\s+/)
    .map((tuple) => tuple.split(",").map(Number))
    .filter(isPosition)
    .map(([lon, lat]) => [lon, lat] as Position);

/** KML colours are `aabbggrr` hex. */
const fromKmlColor = (text: string): TakColor | undefined => {
  if (!/^[0-9a-f]{8}$/i.test(text)) return undefined;
  const [a, b, g, r] = (text.match(/../g) as string[]).map((h) => Number.parseInt(h, 16));
  const hex = [r, g, b].map((v) => (v as number).toString(16).padStart(2, "0")).join("");
  return { color: `#${hex}`, opacity: Math.round(((a as number) / 255) * 100) / 100 };
};

const toKmlColor = ({ color, opacity }: TakColor) => {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  const [r, g, b] = [1, 3, 5].map((i) => color.slice(i, i + 2));
  return `${hex(Math.round(opacity * 255))}${b}${g}${r}`;
};

type KmlStyle = { icon?: TakColor; line?: TakColor; width?: number; fill?: TakColor };

/** A placemark's own style, or the shared one it points to (a StyleMap's "normal" style). */
const styleResolver = (doc: Document) => {
  const byId = new Map<string, Element>();
  for (const el of [...descendants(doc, "Style"), ...descendants(doc, "StyleMap")]) {
    const id = el.getAttribute("id");
    if (id) byId.set(id, el);
  }
  const resolve = (url: string, depth = 0): Element | undefined => {
    const el = byId.get(url.replace(/^#/, ""));
    if (el?.localName !== "StyleMap" || depth > 2) return el;
    const normal = Array.from(el.children).find((pair) => childText(pair, "key") === "normal");
    return child(normal, "Style") ?? resolve(childText(normal, "styleUrl"), depth + 1);
  };
  return (placemark: Element): KmlStyle => {
    const style = child(placemark, "Style") ?? resolve(childText(placemark, "styleUrl"));
    const color = (name: string) => fromKmlColor(childText(child(style, name), "color"));
    const fillOff = childText(child(style, "PolyStyle"), "fill") === "0";
    return {
      icon: color("IconStyle"),
      line: color("LineStyle"),
      width: Number(childText(child(style, "LineStyle"), "width")) || undefined,
      fill: fillOff ? undefined : color("PolyStyle"),
    };
  };
};

type Feature =
  | { kind: "marker"; name: string; remarks: string; position: Position; color?: string }
  | { kind: "line" | "polygon"; name: string; remarks: string; points: Position[]; style: KmlStyle }
  | {
      kind: "route";
      name: string;
      remarks: string;
      points: { position: Position; name: string }[];
    };

const toEvents = (features: Feature[], sender: Sender, now: number): CotEvent[] => {
  if (features.length > MAX_FEATURES) throw new Error("Too many features to import");
  return features.map((f) => {
    if (f.kind === "marker") {
      const marker = { ...f, kind: "spot" as const, color: f.color ?? DEFAULT_COLOR };
      return newMarkerEvent(marker, sender, now);
    }
    if (f.kind === "route") {
      const defaults = defaultWaypointNames(f.name, f.points.length);
      const route = {
        ...f,
        color: DEFAULT_COLOR,
        points: f.points.map((p) => p.position),
        waypointNames: f.points.map((p, i) => p.name || (defaults[i] ?? "")),
      };
      return newRouteEvent(route, sender, now);
    }
    const style: ShapeStyle = {
      name: f.name,
      remarks: f.remarks,
      stroke: f.style.line?.color ?? DEFAULT_COLOR,
      strokeWeight: f.style.width ?? DEFAULT_WEIGHT,
      strokeStyle: "solid",
      fillOpacity: f.style.fill?.opacity ?? 0,
      labelsOn: false,
    };
    return newShapeEvent({ kind: f.kind, points: f.points }, style, sender, now);
  });
};

/** A ring without the repeated closing vertex, as newShapeEvent expects a polygon. */
const openRing = (ring: Position[]) => {
  const [first, last] = [ring[0], ring.at(-1)];
  return ring.length > 1 && first?.[0] === last?.[0] && first?.[1] === last?.[1]
    ? ring.slice(0, -1)
    : ring;
};

export const kmlToEvents = (xml: string, sender: Sender, now = Date.now()): CotEvent[] => {
  const doc = parseXml(xml);
  const styleOf = styleResolver(doc);
  const features = descendants(doc, "Placemark").flatMap((placemark): Feature[] => {
    const name = childText(placemark, "name");
    const remarks = plainText(childText(placemark, "description"));
    const style = styleOf(placemark);
    const points = descendants(placemark, "Point").flatMap((point) =>
      kmlCoordinates(child(point, "coordinates")?.textContent).slice(0, 1),
    );
    const lines = descendants(placemark, "LineString")
      .map((line) => kmlCoordinates(child(line, "coordinates")?.textContent))
      .filter((coords) => coords.length >= 2);
    const polygons = descendants(placemark, "Polygon")
      .map((polygon) => {
        const ring = child(child(polygon, "outerBoundaryIs"), "LinearRing");
        return openRing(kmlCoordinates(child(ring, "coordinates")?.textContent));
      })
      .filter((ring) => ring.length >= 3);
    return [
      ...points.map((position) => ({
        kind: "marker" as const,
        name,
        remarks,
        position,
        color: (style.icon ?? style.line)?.color,
      })),
      ...lines.map((points) => ({ kind: "line" as const, name, remarks, points, style })),
      ...polygons.map((points) => ({ kind: "polygon" as const, name, remarks, points, style })),
    ];
  });
  return toEvents(features, sender, now);
};

const gpxPoint = (el: Element): Position | undefined => {
  const position = [Number(el.getAttribute("lon")), Number(el.getAttribute("lat"))];
  return isPosition(position) ? (position as Position) : undefined;
};

const gpxRemarks = (el: Element) => plainText(childText(el, "desc") || childText(el, "cmt"));

export const gpxToEvents = (xml: string, sender: Sender, now = Date.now()): CotEvent[] => {
  const doc = parseXml(xml);
  const noStyle: KmlStyle = {};
  const waypoints = descendants(doc, "wpt").flatMap((wpt): Feature[] => {
    const position = gpxPoint(wpt);
    return position
      ? [{ kind: "marker", name: childText(wpt, "name"), remarks: gpxRemarks(wpt), position }]
      : [];
  });
  const tracks = descendants(doc, "trk").flatMap((trk): Feature[] => {
    const segments = descendants(trk, "trkseg")
      .map((seg) =>
        descendants(seg, "trkpt")
          .map(gpxPoint)
          .filter((p) => p !== undefined),
      )
      .filter((points) => points.length >= 2);
    const name = childText(trk, "name");
    return segments.map((points, i) => ({
      kind: "line",
      name: segments.length > 1 ? `${name} ${i + 1}` : name,
      remarks: gpxRemarks(trk),
      points,
      style: noStyle,
    }));
  });
  const routes = descendants(doc, "rte").flatMap((rte): Feature[] => {
    const points = descendants(rte, "rtept").flatMap((pt) => {
      const position = gpxPoint(pt);
      return position ? [{ position, name: childText(pt, "name") }] : [];
    });
    return points.length >= 2
      ? [{ kind: "route", name: childText(rte, "name"), remarks: gpxRemarks(rte), points }]
      : [];
  });
  return toEvents([...waypoints, ...tracks, ...routes], sender, now);
};

type GeoJsonGeometry = { type?: unknown; coordinates?: unknown; geometries?: unknown };
type GeoJsonFeature = { geometry?: GeoJsonGeometry | null; properties?: unknown };
type Project = (xy: [number, number]) => number[];

const NAME_PROPERTIES = ["name", "title", "Name", "NAME", "label"];
/** simplestyle-spec's fill opacity when a feature sets a fill colour alone. */
const SIMPLESTYLE_FILL_OPACITY = 0.6;
const WGS84_EPSG = new Set(["4326", "4258", "CRS84"]);

/** The legacy `crs` member; RFC 7946 GeoJSON is always WGS84. */
const crsProjection = (crs: unknown): Project => {
  const name = (crs as { properties?: { name?: unknown } } | undefined)?.properties?.name;
  if (typeof name !== "string") return (xy) => xy;
  const code = name.match(/(\d+|CRS84)$/)?.[1] ?? "";
  if (WGS84_EPSG.has(code)) return (xy) => xy;
  if (code === "3067") return (xy) => TM35FIN.inverse(xy);
  throw new Error(`Unsupported coordinate system ${name}; export the file as WGS84`);
};

const hexColor = (value: unknown): string | undefined => {
  const hex = typeof value === "string" ? value.replace(/^#/, "").toLowerCase() : "";
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${[...hex].map((c) => c + c).join("")}`;
  return undefined;
};

const simplestyle = (props: Record<string, unknown>): KmlStyle => {
  const line = hexColor(props.stroke);
  const fill = hexColor(props.fill);
  const fillOpacity = Number(props["fill-opacity"] ?? SIMPLESTYLE_FILL_OPACITY);
  const filled = fill !== undefined || props["fill-opacity"] !== undefined;
  const icon = hexColor(props["marker-color"]);
  return {
    icon: icon ? { color: icon, opacity: 1 } : undefined,
    line: line ? { color: line, opacity: 1 } : undefined,
    width: Number(props["stroke-width"]) || undefined,
    fill:
      filled && Number.isFinite(fillOpacity)
        ? { color: fill ?? line ?? DEFAULT_COLOR, opacity: Math.min(Math.max(fillOpacity, 0), 1) }
        : undefined,
  };
};

const geoJsonFeatures = (root: unknown): GeoJsonFeature[] => {
  const { type, features } = (root ?? {}) as { type?: unknown; features?: unknown };
  if (type === "FeatureCollection" && Array.isArray(features)) return features;
  if (type === "Feature") return [root as GeoJsonFeature];
  if (typeof type === "string") return [{ geometry: root as GeoJsonGeometry }];
  throw new Error("Not a GeoJSON file");
};

const geometryFeatures = (
  geometry: GeoJsonGeometry | null | undefined,
  project: Project,
  base: { name: string; remarks: string; style: KmlStyle },
): Feature[] => {
  const position = (c: unknown): Position[] => {
    const lonLat = Array.isArray(c) && c.length >= 2 ? project([Number(c[0]), Number(c[1])]) : [];
    return isPosition(lonLat) ? [lonLat.slice(0, 2) as Position] : [];
  };
  const positions = (c: unknown) => (Array.isArray(c) ? c.flatMap(position) : []);
  const list = (c: unknown): unknown[] => (Array.isArray(c) ? c : []);
  const marker = (p: Position): Feature => ({
    kind: "marker",
    ...base,
    position: p,
    color: base.style.icon?.color,
  });
  const line = (c: unknown): Feature[] => {
    const points = positions(c);
    return points.length >= 2 ? [{ kind: "line", ...base, points }] : [];
  };
  // Holes are dropped: ATAK shapes are single rings.
  const polygon = (rings: unknown): Feature[] => {
    const points = openRing(positions(list(rings)[0]));
    return points.length >= 3 ? [{ kind: "polygon", ...base, points }] : [];
  };
  const { coordinates } = geometry ?? {};
  switch (geometry?.type) {
    case "Point":
      return position(coordinates).map(marker);
    case "MultiPoint":
      return positions(coordinates).map(marker);
    case "LineString":
      return line(coordinates);
    case "MultiLineString":
      return list(coordinates).flatMap(line);
    case "Polygon":
      return polygon(coordinates);
    case "MultiPolygon":
      return list(coordinates).flatMap(polygon);
    case "GeometryCollection":
      return list(geometry.geometries).flatMap((g) =>
        geometryFeatures(g as GeoJsonGeometry, project, base),
      );
    default:
      return [];
  }
};

/**
 * GeoJSON features as ATAK drawings, named from the usual name properties and
 * styled by the simplestyle-spec properties ATAK can show.
 */
export const geojsonToEvents = (
  geojson: string | object,
  sender: Sender,
  now = Date.now(),
): CotEvent[] => {
  let root: unknown = geojson;
  if (typeof geojson === "string") {
    try {
      root = JSON.parse(geojson);
    } catch {
      throw new Error("Not a readable file");
    }
  }
  const project = crsProjection((root as { crs?: unknown } | null)?.crs);
  const features = geoJsonFeatures(root).flatMap((feature) => {
    const props = (feature?.properties ?? {}) as Record<string, unknown>;
    const name = NAME_PROPERTIES.map((key) => props[key]).find(
      (value) => (typeof value === "string" && value.trim()) || typeof value === "number",
    );
    const description = typeof props.description === "string" ? props.description : "";
    const base = {
      name: String(name ?? "").trim(),
      remarks: plainText(description.trim()),
      style: simplestyle(props),
    };
    return geometryFeatures(feature?.geometry, project, base);
  });
  return toEvents(features, sender, now);
};

const kmlCoords = (positions: Position[]) =>
  positions.map(([lon, lat]) => `${lon},${lat}`).join(" ");

const kmlGeometry = (item: TakItem): string => {
  const ring = (positions: Position[]) =>
    `<Polygon><outerBoundaryIs><LinearRing><coordinates>${kmlCoords(positions)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  const { geometry } = item;
  if (item.ellipse) return ring(ellipseLine(item.geometry.coordinates as Position, item.ellipse));
  if (geometry.type === "Point")
    return `<Point><coordinates>${kmlCoords([geometry.coordinates])}</coordinates></Point>`;
  if (geometry.type === "LineString")
    return `<LineString><coordinates>${kmlCoords(geometry.coordinates)}</coordinates></LineString>`;
  return ring(geometry.coordinates[0] ?? []);
};

const kmlStyle = (item: TakItem) => {
  const stroke = item.stroke && toKmlColor(item.stroke);
  if (!stroke) return "";
  const fill = item.fill ? toKmlColor(item.fill) : undefined;
  return `<Style><IconStyle><color>${stroke}</color></IconStyle><LineStyle><color>${stroke}</color><width>${item.strokeWidth ?? DEFAULT_WEIGHT}</width></LineStyle><PolyStyle>${fill ? `<color>${fill}</color>` : "<fill>0</fill>"}</PolyStyle></Style>`;
};

/** The items as one KML document, readable by Google Earth, QGIS and ATAK. */
export const itemsToKml = (name: string, items: TakItem[]): string => {
  const placemarks = items
    .map(
      (item) =>
        `<Placemark><name>${escapeXml(item.callsign ?? item.uid)}</name>${item.remarks ? `<description>${escapeXml(item.remarks)}</description>` : ""}${kmlStyle(item)}${kmlGeometry(item)}</Placemark>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${escapeXml(name)}</name>${placemarks}</Document></kml>`;
};

export const kmlBlob = (name: string, items: TakItem[]) =>
  new Blob([itemsToKml(name, items)], { type: "application/vnd.google-earth.kml+xml" });

/** Google Earth's packaging of the same KML: `doc.kml` in a zip. */
export const kmzBlob = (name: string, items: TakItem[]) =>
  new Blob([zipSync({ "doc.kml": strToU8(itemsToKml(name, items)) }).slice()], {
    type: "application/vnd.google-earth.kmz",
  });

const gpxElementAt = (tag: string, [lon, lat]: Position, inner = "") =>
  `<${tag} lat="${lat}" lon="${lon}">${inner}</${tag}>`;

const gpxNamed = (item: TakItem) =>
  `<name>${escapeXml(labelOf(item))}</name>${item.remarks ? `<desc>${escapeXml(item.remarks)}</desc>` : ""}`;

/** The outline ATAK writes for a shape: an ellipse's points, or the ring as drawn. */
const outline = (item: TakItem): Position[] => {
  if (item.ellipse) return ellipseLine(item.geometry.coordinates as Position, item.ellipse);
  const { geometry } = item;
  if (geometry.type === "LineString") return geometry.coordinates;
  if (geometry.type === "Polygon") return geometry.coordinates[0] ?? [];
  return [];
};

/** As ATAK's GPX export: markers as waypoints, routes as routes, lines and shapes as tracks. */
const gpxElement = (item: TakItem): { wpt?: string; rte?: string; trk?: string } => {
  const { geometry } = item;
  if (geometry.type === "Point" && !item.ellipse)
    return { wpt: gpxElementAt("wpt", geometry.coordinates, gpxNamed(item)) };
  if (item.type === "b-m-r" && geometry.type === "LineString")
    return {
      rte: `<rte>${gpxNamed(item)}${geometry.coordinates.map((p) => gpxElementAt("rtept", p)).join("")}</rte>`,
    };
  const points = outline(item);
  return {
    trk: `<trk>${gpxNamed(item)}<trkseg>${points.map((p) => gpxElementAt("trkpt", p)).join("")}</trkseg></trk>`,
  };
};

export const itemsToGpx = (name: string, items: TakItem[]): string => {
  const parts = items.map(gpxElement);
  // GPX 1.1 orders waypoints, then routes, then tracks.
  const body = (["wpt", "rte", "trk"] as const)
    .flatMap((kind) => parts.flatMap((part) => part[kind] ?? []))
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="BattleLog" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${escapeXml(name)}</name></metadata>${body}</gpx>`;
};

export const gpxBlob = (name: string, items: TakItem[]) =>
  new Blob([itemsToGpx(name, items)], { type: "application/gpx+xml" });

const CSV_HEADER = ["Name", "Type", "Latitude", "Longitude", "Height (m HAE)", "Remarks", "UID"];

/** RFC 4180 quoting; text led by = + - @ is defused so a spreadsheet doesn't run it as a formula. */
const csvField = (value: string) => {
  const formula = /^[=+\-@\t\r]/.test(value) && Number.isNaN(Number(value));
  const safe = formula ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** One row per item at its anchor point: the marker, a shape's centre, a line's first point. */
export const itemsToCsv = (items: TakItem[]): string =>
  [
    CSV_HEADER,
    ...items.filter(hasPosition).map((item) => {
      const [lon, lat] = anchorOf(item);
      return [
        labelOf(item),
        describeType(item),
        lat.toFixed(6),
        lon.toFixed(6),
        item.hae === undefined ? "" : String(Math.round(item.hae)),
        item.remarks ?? "",
        item.uid,
      ];
    }),
  ]
    .map((row) => row.map(csvField).join(","))
    .join("\r\n");

export const csvBlob = (items: TakItem[]) => new Blob([itemsToCsv(items)], { type: "text/csv" });
