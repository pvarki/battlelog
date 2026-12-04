import { notifications } from "@mantine/notifications";
import { useSyncExternalStore } from "react";
import { databaseOpener, request } from "../../idb.ts";
import { createListeners } from "../../listeners.ts";
import type { CotEvent } from "../core/cot.ts";
import { currentScope } from "../core/picture-cache.ts";

/**
 * Plans: drafts prepared before anything reaches TAK. A plan holds new items
 * and changed copies of existing ones, lives only in this browser
 * (IndexedDB), and is published in one go (`publish.ts`), or moved between
 * machines and ATAK as a data package (`plan-files.ts`). This module is the
 * plans themselves: stored, shared between tabs, edited.
 */

export type PlanEntry = {
  event: CotEvent;
  /** For a changed existing item: its TAK version when the change was made. */
  basedOn?: number;
};

export type Plan = { id: string; name: string; updated: number; entries: PlanEntry[] };

export type PlansState = {
  plans: Plan[];
  activeId: string | undefined;
  status: "loading" | "loaded" | "failed";
};

const DB_NAME = "battlelog-tak-plans";
const STORE = "plans";
const ACTIVE_KEY = "battlelog.tak.activePlan";

const readActive = () => {
  try {
    return localStorage.getItem(ACTIVE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

let state: PlansState = { plans: [], activeId: readActive(), status: "loading" };
const changes = createListeners();

const set = (patch: Partial<PlansState>) => {
  state = { ...state, ...patch };
  changes.notify();
};

const openDb = databaseOpener(DB_NAME, 1, (db) => db.createObjectStore(STORE, { keyPath: "id" }));

/**
 * Each plan is kept under the TAK server and callsign that made it, like the
 * saved picture: the next certificate holder on a shared browser never sees it.
 */
const write = async (plan: Stored): Promise<Stored> => {
  const scope = await currentScope();
  if (!scope) throw new Error("no TAK callsign to keep it under");
  const db = await openDb();
  if (!db) throw new Error("this browser keeps no stored data here");
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const stored = { ...plan, scope };
  if ("deleted" in plan) store.delete(plan.id);
  else store.put(stored);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  return stored;
};

type Stored = (Plan | { id: string; deleted: true }) & { scope?: string };

/**
 * Plans live in each tab's memory and are written whole, so a second tab editing
 * an older copy would overwrite the first's drafts; each written plan is passed
 * to the other tabs of this browser, which take it if it's newer.
 * ponytail: two tabs saving the same plan within one write's time still race; last write wins.
 */
const tabs = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(DB_NAME);
tabs?.addEventListener("message", async ({ data }: MessageEvent<Stored>) => {
  if (data.scope !== (await currentScope())) return;
  const own = state.plans.find((p) => p.id === data.id);
  if ("deleted" in data) {
    if (!own) return;
    set({ plans: state.plans.filter((p) => p.id !== data.id) });
    if (state.activeId === data.id) setActivePlan(undefined);
  } else if (!own || own.updated < data.updated) {
    const plans = [data, ...state.plans.filter((p) => p.id !== data.id)];
    set({ plans: plans.sort((a, b) => b.updated - a.updated) });
  }
});

const persist = (plan: Stored) =>
  write(plan)
    .then((stored) => tabs?.postMessage(stored))
    .catch((err: unknown) =>
      notifications.show({
        id: "plan-not-saved",
        color: "danger",
        title: "Plan not saved in this browser",
        message: `It will be lost on reload; export it to keep it. (${err instanceof Error ? err.message : String(err)})`,
      }),
    );

let loading: Promise<void> | undefined;

const load = () => {
  loading ??= (async () => {
    const db = await openDb();
    // Not "no plans": the active plan may be stored and merely unreadable now.
    if (!db) throw new Error("browser storage unavailable");
    const scope = await currentScope();
    const all = await request(
      db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<
        (Plan & { scope?: string })[]
      >,
    );
    // Plans saved before they were scoped go to whoever opens them first.
    const unscoped = all.filter((p) => p.scope === undefined);
    if (scope) for (const plan of unscoped) void persist(plan);
    const stored = scope ? all.filter((p) => p.scope === scope || p.scope === undefined) : [];
    // Plans made before the read finished are newer than anything stored.
    const made = new Set(state.plans.map((p) => p.id));
    const plans = [...state.plans, ...stored.filter((p) => !made.has(p.id))];
    set({ plans: plans.sort((a, b) => b.updated - a.updated), status: "loaded" });
    if (state.activeId && !plans.some((p) => p.id === state.activeId)) setActivePlan(undefined);
  })().catch((err: unknown) => {
    console.warn("TAK plans could not be read", err);
    set({ status: "failed" });
  });
  return loading;
};

export const savePlan = (plan: Plan) => {
  const stored = state.plans.find((p) => p.id === plan.id)?.updated ?? 0;
  // Strictly increasing: other tabs take a plan only when it's newer than theirs.
  const next = { ...plan, updated: Math.max(Date.now(), stored + 1) };
  set({ plans: [next, ...state.plans.filter((p) => p.id !== plan.id)] });
  void persist(next);
  return next;
};

export const usePlans = (): PlansState => {
  void load();
  return useSyncExternalStore(changes.subscribe, () => state);
};

/** New items and changes go into this plan instead of straight to TAK; undefined = Live mode. */
export const setActivePlan = (id: string | undefined) => {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // storage denied: the choice lasts until reload
  }
  set({ activeId: id });
};

export const createPlan = (name: string): Plan =>
  savePlan({ id: crypto.randomUUID(), name, updated: 0, entries: [] });

export const renamePlan = (plan: Plan, name: string) => savePlan({ ...plan, name });

export const deletePlan = (plan: Plan) => {
  set({ plans: state.plans.filter((p) => p.id !== plan.id) });
  if (state.activeId === plan.id) setActivePlan(undefined);
  void persist({ id: plan.id, deleted: true });
};

/** The plan as stored now, e.g. after another tab's save. */
export const planById = (id: string): Plan | undefined => state.plans.find((p) => p.id === id);

// Several changes in one go each start from the plan the previous one saved.
const latest = (plan: Plan) => planById(plan.id) ?? plan;

/**
 * Adds or replaces (same uid) drafts and removes others, in one save: a group
 * edit of a thousand items saved, notified and stored the whole plan per item.
 * A changed existing item keeps its first known base.
 */
export const editPlan = (
  stale: Plan,
  { add = [], remove = [] }: { add?: PlanEntry[]; remove?: string[] },
) => {
  const plan = latest(stale);
  const byUid = new Map(plan.entries.map((e) => [e.event.uid, e]));
  for (const uid of remove) byUid.delete(uid);
  for (const entry of add) {
    const previous = byUid.get(entry.event.uid);
    // Re-added at the end, as the newest draft.
    byUid.delete(entry.event.uid);
    byUid.set(entry.event.uid, { ...entry, basedOn: previous?.basedOn ?? entry.basedOn });
  }
  savePlan({ ...plan, entries: [...byUid.values()] });
};

export const addToPlan = (stale: Plan, entry: PlanEntry) => editPlan(stale, { add: [entry] });

/** The plan's draft for `uid` as stored now, not as the last render saw it. */
export const draftOf = (stale: Plan, uid: string): PlanEntry | undefined =>
  latest(stale).entries.find((e) => e.event.uid === uid);

export const removeFromPlan = (stale: Plan, uid: string) => editPlan(stale, { remove: [uid] });
