import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { api, type DashboardResponse, type EventResponse } from "../api.ts";
import { cacheEvents, loadCachedEventHead } from "../events/events-cache.ts";
import { subscribeToEvents } from "../events/live-events.ts";
import type { WidgetDocumentDescriptor, WidgetViewProps } from "./registry.ts";
import { TEMPLATE_TAG } from "./transfer.ts";

export type DocStatus =
  "idle" | "loading" | "waiting" | "saving" | "saved" | "error" | "stale" | "unavailable";

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  idle: "",
  loading: "Loading…",
  waiting: "Unsaved changes…",
  saving: "Saving…",
  saved: "Saved",
  error: "Save failed — retrying",
  stale: "Updated elsewhere — reloaded",
  unavailable: "Load failed — retrying",
};

export const TemplateDocuments = createContext<{
  events: DashboardResponse["templateEvents"];
  onSaved: (event: EventResponse) => void;
} | null>(null);

type Options<T> = {
  /** Logical event id the document follows (from widget config). */
  eventId: string | undefined;
  /** Event `type` used when the first save creates the event. */
  eventType: string;
  /** Event header (shown in the log) derived from the current value. */
  headerFor: (value: T) => string;
  empty: T;
  /** Extract the document from an event's jsonb `data`. */
  parse: (data: unknown) => T;
  /** First save created the event — persist the id into widget config. */
  onEventIdCaptured: (id: string) => void;
  /** Template editor documents keep the template tag; normal dashboard edits remove it. */
  templateDocument?: {
    snapshot?: DashboardResponse["templateEvents"][number];
    onSaved: (event: EventResponse) => void;
  };
  debounceMs?: number;
};

/**
 * A widget document stored as a versioned event chain: loads the head of the
 * followed eventId, saves edits as new versions (debounced, serialized, with
 * retry and keepalive flush), applies remote versions live from the SSE
 * stream, and creates the event on first save.
 */
export const useEventDocument = <T>(opts: Options<T>) => {
  const [value, setValue] = useState<T>(opts.empty);
  const [status, setStatus] = useState<DocStatus>(opts.eventId ? "loading" : "idle");
  const eventId = useRef(opts.eventId);
  // Id captured by our own first save — its config echo must not reload.
  // (A plain ref-equality guard breaks under StrictMode's double-run.)
  const selfCaptured = useRef<string | undefined>(undefined);
  const pending = useRef<T | null>(null);
  const tags = useRef<string[] | null>(null);
  // Version the shown document came from. Saves send it as `baseId`, so an
  // edit of a superseded version gets a 409 instead of overwriting the newer one.
  const baseId = useRef<string | undefined>(undefined);
  // Bumped on every re-point, so a response for an earlier follow (even of
  // the same eventId, A→B→A) can't land on the current document.
  const followGeneration = useRef(0);
  // Guards update(): editing before the followed head has loaded would save
  // an empty doc over the real remote content.
  const loaded = useRef(!opts.eventId);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Follow opts.eventId: initial load, and config changes re-point the
  // document at another chain (dropping any unsent edits to the old one).
  const followedId = opts.eventId;
  useEffect(() => {
    if (followedId && followedId === selfCaptured.current) return;
    selfCaptured.current = undefined;
    if (followedId !== eventId.current) {
      clearTimeout(timer.current);
      pending.current = null;
      eventId.current = followedId;
    }
    loaded.current = !followedId;
    baseId.current = undefined;
    followGeneration.current++;
    if (!followedId) {
      tags.current = null;
      setValue(optsRef.current.empty);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const load = async () => {
      setStatus("loading");
      try {
        const res = await api.events[":eventId"].$get({ param: { eventId: followedId } });
        if (cancelled) return;
        // No such chain: the config came from another system (imported
        // dashboard) or the event was deleted. Start empty and editable — the
        // next edit creates a fresh chain and rewrites the id into the config.
        if (res.status === 404) {
          eventId.current = undefined;
          loaded.current = true;
          setValue(optsRef.current.empty);
          setStatus("idle");
          return;
        }
        if (res.status !== 200) throw new Error(`load failed (${res.status})`);
        const row = await res.json();
        if (cancelled) return;
        void cacheEvents([row]);
        if (adoptVersion(row)) setValue(optsRef.current.parse(row.data));
        loaded.current = true;
        setStatus("idle");
      } catch {
        // Doc stays read-only (update() no-ops) until a load succeeds.
        // ponytail: blanket retry on transport/5xx errors — back off if it matters.
        if (cancelled) return;
        // Status and retry first: a throwing `parse` below must not leave the
        // widget stuck at "Loading…" with the retry loop dead.
        setStatus("unavailable");
        retry = setTimeout(load, 5000);
        // Offline fallback: show the newest cached version while retrying.
        // `loaded` stays false on purpose — an edit of a stale copy could
        // overwrite a newer remote version the moment the link returns.
        const cached = await loadCachedEventHead(followedId);
        if (!cancelled && cached) setValue(optsRef.current.parse(cached.data));
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [followedId]);

  // Live remote versions (another screen saved). Skipped while local edits
  // are unsaved — if ours turn out stale, the 409 path reloads the head.
  useEffect(
    () =>
      subscribeToEvents((row) => {
        if (!eventId.current || row.eventId !== eventId.current) return;
        if (pending.current !== null || saving.current) return;
        if (adoptVersion(row)) setValue(optsRef.current.parse(row.data));
      }),
    [],
  );

  // Only ever moves forward: a late GET or SSE echo of an older version must
  // not rewind `baseId` (UUIDv7 ids sort by time).
  const adoptVersion = (row: { id: string; tags: string[] | null }) => {
    if (baseId.current && row.id <= baseId.current) return false;
    baseId.current = row.id;
    tags.current = row.tags;
    return true;
  };

  // Unmount with an unsent edit: flush keepalive. (A first-ever save can't
  // persist its captured eventId after unmount; that narrow case is lost.)
  const flushOnUnmount = useEffectEvent(() => {
    clearTimeout(timer.current);
    if (pending.current !== null && eventId.current && !saving.current) {
      fetch(`/api/v1/events/${eventId.current}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ ...eventPayload(pending.current), baseId: baseId.current }),
      }).catch(() => {});
    }
  });
  useEffect(() => () => flushOnUnmount(), []);

  // One save in flight at a time; edits made mid-save coalesce into the next.
  const tagsForSave = (): string[] | null | undefined => {
    const current = tags.current ?? optsRef.current.templateDocument?.snapshot?.tags ?? [];
    if (optsRef.current.templateDocument) return [...new Set([...current, TEMPLATE_TAG])];
    if (!current.includes(TEMPLATE_TAG)) return undefined;
    const withoutTemplate = current.filter((tag) => tag !== TEMPLATE_TAG);
    return withoutTemplate.length ? withoutTemplate : null;
  };

  const eventPayload = (doc: T) => {
    const nextTags = tagsForSave();
    return {
      header: optsRef.current.headerFor(doc),
      data: doc,
      ...(nextTags === undefined ? {} : { tags: nextTags }),
    };
  };

  const runSave = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      while (pending.current !== null) {
        const doc = pending.current;
        pending.current = null;
        const savedGeneration = followGeneration.current;
        const followsAnotherDocument = () => followGeneration.current !== savedGeneration;
        setStatus("saving");
        try {
          if (!eventId.current) {
            const res = await api.events.$post({
              json: {
                ...eventPayload(doc),
                type: optsRef.current.eventType,
              },
            });
            // Non-201 falls through to the catch: keep the edit, retry.
            if (res.status !== 201) throw new Error(`create failed (${res.status})`);
            const created = await res.json();
            if (followsAnotherDocument()) continue;
            tags.current = created.tags;
            baseId.current = created.id;
            eventId.current = created.eventId;
            selfCaptured.current = created.eventId;
            optsRef.current.onEventIdCaptured(created.eventId);
            optsRef.current.templateDocument?.onSaved(created);
            setStatus("saved");
          } else {
            const savedEventId = eventId.current;
            const res = await api.events[":eventId"].$patch({
              param: { eventId: savedEventId },
              json: { ...eventPayload(doc), baseId: baseId.current },
            });
            if (res.status === 200) {
              const row = await res.json();
              if (followsAnotherDocument()) continue;
              adoptVersion(row);
              optsRef.current.templateDocument?.onSaved(row);
              setStatus("saved");
            } else if (res.status === 409) {
              // Someone else saved first: show theirs; this edit is dropped,
              // with any typed during this save (same superseded version).
              if (followsAnotherDocument()) continue;
              pending.current = null;
              clearTimeout(timer.current);
              setStatus("stale");
              loaded.current = false;
              // A failed reload must not reach the catch, which would resurrect
              // the edit; baseId stays stale, so the next edit 409s and retries this.
              const row = await api.events[":eventId"]
                .$get({ param: { eventId: savedEventId } })
                .then((head) => (head.status === 200 ? head.json() : undefined))
                .catch(() => undefined);
              if (followsAnotherDocument()) continue;
              loaded.current = true;
              if (row && adoptVersion(row)) setValue(optsRef.current.parse(row.data));
            } else {
              // Non-2xx falls through to the catch: keep the edit, retry.
              throw new Error(`save failed (${res.status})`);
            }
          }
        } catch {
          if (followsAnotherDocument()) continue;
          // Network blip or server error: keep the newest unsaved value and
          // retry shortly. ponytail: retries forever, even on a permanent 4xx.
          pending.current ??= doc;
          setStatus("error");
          timer.current = setTimeout(runSave, 3000);
          return;
        }
      }
    } finally {
      saving.current = false;
    }
  };

  const update = (next: T) => {
    if (!loaded.current) return;
    setValue(next);
    pending.current = next;
    setStatus("waiting");
    clearTimeout(timer.current);
    timer.current = setTimeout(runSave, optsRef.current.debounceMs ?? 2000);
  };

  const flush = () => {
    clearTimeout(timer.current);
    void runSave();
  };

  return { value, update, flush, status };
};

export const useWidgetDocument = <TConfig extends { eventId?: string }, TDoc>(
  { config, instanceId, updateConfig }: WidgetViewProps<TConfig>,
  document: WidgetDocumentDescriptor<TConfig, TDoc>,
) => {
  const template = useContext(TemplateDocuments);
  const snapshot = template?.events.find((event) => event.widgetId === instanceId);
  return useEventDocument<TDoc>({
    eventId: config.eventId,
    eventType: document.eventType,
    headerFor: (doc) => document.headerFor(config, doc),
    empty: snapshot ? document.parse(snapshot.data) : document.empty,
    parse: document.parse,
    onEventIdCaptured: (id) => updateConfig({ ...config, eventId: id }),
    templateDocument: template ? { snapshot, onSaved: template.onSaved } : undefined,
    debounceMs: document.debounceMs,
  });
};
