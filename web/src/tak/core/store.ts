import { createListeners } from "../../listeners.ts";
import type { TakChange, TakItem } from "./cot.ts";
import { mergeTrack, type TrackPoint } from "./tracks.ts";

export const DAY_MS = 24 * 60 * 60 * 1000;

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
  const changes = createListeners();
  let snapshot: TakItem[] = [];
  let tracksSnapshot: ReadonlyMap<string, TrackPoint[]> = new Map();
  let notifyTimer: ReturnType<typeof setTimeout> | undefined;
  const dirty = new Set<string>();

  const flush = () => {
    clearTimeout(notifyTimer);
    notifyTimer = undefined;
    snapshot = [...items.values()];
    tracksSnapshot = new Map(tracks);
    changes.notify();
  };

  const changed = () => {
    notifyTimer ??= setTimeout(flush, notifyDelayMs);
  };

  // The oldest would be the long-lived markers and drawings, gone for good once backfill passed
  // them; what goes stale soonest is on its way out anyway.
  // ponytail: O(n) scan per overflow; fine at the cap, index by stale if eviction becomes routine.
  const evictSoonestStale = () => {
    let soonest: TakItem | undefined;
    for (const item of items.values()) {
      if (!soonest || item.stale < soonest.stale) soonest = item;
    }
    if (soonest) {
      dirty.add(soonest.uid);
      items.delete(soonest.uid);
      tracks.delete(soonest.uid);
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
    const { item } = change;
    if ((tombstones.get(item.uid) ?? Number.NEGATIVE_INFINITY) >= item.time) return;
    const current = items.get(item.uid);
    if (current && current.time >= item.time) return;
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
    if (items.size > maxItems) evictSoonestStale();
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
      if (item && !((items.get(uid)?.time ?? Number.NEGATIVE_INFINITY) >= item.time))
        items.set(uid, item);
      if (track && !tracks.has(uid)) tracks.set(uid, track);
    }
    while (items.size > maxItems) evictSoonestStale();
    trimMarks(tombstones);
    trimMarks(disconnects);
    sweep(now);
    changed();
  };

  /** Everything about `uid` exactly as `record` says, newer or not: undoes a write TAK never stored. */
  const replace = (uid: string, record: StoredUid | undefined) => {
    const set = <T>(map: Map<string, T>, value: T | undefined) =>
      value === undefined ? map.delete(uid) : map.set(uid, value);
    set(items, record?.item);
    set(tombstones, record?.tombstone);
    set(disconnects, record?.disconnect);
    set(tracks, record?.track);
    dirty.add(uid);
    changed();
  };

  return {
    apply,
    sweep,
    restore,
    replace,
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
    subscribe: changes.subscribe,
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
