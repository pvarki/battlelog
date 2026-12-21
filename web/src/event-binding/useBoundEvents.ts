import { notifications } from "@mantine/notifications";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { api, type EventResponse } from "../api.ts";
import { isTerminal, retryDelay } from "../save-retry.ts";
import { type BoundState, type BoundValue, resolveBound, setPath } from "./paths.ts";
import { type EventHead, isNewerHead, useEventHeads } from "./useEventHeads.ts";

export const WRITE_DEBOUNCE_MS = 600;
const LOAD_RETRY_MS = 5000;

/** Reserved field key for the event's own `header` (a NUL can't occur in a data path). */
export const HEADER_FIELD = "\0header";

type Pending = {
  /** The version the edits started from: a newer foreign version makes the save a 409. */
  base: EventResponse;
  fields: Record<string, BoundValue>;
  timer?: ReturnType<typeof setTimeout>;
  retries?: number;
};

/**
 * Live heads of the events bound values read from, plus debounced writes.
 * Edits collect per event and go out as one PATCH of the merged `data` with
 * `baseId`: a concurrent edit by someone else is a 409 that reloads the head
 * (dropping the edits) instead of being overwritten.
 */
export const useBoundEvents = (eventIds: string[], seed: EventResponse[] = []) => {
  const { heads: fetched, put } = useEventHeads(eventIds, { retryMs: LOAD_RETRY_MS });
  // `seed` rows (a query's live events) win over fetched ones only when newer:
  // a write's response must not be overwritten by an older seed row.
  const heads: Record<string, EventHead> = { ...fetched };
  for (const row of seed) {
    const current = heads[row.eventId];
    if (!current || row.id > current.id) heads[row.eventId] = row;
  }
  const headsRef = useRef(heads);
  headsRef.current = heads;

  /**
   * Installs a version unless a newer one is known. The ref is updated
   * synchronously so a queued save after unmount sees our own write.
   */
  const putHead = (eventId: string, row: EventHead) => {
    if (!isNewerHead(row, headsRef.current[eventId])) return;
    headsRef.current = { ...headsRef.current, [eventId]: row };
    put(eventId, row);
  };

  /** eventId → field → value not yet confirmed by the server; shown over the head. */
  const [drafts, setDrafts] = useState<Record<string, Record<string, BoundValue>>>({});
  const mounted = useRef(false);
  const pending = useRef(new Map<string, Pending>());
  const inFlight = useRef(new Set<string>());
  /** Versions this hook wrote: a base superseded only by our own save is rebased, not a conflict. */
  const ownVersions = useRef(new Set<string>());

  const reload = async (eventId: string) => {
    const res = await api.events[":eventId"].$get({ param: { eventId } });
    if (res.status === 200) putHead(eventId, await res.json());
  };

  const clearDrafts = (eventId: string, fields: string[]) => {
    const stillPending = pending.current.get(eventId)?.fields ?? {};
    setDrafts((d) => {
      const kept = Object.fromEntries(
        Object.entries(d[eventId] ?? {}).filter(([f]) => !fields.includes(f) || f in stillPending),
      );
      return { ...d, [eventId]: kept };
    });
  };

  const flush = async (eventId: string) => {
    const edit = pending.current.get(eventId);
    if (!edit) return;
    clearTimeout(edit.timer);
    if (inFlight.current.has(eventId)) {
      edit.timer = undefined;
      return;
    }
    pending.current.delete(eventId);
    const latest = headsRef.current[eventId];
    const base =
      latest && latest.id !== edit.base.id && ownVersions.current.has(latest.id)
        ? latest
        : edit.base;
    const { [HEADER_FIELD]: header, ...fields } = edit.fields;
    let data: unknown = base.data;
    for (const [field, value] of Object.entries(fields)) data = setPath(data, field, value);
    // The server requires a non-empty header: a cleared one keeps the current.
    const headerPatch = typeof header === "string" && header.trim() ? { header } : {};

    inFlight.current.add(eventId);
    let retry = false;
    let conflict = false;
    try {
      const res = await api.events[":eventId"].$patch({
        param: { eventId },
        json: { data, baseId: base.id, ...headerPatch },
      });
      if (res.status === 200) {
        const row = await res.json();
        ownVersions.current.add(row.id);
        putHead(eventId, row);
      } else if (res.status === 409) {
        const problem = await res.json().catch(() => undefined);
        conflict = problem?.code !== "rule_conflict";
        notifications.show({
          color: "red",
          message:
            problem?.code === "rule_conflict"
              ? problem.error
              : "Event changed elsewhere. Your edit was not saved.",
        });
        // Someone else saved first: show theirs; these edits are dropped.
        await reload(eventId).catch(() => {});
      } else if (isTerminal(res.status)) {
        notifications.show({ color: "red", message: "Could not save this event." });
      } else {
        retry = true;
      }
    } catch {
      retry = true;
    } finally {
      inFlight.current.delete(eventId);
    }
    const newer = pending.current.get(eventId);
    if (conflict && newer?.base.id === base.id) {
      // Typing that started on the same stale version would only conflict again.
      clearTimeout(newer.timer);
      pending.current.delete(eventId);
      clearDrafts(eventId, [...Object.keys(edit.fields), ...Object.keys(newer.fields)]);
      return;
    }
    if (retry && mounted.current) {
      // A newer edit made on someone else's version: our batch would 409 on
      // retry anyway, and merging would drag the newer edit down with it.
      const supersededByOthers =
        newer && newer.base.id > edit.base.id && !ownVersions.current.has(newer.base.id);
      if (!supersededByOthers) {
        clearTimeout(newer?.timer);
        const retries = edit.retries ?? 0;
        const again: Pending = {
          base: edit.base,
          fields: { ...edit.fields, ...newer?.fields },
          retries: retries + 1,
        };
        again.timer = setTimeout(() => flush(eventId), retryDelay(retries));
        pending.current.set(eventId, again);
        return;
      }
    }
    clearDrafts(eventId, Object.keys(edit.fields));
    if (newer && newer.timer === undefined) void flush(eventId);
  };

  /** Shows the value now; saves after `WRITE_DEBOUNCE_MS` of quiet on that event. */
  const write = (eventId: string, field: string, value: BoundValue) => {
    const path = field === HEADER_FIELD ? field : field.trim();
    let edit = pending.current.get(eventId);
    if (!edit) {
      const head = headsRef.current[eventId];
      if (!head) return;
      edit = { base: head, fields: {} };
      pending.current.set(eventId, edit);
    }
    edit.fields[path] = value;
    clearTimeout(edit.timer);
    edit.timer = setTimeout(() => flush(eventId), WRITE_DEBOUNCE_MS);
    setDrafts((d) => ({ ...d, [eventId]: { ...d[eventId], [path]: value } }));
  };

  // Leaving the page within the debounce window must not drop the last edits.
  const flushPending = useEffectEvent(() => {
    for (const eventId of pending.current.keys()) void flush(eventId);
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flushPending();
    };
  }, []);

  /** The value to show: an unsaved edit over the head's. */
  const resolve = (eventId: string, field: string): BoundState => {
    if (field === HEADER_FIELD) {
      const head = heads[eventId];
      if (!head) return { state: head === null ? "missing-event" : "loading" };
      return { state: "ok", value: drafts[eventId]?.[HEADER_FIELD] ?? head.header };
    }
    const state = resolveBound(heads[eventId], eventId, field);
    const draft = drafts[eventId]?.[field.trim()];
    // A first write to a field the data lacks shows at once too.
    return draft !== undefined && (state.state === "ok" || state.state === "missing-field")
      ? { state: "ok", value: draft }
      : state;
  };

  return { heads, resolve, write, flush };
};
