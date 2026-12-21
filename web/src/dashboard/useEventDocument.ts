import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { api, type DashboardResponse, type EventResponse } from "../api.ts";
import { cacheEvents, loadCachedEventHead } from "../events/events-cache.ts";
import { subscribeToEvents } from "../events/live-events.ts";
import { isTerminal, retryDelay, SaveError } from "../save-retry.ts";
import type { WidgetDocumentDescriptor, WidgetViewProps } from "./registry.ts";
import { TEMPLATE_TAG } from "./transfer.ts";
import { useDocumentActivity } from "./WidgetActivity.tsx";
import { type DocumentVersion, offerDraft, sameData } from "./widgetDraft.tsx";

export type DocStatus =
  | "idle"
  | "loading"
  | "waiting"
  | "saving"
  | "saved"
  | "error"
  | "rejected"
  | "stale"
  | "unavailable";

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  idle: "",
  loading: "Loading…",
  waiting: "Unsaved changes…",
  saving: "Saving…",
  saved: "Saved",
  error: "Save failed — retrying",
  rejected: "Save rejected — changes not saved",
  stale: "Updated elsewhere",
  unavailable: "Document unavailable",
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
  const creating = useRef<ReturnType<typeof createPayload>>(undefined);
  // Keep the draft's base separate from the newest live version until the save settles.
  const baseId = useRef<string>(undefined);
  const baseData = useRef<unknown>(undefined);
  const tags = useRef<string[] | null>(null);
  const incoming = useRef<DocumentVersion>(undefined);
  const unconfirmed = useRef<T | null>(null);
  // Bumped on every re-point, so a response for an earlier follow (even of
  // the same eventId, A→B→A) can't land on the current document.
  const followGeneration = useRef(0);
  // Guards update(): editing before the followed head has loaded would save
  // an empty doc over the real remote content.
  const loaded = useRef(!opts.eventId);
  const saving = useRef(false);
  const mounted = useRef(false);
  const saveRejected = useRef(false);
  const retries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Follow opts.eventId: initial load, and config changes re-point the
  // document at another chain (dropping any unsent edits to the old one).
  const followedId = opts.eventId;
  useEffect(() => {
    if (followedId && followedId === selfCaptured.current) {
      selfCaptured.current = undefined;
      return;
    }
    selfCaptured.current = undefined;
    if (followedId !== eventId.current) {
      clearTimeout(timer.current);
      pending.current = null;
      eventId.current = followedId;
      saveRejected.current = false;
      retries.current = 0;
    }
    loaded.current = !followedId;
    creating.current = undefined;
    unconfirmed.current = null;
    baseId.current = undefined;
    baseData.current = undefined;
    tags.current = null;
    incoming.current = undefined;
    saving.current = false;
    followGeneration.current++;
    if (!followedId) {
      setValue(optsRef.current.empty);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const load = async () => {
      setStatus("loading");
      try {
        const res = await api.events[":eventId"].$get({ param: { eventId: followedId } });
        if (cancelled) return;
        // No such chain: the config came from another system (imported
        // dashboard) or the event was deleted. Start empty and editable — the
        // next edit creates a fresh chain and rewrites the id into the config.
        if (res.status === 404) {
          if (!baseId.current) {
            eventId.current = undefined;
            setValue(optsRef.current.empty);
          }
          loaded.current = true;
          setStatus("idle");
          return;
        }
        if (isTerminal(res.status)) return setStatus("unavailable");
        if (res.status !== 200) throw new Error(`load failed (${res.status})`);
        const row = await res.json();
        if (cancelled) return;
        void cacheEvents([row]);
        if (adoptVersion(row)) setValue(optsRef.current.parse(row.data));
        loaded.current = true;
        setStatus("idle");
      } catch {
        // Doc stays read-only (update() no-ops) until a load succeeds.
        if (cancelled) return;
        // Status and retry first: a throwing `parse` below must not leave the
        // widget stuck at "Loading…" with the retry loop dead.
        setStatus("unavailable");
        retry = setTimeout(load, retryDelay(attempts++, 5000));
        // Offline fallback: show the newest cached version while retrying.
        // `loaded` stays false on purpose — an edit of a stale copy could
        // overwrite a newer remote version the moment the link returns.
        const cached = await loadCachedEventHead(followedId);
        if (!cancelled && cached && !baseId.current) setValue(optsRef.current.parse(cached.data));
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [followedId]);

  const buffer = (row: DocumentVersion) => {
    if (!incoming.current || row.id > incoming.current.id) incoming.current = row;
  };

  useEffect(
    () =>
      subscribeToEvents((row) => {
        if (!eventId.current || row.eventId !== eventId.current) return;
        if (pending.current !== null || saving.current) return buffer(row);
        if (adoptVersion(row)) setValue(optsRef.current.parse(row.data));
      }),
    [],
  );

  // Only ever moves forward: a late GET or SSE echo of an older version must
  // not rewind `baseId` (UUIDv7 ids sort by time).
  const adoptVersion = (row: DocumentVersion) => {
    if (baseId.current && row.id <= baseId.current) return false;
    baseId.current = row.id;
    baseData.current = row.data;
    tags.current = row.tags;
    return true;
  };

  // Widget switches leave dirty documents mounted. On removal a late create
  // must not write an obsolete config back into the dashboard.
  const flushOnUnmount = useEffectEvent(() => {
    clearTimeout(timer.current);
    if (!eventId.current || creating.current) followGeneration.current++;
    if (pending.current !== null && eventId.current && !saving.current && !saveRejected.current) {
      fetch(`/api/v1/events/${eventId.current}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ ...eventPayload(pending.current), baseId: baseId.current }),
      }).catch(() => {});
    }
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flushOnUnmount();
    };
  }, []);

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

  const createPayload = (doc: T) => ({
    ...eventPayload(doc),
    type: optsRef.current.eventType,
    idempotencyKey: crypto.randomUUID(),
  });

  const reload = async (id: string) =>
    api.events[":eventId"]
      .$get({ param: { eventId: id } })
      .then((head) => (head.status === 200 ? head.json() : undefined))
      .catch(() => undefined);

  const runSave = async () => {
    if (saving.current || saveRejected.current) return;
    saving.current = true;
    const savedGeneration = followGeneration.current;
    const followsAnotherDocument = () => followGeneration.current !== savedGeneration;
    let retried = false;
    try {
      while (pending.current !== null) {
        const doc = pending.current;
        pending.current = null;
        setStatus("saving");
        let rejected = false;
        try {
          if (!eventId.current) {
            // A lost response may hide a committed create. Replay that exact
            // request and append any subsequent typing to the returned chain.
            const replay = !!creating.current;
            const json = (creating.current ??= createPayload(doc));
            if (doc !== json.data) pending.current = doc;
            const res = await api.events.$post({ json });
            if (followsAnotherDocument()) return;
            if (isTerminal(res.status)) creating.current = undefined;
            if (res.status !== 201) throw new SaveError(res.status);
            const created = await res.json();
            if (followsAnotherDocument()) return;
            eventId.current = created.eventId;
            if (replay) {
              const head = await reload(created.eventId);
              if (followsAnotherDocument()) return;
              if (head) buffer(head);
            }
            creating.current = undefined;
            adoptVersion(created);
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
              if (followsAnotherDocument()) return;
              adoptVersion(row);
              optsRef.current.templateDocument?.onSaved(row);
              setStatus("saved");
            } else if (res.status === 409) {
              if (followsAnotherDocument()) return;
              rejected = true;
              const head = await reload(savedEventId);
              if (followsAnotherDocument()) return;
              if (head) buffer(head);
            } else {
              throw new SaveError(res.status);
            }
          }
          retries.current = 0;
        } catch (error) {
          if (followsAnotherDocument() || !mounted.current) return;
          clearTimeout(timer.current);
          pending.current ??= doc;
          if (error instanceof SaveError && isTerminal(error.status)) {
            // Leave the draft visible until the user edits it again.
            saveRejected.current = true;
            retries.current = 0;
            setStatus("rejected");
            return;
          }
          if (eventId.current) unconfirmed.current = doc;
          setStatus("error");
          timer.current = setTimeout(runSave, retryDelay(retries.current++));
          return;
        }

        const previous = baseData.current;
        const remote = incoming.current;
        incoming.current = undefined;
        const newer = remote && adoptVersion(remote) ? remote : undefined;
        const lost = unconfirmed.current;
        unconfirmed.current = null;
        if (!rejected && !newer) continue;

        const draft = pending.current ?? (rejected ? doc : null);
        if (newer && (draft === null || sameData(newer.data, draft))) {
          pending.current = null;
          setValue(optsRef.current.parse(newer.data));
          setStatus("saved");
        } else if (
          newer &&
          !retried &&
          (sameData(newer.data, previous) ||
            (rejected &&
              (sameData(newer.data, doc) || (lost !== null && sameData(newer.data, lost)))))
        ) {
          // Only metadata changed, or the previous write landed but its reply was lost.
          retried = true;
          pending.current = draft;
        } else {
          clearTimeout(timer.current);
          pending.current = null;
          if (draft !== null)
            offerDraft(optsRef.current.headerFor(draft), optsRef.current.eventType, draft);
          if (newer) setValue(optsRef.current.parse(newer.data));
          setStatus("stale");
        }
      }
    } finally {
      if (!followsAnotherDocument()) saving.current = false;
    }
  };

  const update = (next: T) => {
    if (!loaded.current) return;
    setValue(next);
    saveRejected.current = false;
    pending.current = next;
    setStatus("waiting");
    clearTimeout(timer.current);
    timer.current = setTimeout(runSave, optsRef.current.debounceMs ?? 2000);
  };

  const flush = () => {
    clearTimeout(timer.current);
    void runSave();
  };

  useDocumentActivity(status, flush);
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
