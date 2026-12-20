import type { Position, TakItem } from "../cot.ts";
import { bearing, destination, distance } from "../geo.ts";
import { itemsToKml } from "../plans/overlay-files.ts";
import { escapeXml } from "../protocol/cot-xml.ts";

/** ATAK's `Route.RouteMethod` and `Route.RouteDirection`, as written to `<link_attr>`. */
export const ROUTE_METHODS = ["Driving", "Walking", "Flying", "Swimming", "Watercraft"] as const;
export const ROUTE_DIRECTIONS = ["Infil", "Exfil"] as const;
export type RouteMethod = (typeof ROUTE_METHODS)[number];
export type RouteDirection = (typeof ROUTE_DIRECTIONS)[number];

/** A named point of the route (ATAK's `b-m-p-w`); `index` is its place among all the route's points. */
export type Checkpoint = { uid: string; name: string; position: Position; index: number };

/** A checkpoint with the leg that reaches it: along the line from the one before, and the running total. */
export type CheckpointLeg = Checkpoint & {
  leg: number;
  bearing: number | undefined;
  total: number;
};

export type Route = {
  method: RouteMethod;
  direction: RouteDirection;
  /** Every point of the line in order, unnamed control points included. */
  points: Position[];
  checkpoints: CheckpointLeg[];
  length: number;
};

const CHECKPOINT = "b-m-p-w";

const pointLinks = (detail: Element) =>
  Array.from(detail.children).filter((el) => el.tagName === "link" && el.hasAttribute("point"));

const positionOf = (link: Element): Position | undefined => {
  const [lat, lon] = (link.getAttribute("point") ?? "").split(",").map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lon as number, lat as number] : undefined;
};

const isCheckpoint = (link: Element) =>
  !!link.getAttribute("type")?.startsWith(CHECKPOINT) && !!link.getAttribute("callsign");

const linkAttr = (detail: Element) =>
  Array.from(detail.children).find((el) => el.tagName === "link_attr");

const oneOf = <T extends string>(
  values: readonly T[],
  value: string | null | undefined,
  fallback: T,
) => values.find((v) => v === value) ?? fallback;

const pathLength = (points: Position[]) =>
  points.slice(1).reduce((sum, p, i) => sum + distance(points[i] as Position, p), 0);

/** The route as ATAK's route details show it; undefined for anything that isn't a readable route. */
export const routeOf = (item: TakItem): Route | undefined => {
  if (item.type !== "b-m-r") return undefined;
  const doc = new DOMParser().parseFromString(
    `<detail>${item.event.detail}</detail>`,
    "application/xml",
  );
  if (doc.getElementsByTagName("parsererror").length > 0) return undefined;
  const detail = doc.documentElement;
  const links = pointLinks(detail).flatMap((link) => {
    const position = positionOf(link);
    return position ? [{ link, position }] : [];
  });
  const points = links.map((l) => l.position);
  const attr = linkAttr(detail);
  let previous: Checkpoint | undefined;
  let total = 0;
  const checkpoints = links.flatMap(({ link, position }, index): CheckpointLeg[] => {
    if (!isCheckpoint(link)) return [];
    const checkpoint = {
      uid: link.getAttribute("uid") ?? String(index),
      name: link.getAttribute("callsign") ?? "",
      position,
      index,
    };
    const leg = previous ? pathLength(points.slice(previous.index, index + 1)) : 0;
    total += leg;
    const legBearing = previous ? bearing(previous.position, position) : undefined;
    previous = checkpoint;
    return [{ ...checkpoint, leg, bearing: legBearing, total }];
  });
  return {
    method: oneOf(ROUTE_METHODS, attr?.getAttribute("method"), "Driving"),
    direction: oneOf(ROUTE_DIRECTIONS, attr?.getAttribute("direction"), "Infil"),
    points,
    checkpoints,
    length: pathLength(points),
  };
};

/** Sets ATAK's route method or direction on `<link_attr>`; direction is a label, it doesn't reorder points. */
export const setRouteAttr = (
  detail: Element,
  name: "method" | "direction",
  value: RouteMethod | RouteDirection,
) => {
  let attr = linkAttr(detail);
  if (!attr) {
    attr = detail.ownerDocument.createElementNS(null, "link_attr");
    detail.appendChild(attr);
  }
  attr.setAttribute(name, value);
};

const linkByUid = (detail: Element, uid: string) =>
  pointLinks(detail).find((l) => l.getAttribute("uid") === uid);

export const renameCheckpoint = (detail: Element, uid: string, name: string) =>
  linkByUid(detail, uid)?.setAttribute("callsign", name);

/** Swaps the checkpoint with its named neighbour before (-1) or after (+1); control points stay where they are. */
export const moveCheckpoint = (detail: Element, uid: string, step: -1 | 1) => {
  const named = pointLinks(detail).filter(isCheckpoint);
  const at = named.findIndex((l) => l.getAttribute("uid") === uid);
  const [a, b] = [named[at], named[at + step]];
  if (!a || !b) return;
  const slot = detail.ownerDocument.createComment("");
  detail.replaceChild(slot, a);
  detail.replaceChild(a, b);
  detail.replaceChild(b, slot);
};

/** Turns the route around: every point, named or not, in the opposite order. */
export const reverseRoute = (detail: Element) => {
  const links = pointLinks(detail);
  const slots = links.map((link) => {
    const slot = detail.ownerDocument.createComment("");
    detail.replaceChild(slot, link);
    return slot;
  });
  slots.forEach((slot, i) => detail.replaceChild(links[links.length - 1 - i] as Element, slot));
};

/**
 * Adds a checkpoint halfway along the first segment after `afterUid`, named
 * with ATAK's prefix and the next free number; returns its uid.
 */
export const insertCheckpoint = (detail: Element, afterUid: string): string | undefined => {
  const links = pointLinks(detail);
  const at = links.findIndex((l) => l.getAttribute("uid") === afterUid);
  const [from, to] = [links[at], links[at + 1]].map((l) => l && positionOf(l));
  if (!from || !to) return undefined;
  const [lon, lat] = destination(from, distance(from, to) / 2, bearing(from, to)).map(
    (d) => Math.round(d * 1e7) / 1e7,
  );
  const prefix = linkAttr(detail)?.getAttribute("prefix") || "CP";
  const taken = new Set(links.map((l) => l.getAttribute("callsign")));
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n++;
  const uid = crypto.randomUUID();
  const link = detail.ownerDocument.createElementNS(null, "link");
  for (const [name, value] of [
    ["uid", uid],
    ["callsign", `${prefix}${n}`],
    ["type", CHECKPOINT],
    ["point", `${lat},${lon}`],
    ["remarks", ""],
    ["relation", "c"],
  ])
    link.setAttribute(name as string, value as string);
  detail.insertBefore(link, links[at + 1] as Element);
  return uid;
};

/** ATAK's GPX route export (`RouteGpxIO.toGpx`): every point as `<rtept>`, checkpoints also as `<wpt>`. */
export const routeToGpx = (name: string, route: Route): string => {
  const point = (tag: string, [lon, lat]: Position, inner = "") =>
    `<${tag} lat="${lat}" lon="${lon}">${inner}</${tag}>`;
  const wpts = route.checkpoints
    .map((c) =>
      point("wpt", c.position, `<name>${escapeXml(c.name)}</name><desc>${escapeXml(c.uid)}</desc>`),
    )
    .join("");
  const rtepts = route.points.map((p) => point("rtept", p)).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="BattleOps" xmlns="http://www.topografix.com/GPX/1/1">${wpts}<rte><name>${escapeXml(name)}</name><type>${route.method} ${route.direction}</type>${rtepts}</rte></gpx>`;
};

/** The route's line in its colour, with a placemark per checkpoint, as ATAK's KML export writes it. */
export const routeToKml = (item: TakItem, name: string, route: Route): string =>
  itemsToKml(name, [
    { ...item, callsign: name, geometry: { type: "LineString", coordinates: route.points } },
    ...route.checkpoints.map((c): TakItem => ({
      ...item,
      uid: c.uid,
      callsign: c.name,
      remarks: undefined,
      geometry: { type: "Point", coordinates: c.position },
    })),
  ]);
