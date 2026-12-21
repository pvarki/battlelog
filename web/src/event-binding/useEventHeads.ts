import { useEffect, useEffectEvent, useRef, useState } from "react";
import { api, type EventResponse } from "../api.ts";
import { subscribeToEvents } from "../events/live-events.ts";
import { isTerminal, retryDelay } from "../save-retry.ts";

/** undefined while loading, null when the event does not exist. */
export type EventHead = EventResponse | null;

/**
 * Whether `row` should replace `current`: GETs, the stream and PATCH responses
 * arrive out of order, and row ids are UUIDv7, so they sort by time. "Does not
 * exist" never replaces a known version.
 */
export const isNewerHead = (row: EventHead, current: EventHead | undefined): boolean =>
  row === null ? current === undefined : !current || row.id > current.id;

type Options = {
  /** Initial delay before retrying a temporary load failure. */
  retryMs: number;
  /** A load that takes longer than this counts as failed. */
  timeoutMs?: number;
};

/**
 * The newest known version of each of `eventIds`: fetched once when an id
 * first appears, then followed over SSE until it is no longer wanted. A head
 * that stops being wanted is kept, so naming the event again shows it at once
 * while a fresh load catches up.
 *
 * `failed` holds the wanted ids whose load failed and that have no head yet;
 * they stay undefined in `heads` and keep retrying. Permanent failures resolve to null.
 */
export const useEventHeads = (eventIds: readonly string[], { retryMs, timeoutMs }: Options) => {
  const [heads, setHeads] = useState<Record<string, EventHead>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  // Updated synchronously, so out-of-order answers compare against the newest.
  const known = useRef(heads);
  const wanted = useRef(new Set<string>());
  const retries = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const setFailedId = (eventId: string, value: boolean) =>
    setFailed((current) => {
      if (current.has(eventId) === value) return current;
      const next = new Set(current);
      if (value) next.add(eventId);
      else next.delete(eventId);
      return next;
    });

  const put = (eventId: string, row: EventHead) => {
    if (!isNewerHead(row, known.current[eventId])) return;
    known.current = { ...known.current, [eventId]: row };
    setHeads(known.current);
    setFailedId(eventId, false);
  };

  const load = async (eventId: string, attempt = 0) => {
    retries.current.delete(eventId);
    try {
      const res = await api.events[":eventId"].$get(
        { param: { eventId } },
        timeoutMs ? { init: { signal: AbortSignal.timeout(timeoutMs) } } : undefined,
      );
      // A late answer is still the newest known state of that event: keep it
      // even when the event is no longer wanted.
      if (isTerminal(res.status)) return put(eventId, null);
      if (res.status !== 200) throw new Error(`load failed (${res.status})`);
      put(eventId, await res.json());
    } catch {
      // Timeout, network or server error: retry for as long as it is wanted.
      if (!wanted.current.has(eventId)) return;
      if (known.current[eventId] === undefined) setFailedId(eventId, true);
      retries.current.set(
        eventId,
        setTimeout(() => void load(eventId, attempt + 1), retryDelay(attempt, retryMs)),
      );
    }
  };

  const follow = useEffectEvent((ids: string) => {
    const next = new Set(ids ? ids.split(",") : []);
    const previous = wanted.current;
    wanted.current = next;
    for (const eventId of previous) {
      if (next.has(eventId)) continue;
      clearTimeout(retries.current.get(eventId));
      retries.current.delete(eventId);
      setFailedId(eventId, false);
    }
    for (const eventId of next) if (!previous.has(eventId)) void load(eventId);
  });
  const onRow = useEffectEvent((row: EventResponse) => {
    if (wanted.current.has(row.eventId)) put(row.eventId, row);
  });

  const ids = [...new Set(eventIds)].sort().join(",");
  useEffect(() => follow(ids), [ids]);

  useEffect(() => {
    const unsubscribe = subscribeToEvents((row) => onRow(row));
    const pending = retries.current;
    return () => {
      unsubscribe();
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      // A load still in flight must not arm a retry after unmount, and a
      // remount (StrictMode) loads every id afresh.
      wanted.current = new Set();
    };
  }, []);

  return { heads, failed, put };
};
