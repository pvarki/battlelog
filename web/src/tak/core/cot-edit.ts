import { childNamed } from "../protocol/cot-event.ts";
import { escapeXml } from "../protocol/cot-xml.ts";
import type { CotEvent, Geofence, TakItem } from "./cot.ts";

/**
 * Changes to TAK items as new CoT events, nothing sent. An edit rewrites only
 * the detail elements it is about and sends everything else back verbatim, so
 * other clients' extensions survive.
 */

const parseDetail = (xml: string) =>
  new DOMParser().parseFromString(`<detail>${xml}</detail>`, "application/xml");

const serializeChildren = (detail: Element) => {
  const serializer = new XMLSerializer();
  return Array.from(detail.childNodes)
    .map((n) => serializer.serializeToString(n))
    .join("");
};

/** The element `name` directly under detail, created when missing. */
export const ensureChild = (detail: Element, name: string): Element => {
  const existing = childNamed(detail, name);
  if (existing) return existing;
  const created = detail.ownerDocument.createElementNS(null, name);
  detail.appendChild(created);
  return created;
};

const DAY_MS = 86_400_000;
// What ATAK gives an item it re-sends: shapes a day, markers a year.
const lifetimeOf = (type: string) =>
  type.startsWith("u-d-") || type === "b-m-r" ? DAY_MS : 365 * DAY_MS;

// Further apart than `isStoredAs` tolerates, so the read-back can tell the write from what it changed.
const WRITE_STEP_MS = 1_000;

/**
 * When a write about `item` is dated: now, or a second after the item when
 * its sender's clock runs ahead of ours, since every client keeps the newest
 * copy and an older-dated write would lose to the one it changes.
 */
export const writeTime = (item: Pick<TakItem, "time">, now = Date.now()) =>
  Math.max(now, item.time + WRITE_STEP_MS);

/**
 * The item's event re-issued now with `edit` applied to its detail; uid,
 * creator links and markings stay as they arrived, like ATAK does.
 */
export const editEvent = (
  item: TakItem,
  edit: (detail: Element) => void,
  now = Date.now(),
): CotEvent => {
  const doc = parseDetail(item.event.detail);
  edit(doc.documentElement);
  const at = writeTime(item, now);
  return {
    ...item.event,
    time: at,
    start: at,
    stale: at + lifetimeOf(item.type),
    detail: serializeChildren(doc.documentElement),
  };
};

const UNKNOWN = 9_999_999;
const DELETE_LIFETIME_MS = 60_000;

/**
 * Removes the item from every TAK client. ATAK sends its delete under the
 * item's own uid (CoTAutoBroadcaster), so TAK's latest copy of the uid becomes
 * the delete and late joiners don't get the item back; markings stay so it
 * reaches whoever received the item.
 */
export const deleteEvent = (item: TakItem, now = Date.now()): CotEvent => {
  const at = writeTime(item, now);
  return {
    ...item.event,
    type: "t-x-d-d",
    how: "h-g-i-g-o",
    time: at,
    start: at,
    stale: at + DELETE_LIFETIME_MS,
    lat: 0,
    lon: 0,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    detail: `<link uid="${escapeXml(item.uid)}" relation="none" type="${escapeXml(item.type)}"/><__forcedelete/>`,
  };
};

export const setCallsign = (detail: Element, callsign: string) =>
  ensureChild(detail, "contact").setAttribute("callsign", callsign);

export const setRemarks = (detail: Element, remarks: string) => {
  ensureChild(detail, "remarks").textContent = remarks;
};

// ponytail: 80 km is ATAK's default reach for a new fence as remembered, unverified against its source.
const DEFAULT_BOUNDING_SPHERE_M = 80_000;

/** Makes the shape a fence, or no longer one; attributes this app doesn't edit stay as they were. */
export const setGeofence = (detail: Element, fence: Geofence | undefined) => {
  const existing = childNamed(detail, "__geofence");
  if (!fence) return existing?.remove();
  const el = existing ?? ensureChild(detail, "__geofence");
  if (!existing) {
    el.setAttribute("elevationMonitored", "false");
    el.setAttribute("minElevation", "");
    el.setAttribute("maxElevation", "");
    el.setAttribute("boundingSphere", String(DEFAULT_BOUNDING_SPHERE_M));
  }
  el.setAttribute("trigger", fence.trigger);
  el.setAttribute("monitor", fence.monitor);
  el.setAttribute("tracking", String(fence.tracking));
};

/** The symbol code in both places ATAK reads it from, so every client redraws it. */
export const setSymbol = (detail: Element, sidc: string) => {
  ensureChild(detail, "__milicon").setAttribute("id", sidc);
  ensureChild(detail, "__milsym").setAttribute("id", sidc);
};

/**
 * TAK's latest copy is this very write, not just something newer from someone
 * else. Within a second, in case TAK keeps times less precisely than we send them.
 */
export const isStoredAs = (stored: CotEvent | undefined, event: CotEvent) =>
  !!stored && Math.abs(stored.time - event.time) < 1_000 && stored.type === event.type;
