import type { TakChange, TakItem } from "./cot.ts";
import { compareCards, CORRIDOR_SHAPE } from "./protocol/corridor-card.ts";
import { withCardOf } from "./protocol/corridor-detail.ts";
import { mergeTrack, type TrackPoint } from "./tracks.ts";

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What phones make of an event whose area data loses to the copy held: they apply its shape and ignore its
 * area data. The event with the held area data put back, or undefined when it can't be read as that (an
 * event that is no closed drawing of an area).
 */
const withHeldCard = (held: TakItem, incoming: TakItem): TakItem | undefined => {
  if (!held.corridor || incoming.type !== CORRIDOR_SHAPE || incoming.geometry.type !== "Polygon")
    return undefined;
  const event = withCardOf(incoming.event, held.event);
  return event && { ...incoming, corridor: held.corridor, event };
};

/**
 * The copy the picture keeps when `incoming` reaches a uid it holds, or undefined to keep `held` as it is.
 * Phones order two copies of an area by its area data alone: the later `mod` wins, then the greater
 * canonical text, whatever the events' times. The same area data in a newer event is no loser, as that
 * event may carry a moved corner; and area data that loses (or can't be read) still lets a newer event's
 * shape through, with the held area data kept. Anything else is the newest event.
 */
const settle = (held: TakItem | undefined, incoming: TakItem): TakItem | undefined => {
  if (!held) return incoming;
  const order =
    held.corridor && incoming.corridor ? compareCards(incoming.corridor, held.corridor) : undefined;
  if (order !== undefined && order > 0) return incoming;
  if (held.time >= incoming.time) return undefined;
  return !held.corridor || order === 0 ? incoming : withHeldCard(held, incoming);
};

/**
 * The current TAK picture, keyed by CoT uid. The live stream and the archive
 * backfill arrive in any order, so the newest `time` wins, and deletes leave a
 * tombstone that stops an older replayed copy from resurrecting the item.
 *
 * Changes apply at once but listeners hear about them at most every
 * `notifyDelayMs`: drone telemetry alone is several updates a second, and
 * neither the map nor React needs to redraw that often.
 *
 * Items that move also get a track: their recent positions, bounded by
 * `mergeTrack`.
 *
 * Every uid whose item, marks or track changed is remembered until
 * `takeDirty`, so the picture can be saved without listening to React's
 * notifications: mark-only changes never notify.
 */
export const createTakStore = ({
  maxItems = 20_000,
  /** Per kind: deletes and disconnects each; anyone on TAK can send them for made-up uids. */
  maxMarks = 20_000,
  staleGraceMs = DAY_MS,
  /** Delete/offline marks must outlive the archive replay, or a reconnect resurrects deleted items. */
  markRetentionMs = 8 * DAY_MS,
  notifyDelayMs = 250,
}: {
  maxItems?: number;
  maxMarks?: number;
  staleGraceMs?: number;
  markRetentionMs?: number;
  notifyDelayMs?: number;
} = {}) => {
  const items = new Map<string, TakItem>();
  const tombstones = new Map<string, number>();
  const disconnects = new Map<string, number>();
  const tracks = new Map<string, TrackPoint[]>();
  const listeners = new Set<() => void>();
  let snapshot: TakItem[] = [];
  let tracksSnapshot: ReadonlyMap<string, TrackPoint[]> = new Map();
  let notifyTimer: ReturnType<typeof setTimeout> | undefined;
  const dirty = new Set<string>();

  const flush = () => {
    clearTimeout(notifyTimer);
    notifyTimer = undefined;
    snapshot = [...items.values()];
    tracksSnapshot = new Map(tracks);
    for (const listener of listeners) listener();
  };

  const changed = () => {
    notifyTimer ??= setTimeout(flush, notifyDelayMs);
  };

  // ponytail: O(n) scan per overflow; fine at the cap, index by time if eviction becomes routine.
  const evictOldest = () => {
    let oldest: TakItem | undefined;
    for (const item of items.values()) {
      if (!oldest || item.time < oldest.time) oldest = item;
    }
    if (oldest) {
      dirty.add(oldest.uid);
      items.delete(oldest.uid);
      tracks.delete(oldest.uid);
    }
  };

  // Trimming a tenth at a time sorts once per flood of marks, not once per mark.
  const trimMarks = (marks: Map<string, number>) => {
    if (marks.size <= maxMarks) return;
    const keep = Math.ceil(maxMarks * 0.9);
    const oldest = [...marks].sort((a, b) => a[1] - b[1]).slice(0, marks.size - keep);
    for (const [uid] of oldest) {
      marks.delete(uid);
      dirty.add(uid);
    }
  };

  const addToTrack = (uid: string, points: TrackPoint[], now: number) => {
    const before = tracks.get(uid);
    const merged = mergeTrack(before ?? [], points, now);
    // The same points keep the same array: the map redraws only trails whose array changed.
    const unchanged =
      before && merged.length === before.length && merged.every((p, i) => p === before[i]);
    if (unchanged) return;
    if (merged.length !== (before?.length ?? 0) || merged.at(-1) !== before?.at(-1)) dirty.add(uid);
    if (merged.length) tracks.set(uid, merged);
    else tracks.delete(uid);
  };

  const apply = (change: TakChange) => {
    if (change.kind !== "upsert") dirty.add(change.uid);
    if (change.kind === "offline") {
      disconnects.set(change.uid, Math.max(change.time, disconnects.get(change.uid) ?? 0));
      trimMarks(disconnects);
      const current = items.get(change.uid);
      if (current && !current.offline && current.time <= change.time) {
        items.set(change.uid, { ...current, offline: true });
        changed();
      }
      return;
    }
    if (change.kind === "delete") {
      const before = tombstones.get(change.uid) ?? 0;
      tombstones.set(change.uid, Math.max(change.time, before));
      trimMarks(tombstones);
      const current = items.get(change.uid);
      if (current && current.time <= change.time) {
        items.delete(change.uid);
        tracks.delete(change.uid);
        changed();
      } else if (change.time > before) {
        // No live copy, but a mission's copy may be on the map, and `deletedAt` hides it.
        changed();
      }
      return;
    }
    const incoming = change.item;
    if ((tombstones.get(incoming.uid) ?? Number.NEGATIVE_INFINITY) >= incoming.time) return;
    const current = items.get(incoming.uid);
    const item = settle(current, incoming);
    if (!item) return;
    if (current?.geometry.type === "Point" && item.geometry.type === "Point" && !item.ellipse) {
      const [from, to] = [current.geometry.coordinates, item.geometry.coordinates];
      if (tracks.has(item.uid) || from[0] !== to[0] || from[1] !== to[1]) {
        addToTrack(
          item.uid,
          [
            { position: from, time: current.time },
            { position: to, time: item.time },
          ],
          item.time,
        );
      }
    }
    const offline = (disconnects.get(item.uid) ?? Number.NEGATIVE_INFINITY) >= item.time;
    dirty.add(item.uid);
    items.set(item.uid, offline ? { ...item, offline: true } : item);
    if (items.size > maxItems) evictOldest();
    changed();
  };

  /** Stale items stay (shown greyed) for a grace period, then go. */
  const sweep = (now = Date.now()) => {
    for (const item of items.values()) {
      if (item.stale + staleGraceMs < now) {
        dirty.add(item.uid);
        items.delete(item.uid);
        tracks.delete(item.uid);
        changed();
      }
    }
    const hadTracks = tracks.size > 0;
    for (const uid of tracks.keys()) addToTrack(uid, [], now);
    if (hadTracks) changed();
    for (const marks of [tombstones, disconnects]) {
      for (const [uid, at] of marks) {
        if (at + markRetentionMs < now) {
          marks.delete(uid);
          dirty.add(uid);
        }
      }
    }
  };

  /** Everything kept about `uid`, or undefined when nothing is. */
  const recordOf = (uid: string): StoredUid | undefined => {
    const record: StoredUid = {
      uid,
      item: items.get(uid),
      tombstone: tombstones.get(uid),
      disconnect: disconnects.get(uid),
      track: tracks.get(uid),
    };
    const kept = record.item || record.tombstone || record.disconnect || record.track;
    return kept ? record : undefined;
  };

  /** Puts back a saved picture. Newer state already here wins, and nothing restored counts as dirty. */
  const restore = (records: StoredUid[], now = Date.now()) => {
    for (const { uid, item, tombstone, disconnect, track } of records) {
      if (tombstone) tombstones.set(uid, Math.max(tombstone, tombstones.get(uid) ?? 0));
      if (disconnect) disconnects.set(uid, Math.max(disconnect, disconnects.get(uid) ?? 0));
      const tomb = tombstones.get(uid) ?? Number.NEGATIVE_INFINITY;
      const existing = items.get(uid);
      if (existing && tomb >= existing.time) {
        items.delete(uid);
        tracks.delete(uid);
      }
      const settled = item && item.time > tomb ? settle(items.get(uid), item) : undefined;
      if (settled) items.set(uid, settled);
      const live = items.get(uid);
      const disc = disconnects.get(uid) ?? Number.NEGATIVE_INFINITY;
      if (live && !live.offline && disc >= live.time) {
        items.set(uid, { ...live, offline: true });
      }
      if (track && items.has(uid) && !tracks.has(uid)) tracks.set(uid, track);
    }
    while (items.size > maxItems) evictOldest();
    trimMarks(tombstones);
    trimMarks(disconnects);
    sweep(now);
    changed();
  };

  return {
    apply,
    sweep,
    restore,
    recordOf,
    /** The uids changed since the last call; the caller saves them or hands them back with `markDirty`. */
    takeDirty: (): string[] => {
      const uids = [...dirty];
      dirty.clear();
      return uids;
    },
    /** Everything the store keeps counts as changed, so the next save writes the whole picture. */
    markAllDirty: () => {
      for (const marks of [items, tombstones, disconnects, tracks]) {
        for (const uid of marks.keys()) dirty.add(uid);
      }
    },
    markDirty: (uids: string[]) => {
      for (const uid of uids) dirty.add(uid);
    },
    /** Earlier positions of `uid`, e.g. from TAK's history of it. */
    addTrack: (uid: string, points: TrackPoint[]) => {
      addToTrack(uid, points, Date.now());
      changed();
    },
    /** Delivers pending changes now instead of at the next notify tick. */
    flush,
    get: (uid: string) => items.get(uid),
    /** When `uid` was last deleted, if it was. */
    deletedAt: (uid: string) => tombstones.get(uid),
    /** Stable between notifications, as `useSyncExternalStore` requires. */
    getSnapshot: () => snapshot,
    /** Tracks by uid, stable between notifications. */
    getTracks: () => tracksSnapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export type TakStore = ReturnType<typeof createTakStore>;

/** What the store keeps about one uid, as saved between visits. */
export type StoredUid = {
  uid: string;
  item?: TakItem;
  tombstone?: number;
  disconnect?: number;
  track?: TrackPoint[];
};
