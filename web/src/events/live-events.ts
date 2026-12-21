import type { InferRequestType } from "hono/client";
import { useEffect, useRef, useState } from "react";
import { api, type EventResponse } from "../api.ts";
import {
  cacheEvents,
  loadCachedEvents,
  loadCursor,
  MAX_ROWS,
  newerVersion,
  saveCursor,
} from "./events-cache.ts";

type Listener = (row: EventResponse) => void;

/** Health of the shared event stream: `live` means rows or pings are arriving. */
export type ConnectionState = "live" | "connecting" | "down";

export const CONNECTION_LABEL: Record<ConnectionState, string> = {
  live: "Live",
  connecting: "Connecting…",
  down: "Offline",
};

// The server pings every 15s (see streamNewEvents). Silence past two pings
// means the stream is stalled even while the socket still looks open — half-open
// proxies and suspended tabs both fail that way, and readyState never notices.
const PING_TIMEOUT_MS = 35_000;
const REOPEN_DELAY_MS = 5_000;

// One EventSource per tab: browsers cap HTTP/1.1 at ~6 connections per origin,
// so every consumer multiplexes this single unfiltered stream and filters
// locally. Reconnects (with Last-Event-ID replay) are EventSource built-ins.
const listeners = new Set<Listener>();
const stateListeners = new Set<(state: ConnectionState) => void>();
let source: EventSource | undefined;
let state: ConnectionState = "connecting";
let pingTimer: ReturnType<typeof setTimeout> | undefined;
let reopenTimer: ReturnType<typeof setTimeout> | undefined;

const setState = (next: ConnectionState) => {
  if (state === next) return;
  state = next;
  for (const l of stateListeners) l(next);
};

// Any traffic proves the stream is alive. Silence arms a reconnect: a stalled
// stream that still reads as OPEN is the dangerous case — every widget keeps
// rendering last-known values and nothing looks wrong.
const heardFromServer = () => {
  setState("live");
  clearTimeout(pingTimer);
  pingTimer = setTimeout(() => {
    setState("connecting");
    open();
  }, PING_TIMEOUT_MS);
};

// Mirror stream rows in batches: a ?since= replay delivers up to REPLAY_LIMIT
// rows per connection, and one IDB transaction per batch beats one per row.
// The cursor advances only after the batch commits — a cursor past rows the
// store never got would make the server skip them on every future replay.
// The 1s timer alone bounds each batch: the server pages replay at
// REPLAY_LIMIT rows per connection, so the buffer can't outgrow one page.
let pendingRows: EventResponse[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const FLUSH_DELAY_MS = 1000;

const flushRows = () => {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  const batch = pendingRows;
  pendingRows = [];
  if (batch.length === 0) return;
  // Rows arrive in commit order, so the last row's UUID resumes after this
  // batch. (Two tabs share the key and may interleave; a rewind only
  // costs a re-replay that mergeEvents dedupes.)
  const newest = batch.at(-1);
  void cacheEvents(batch).then((stored) => {
    if (stored && newest) saveCursor(newest.id);
  });
};

const open = () => {
  clearTimeout(reopenTimer);
  source?.close();
  // Resume from the cached cursor: EventSource only sends Last-Event-ID on
  // its own reconnects, so a fresh page passes it as ?since= instead and the
  // server replays what this browser missed while closed.
  const since = loadCursor();
  const es = new EventSource(
    since ? `/api/v1/events/stream?since=${since}` : "/api/v1/events/stream",
  );
  source = es;
  es.addEventListener("open", heardFromServer);
  es.addEventListener("ping", heardFromServer);
  es.addEventListener("event", (e) => {
    heardFromServer();
    const row = JSON.parse(e.data) as EventResponse;
    pendingRows.push(row);
    flushTimer ??= setTimeout(flushRows, FLUSH_DELAY_MS);
    for (const l of listeners) l(row);
  });
  es.addEventListener("error", () => {
    clearTimeout(pingTimer);
    // EventSource retries transient failures itself. CLOSED means it gave up
    // (bad status, wrong content-type) and only we can bring the stream back.
    if (es.readyState === EventSource.CLOSED) {
      setState("down");
      reopenTimer = setTimeout(open, REOPEN_DELAY_MS);
    } else {
      setState("connecting");
    }
  });
};

const teardown = () => {
  flushRows();
  clearTimeout(pingTimer);
  clearTimeout(reopenTimer);
  source?.close();
  source = undefined;
  state = "connecting";
};

// The stream costs one connection, so it lives only while something watches it
// — event consumers or the header's health indicator.
const release = () => {
  if (listeners.size === 0 && stateListeners.size === 0) teardown();
};

export const subscribeToEvents = (listener: Listener): (() => void) => {
  listeners.add(listener);
  if (!source) open();
  return () => {
    listeners.delete(listener);
    release();
  };
};

/**
 * Watch stream health, holding the connection open while subscribed. The
 * listener fires immediately with the current state.
 */
export const subscribeToConnectionState = (
  listener: (state: ConnectionState) => void,
): (() => void) => {
  stateListeners.add(listener);
  if (!source) open();
  listener(state);
  return () => {
    stateListeners.delete(listener);
    release();
  };
};

/** Stream health. Holds the connection open for as long as it is mounted. */
export const useConnectionState = (): ConnectionState => {
  const [current, setCurrent] = useState(state);
  useEffect(() => subscribeToConnectionState(setCurrent), []);
  return current;
};

// Resolve each chain first. Only matching heads compete for a place in the
// list, which GET /events orders by row UUID, independently of commit order.
export const mergeEvents = (
  current: EventResponse[],
  incoming: EventResponse[],
  limit: number,
  match?: Match,
): EventResponse[] => {
  const latest = new Map<string, EventResponse>();
  for (const row of [...current, ...incoming]) {
    const seen = latest.get(row.eventId);
    if (!seen || newerVersion(row, seen)) latest.set(row.eventId, row);
  }
  const heads = [...latest.values()];
  return (match ? heads.filter(match) : heads)
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .slice(0, limit);
};

type EventsQuery = InferRequestType<typeof api.events.$get>["query"];
type Match = (row: EventResponse) => boolean;

export type LiveEventsOptions = {
  tableQuery?: import("@server/routes/events/table-query.apiSchema.ts").TableQuery;
  limit?: number;
  /** Server-side filter for the initial batch. */
  query?: EventsQuery;
  /** Client-side mirror of `query`, applied to rows from the shared stream. */
  match?: Match;
};

export type LiveEvents = {
  /** Newest first. `null` until the first load settles. */
  events: EventResponse[] | null;
  /** History could not be refreshed, so an empty list means "unknown", not "none". */
  failed: boolean;
  /**
   * Row ids that arrived on the live stream rather than in the initial fetch,
   * so a view can mark what is new. Keyed by row id, not event id, so a new
   * version of an event already on screen counts as an arrival. Pruned to the
   * rows still listed, so it stays bounded by `limit`.
   */
  arrived: ReadonlySet<string>;
};

// Ids to mark as newly arrived: the incoming rows plus whatever was already
// marked, minus anything no longer listed. Pruning against the rendered list is
// what bounds the set — an id dropped by `limit` or rejected by `match` never
// had a row to wash, and must not sit in the set forever.
export const markArrived = (
  previous: ReadonlySet<string>,
  incoming: EventResponse[],
  listed: EventResponse[],
): ReadonlySet<string> => {
  const shown = new Set(listed.map((r) => r.id));
  return new Set([...previous, ...incoming.map((r) => r.id)].filter((id) => shown.has(id)));
};

/** Latest events, newest first, kept live via the shared SSE stream. */
export const useLiveEvents = ({
  limit = 100,
  tableQuery,
  query,
  match,
}: LiveEventsOptions = {}): LiveEvents => {
  const [events, setEvents] = useState<EventResponse[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  // Refs so a new predicate/query identity per render doesn't restart the
  // effect; the effect re-runs only when the query's content changes.
  const matchRef = useRef(match);
  matchRef.current = match;
  const queryRef = useRef(query);
  queryRef.current = query;
  const tableRef = useRef(tableQuery);
  tableRef.current = tableQuery;
  const queryKey = JSON.stringify([query, tableQuery]);

  useEffect(() => {
    let current: EventResponse[] = [];
    let request: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let needsRefresh = false;
    let wasLive = false;
    let allowCache = true;
    let changedDuringRead = false;
    let position = 0n;
    // Keep version keys, never payloads, for heads that left the filter. A
    // delayed read or a replay can still contain their matching predecessors.
    const excluded = new Map<string, Pick<EventResponse, "id" | "streamPosition">>();
    const matches = (row: EventResponse) => {
      const prior = excluded.get(row.eventId);
      if (prior && !newerVersion(row, prior)) return false;
      if (!matchRef.current || matchRef.current(row)) return true;
      // Between reads the stream position alone rejects older replays.
      if (!request && row.streamPosition) return false;
      excluded.delete(row.eventId);
      excluded.set(row.eventId, { id: row.id, streamPosition: row.streamPosition });
      if (excluded.size > MAX_ROWS) excluded.delete(excluded.keys().next().value!);
      return false;
    };
    const publish = (listed: EventResponse[], arrivals: EventResponse[] = []) => {
      current = listed;
      setEvents(listed);
      setArrived((prev) => markArrived(prev, arrivals, listed));
    };

    const load = async () => {
      clearTimeout(retry);
      request?.abort();
      request = new AbortController();
      changedDuringRead = false;
      const { signal } = request;
      const before = new Set(current.map((row) => row.id));
      try {
        const res = tableRef.current
          ? await fetch("/api/v1/event-table/query", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(tableRef.current),
              signal,
            })
          : await api.events.$get({ query: { ...queryRef.current, limit } }, { init: { signal } });
        if (signal.aborted) return;
        // Only a transport failure on the first read can seed cached history.
        allowCache = false;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows: EventResponse[] = await res.json();
        if (signal.aborted) return;
        void cacheEvents(rows);
        // A successful read replaces stale history, including events now
        // absent. Only live changes racing this read can supplement it.
        const through = BigInt(res.headers.get("X-Event-Stream-Position") ?? 0);
        const raced = current.filter(
          (row) =>
            !before.has(row.id) && (!row.streamPosition || BigInt(row.streamPosition) > through),
        );
        if (through > position) position = through;
        publish(mergeEvents(raced, rows, limit, matches));
        const refill =
          changedDuringRead &&
          rows.length === limit &&
          current.length < limit &&
          rows.some((row) => {
            const newer = excluded.get(row.eventId);
            return newer && newerVersion(newer, row);
          });
        if (through) excluded.clear();
        request = undefined;
        needsRefresh = state === "down" || (wasLive && state !== "live");
        setFailed(state === "down");
        if (refill) void load();
      } catch (err) {
        if (signal.aborted) return;
        console.error("Events fetch failed", err);
        needsRefresh = true;
        setFailed(true);
        if (allowCache) {
          const cached = await loadCachedEvents();
          if (signal.aborted) return;
          allowCache = false;
          publish(mergeEvents(current, [...cached, ...pendingRows], limit, matches));
        } else {
          setEvents(current);
        }
        request = undefined;
        retry = setTimeout(load, 30_000);
      }
    };

    setFailed(false);
    setArrived(new Set());
    setEvents(null);
    const unsubscribe = subscribeToEvents((row) => {
      if (row.streamPosition) {
        const next = BigInt(row.streamPosition);
        if (next <= position) return;
        position = next;
      }
      changedDuringRead = true;
      if (!current.some((event) => event.eventId === row.eventId) && !matches(row)) return;
      const full = current.length === limit;
      const listed = mergeEvents(current, [row], limit, matches);
      publish(listed, [row]);
      if (full && listed.length < limit && !request) void load();
    });
    const recover = () => {
      if (needsRefresh) void load();
    };
    const stopWatching = subscribeToConnectionState((connection) => {
      if (connection === "live") {
        wasLive = true;
        recover();
      } else if (wasLive || connection === "down") {
        // OpenDefence renews healthy streams every minute. Recheck history
        // after reconnecting, but don't flash a warning for routine renewals.
        needsRefresh = true;
        if (connection === "down") setFailed(true);
      }
    });
    window.addEventListener("online", recover);
    void load();

    return () => {
      request?.abort();
      clearTimeout(retry);
      window.removeEventListener("online", recover);
      stopWatching();
      unsubscribe();
    };
  }, [limit, queryKey]);

  return { events, failed, arrived };
};
