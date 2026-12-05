import { useEffect, useRef, useSyncExternalStore } from "react";
import { createListeners } from "../../listeners.ts";
import type { TakItem } from "../core/cot.ts";
import { loadSavedMission, saveMission } from "../core/picture-cache.ts";
import { addTakReceiver } from "../core/session.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import { MISSION_CHANGE_TYPE, parseMissionChanges } from "./changes.ts";
import {
  fetchInvitedMissions,
  fetchMission,
  fetchMissionItem,
  fetchMissionItems,
  fetchMissions,
  isAccessDenied,
  MAX_MISSION_ITEMS,
  type Mission,
} from "./missions.ts";

/**
 * Missions from TAK while something holds them, and the items of the missions
 * somebody wants. A mission's items load once (or from the copy saved in this
 * browser while the mission is unchanged) and then follow its changes: TAK's
 * change notices for subscribed missions say when to look, the list's item
 * uids (polled as a safety net) say what changed. Only added items are
 * fetched, one by one; a full download happens for a mission seen for the
 * first time, changed since its saved copy, or changed beyond `MAX_ITEM_FETCHES`.
 */

export type MissionContents =
  | { kind: "loading" }
  | { kind: "loaded"; version: string; items: TakItem[] }
  | { kind: "no-access" }
  | { kind: "failed" };

export type MissionsState = {
  /** null until the first list arrives. */
  missions: Mission[] | null;
  listFailed: boolean;
  contents: ReadonlyMap<string, MissionContents>;
  /** Missions this client is invited to, by name. */
  invitations: string[];
};

// A safety net: subscribed missions stream their changes, and the list is 300 KB on a busy server.
const POLL_MS = 5 * 60_000;
const MAX_ITEM_FETCHES = 50;

let state: MissionsState = {
  missions: null,
  listFailed: false,
  contents: new Map(),
  invitations: [],
};
const changes = createListeners();
// Per holder (the Map page, each map widget): what it wants loaded.
const wantedBy = new Map<string, ReadonlySet<string>>();
const isWanted = (name: string) => [...wantedBy.values()].some((names) => names.has(name));
let holders = 0;
let clientUid: string | undefined;
// True from a poll's start until the loop stops, so a quick unmount/remount can't start a second loop.
let polling = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const set = (patch: Partial<MissionsState>) => {
  state = { ...state, ...patch };
  changes.notify();
};

const setContents = (name: string, contents: MissionContents) => {
  // Live adds, reconciles and saved copies grow a mission too, not only full downloads.
  if (contents.kind === "loaded" && contents.items.length > MAX_MISSION_ITEMS) {
    setContents(name, { kind: "failed" });
    return;
  }
  const next = new Map(state.contents);
  next.set(name, contents);
  set({ contents: next });
  if (contents.kind === "loaded") {
    void saveMission(name, contents.version, contents.items).catch((err) =>
      console.warn(`Saving TAK mission ${name} failed`, err),
    );
  }
};

// Never a real version: contents that missed an item stay due for another reconcile.
const INCOMPLETE = "";

/** The items for `uids`; not `complete` when a fetch failed (a uid without a map item isn't a failure). */
const fetchItems = async (uids: string[]) => {
  let complete = true;
  const fetched = await Promise.all(
    uids.map((uid) =>
      fetchMissionItem(uid).catch(() => {
        complete = false;
        return undefined;
      }),
    ),
  );
  return { items: fetched.filter((item): item is TakItem => !!item), complete };
};

/**
 * `items` brought in line with the mission's uids: removed ones dropped, added
 * ones fetched, and `refetch` (ones a notice said changed) fetched again if
 * the mission still lists them. Undefined when too many to fetch one by one.
 */
const reconciled = async (items: TakItem[], mission: Mission, refetch: Iterable<string> = []) => {
  const uids = new Set(mission.itemUids);
  const have = new Set(items.map((i) => i.uid));
  const changed = [...refetch].filter((uid) => uids.has(uid) && have.has(uid));
  const wanted = [...mission.itemUids.filter((uid) => !have.has(uid)), ...changed];
  if (wanted.length > MAX_ITEM_FETCHES) return undefined;
  const fetched = await fetchItems(wanted);
  // A refetch that failed keeps the copy already here.
  const replaced = new Set(fetched.items.map((i) => i.uid));
  const kept = items.filter((i) => uids.has(i.uid) && !replaced.has(i.uid));
  return { ...fetched, items: [...kept, ...fetched.items] };
};

// The latest request per mission; an older response arriving later is dropped.
const latestRequest = new Map<string, number>();
let requests = 0;

const refreshContents = async (mission: Mission, refetch: Iterable<string> = []) => {
  const current = state.contents.get(mission.name);
  if (current?.kind === "loaded" && current.version === mission.version) return;
  if (current?.kind === "loading") return;
  const request = ++requests;
  latestRequest.set(mission.name, request);
  if (current?.kind !== "loaded") setContents(mission.name, { kind: "loading" });
  try {
    const download = async () => ({ items: await fetchMissionItems(mission.name), complete: true });
    const saved =
      current?.kind === "loaded"
        ? undefined
        : await loadSavedMission(mission.name).catch(() => undefined);
    // A copy from an earlier visit holds only while the mission is unchanged: anything in it may have changed since.
    const result =
      current?.kind === "loaded"
        ? ((await reconciled(current.items, mission, refetch)) ?? (await download()))
        : saved?.version === mission.version
          ? { items: saved.items, complete: true }
          : await download();
    if (latestRequest.get(mission.name) !== request) return;
    const version = result.complete ? mission.version : INCOMPLETE;
    setContents(mission.name, { kind: "loaded", version, items: result.items });
  } catch (err) {
    if (latestRequest.get(mission.name) !== request) return;
    if (isAccessDenied(err)) setContents(mission.name, { kind: "no-access" });
    // A failed refresh keeps the items already on the map; the next poll tries again.
    else if (current?.kind !== "loaded") setContents(mission.name, { kind: "failed" });
    else console.warn(`TAK mission ${mission.name} refresh failed`, err);
  }
};

const refreshWanted = () => {
  for (const mission of state.missions ?? []) {
    if (isWanted(mission.name)) void refreshContents(mission);
  }
};

const unavailable = new Set<string>();

/**
 * TAK's list and the invite-only missions it leaves out: those this client is
 * invited to, wanted, or named in `also`, each fetched by name.
 */
const fetchAll = async (also: string[]) => {
  const [listed, invitations] = await Promise.all([
    fetchMissions(),
    clientUid ? fetchInvitedMissions(clientUid).catch(() => state.invitations) : state.invitations,
  ]);
  const listedNames = new Set(listed.map((m) => m.name));
  const wanted = [...wantedBy.values()].flatMap((names) => [...names]);
  // A mission gone or closed to us stays wanted (it's still shown in saved settings) but isn't
  // asked for again every poll; a fresh invitation or a write naming it asks again.
  const retried = new Set([...invitations, ...also]);
  const hidden = [...new Set([...invitations, ...wanted, ...also])].filter(
    (name) => !listedNames.has(name) && (!unavailable.has(name) || retried.has(name)),
  );
  const fetched = await Promise.all(
    hidden.map(async (name) => {
      const mission = await fetchMission(name).catch(() => null);
      // null: a transient failure, tried again; undefined: TAK says it's gone or closed.
      if (mission === undefined) unavailable.add(name);
      else if (mission) unavailable.delete(name);
      return mission ?? undefined;
    }),
  );
  const missions = [...listed, ...fetched.filter((m): m is Mission => !!m)];
  return { missions, invitations };
};

const applyList = ({ missions, invitations }: Awaited<ReturnType<typeof fetchAll>>) => {
  // A deleted or renamed mission takes its items off the map with it.
  const names = new Set(missions.map((m) => m.name));
  const contents = new Map([...state.contents].filter(([name]) => names.has(name)));
  // A load still under way for a mission now gone must not bring its items back.
  for (const name of latestRequest.keys()) if (!names.has(name)) latestRequest.delete(name);
  set({ missions, listFailed: false, contents, invitations });
  refreshWanted();
};

/** Refetches the list now, e.g. to read back a write to one of `also`, and returns it. */
export const refreshMissions = async (also: string[] = []): Promise<Mission[]> => {
  const all = await fetchAll(also);
  applyList(all);
  return all.missions;
};

const poll = async () => {
  timer = undefined;
  try {
    applyList(await fetchAll([]));
  } catch (err) {
    console.warn("TAK mission list failed", err);
    set({ listFailed: true });
  }
  if (holders > 0) timer = setTimeout(() => void poll(), POLL_MS);
  else polling = false;
};

let nextHolder = 0;

/**
 * Keeps the mission list fresh while held and loads the contents of the
 * missions the holder `want`s (those shown on the map or open in the drawer).
 * With `uid`, the list includes the invite-only missions that client is invited to.
 */
export const holdMissions = (uid?: string) => {
  const holder = `holder-${++nextHolder}`;
  if (uid) clientUid = uid;
  holders++;
  if (!polling) {
    polling = true;
    void poll();
  }
  return {
    want: (names: Iterable<string>) => {
      wantedBy.set(holder, new Set(names));
      refreshWanted();
    },
    release: () => {
      wantedBy.delete(holder);
      if (--holders > 0) return;
      // Nothing holds missions: stop the loop now, not after one more large fetch.
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
        polling = false;
      }
    },
  };
};

/** `holdMissions` for as long as the calling component is mounted. */
export const useMissionsSync = (names: string[], uid?: string) => {
  const hold = useRef<ReturnType<typeof holdMissions>>(undefined);
  useEffect(() => {
    if (uid) clientUid = uid;
  }, [uid]);
  useEffect(() => {
    const held = holdMissions();
    hold.current = held;
    return held.release;
  }, []);
  const key = names.join("\n");
  useEffect(() => {
    hold.current?.want(key ? key.split("\n") : []);
  }, [key]);
};

/** The missions as they are now, outside React. */
export const getMissions = (): MissionsState => state;

export const useMissions = (): MissionsState =>
  useSyncExternalStore(changes.subscribe, () => state);

const NOTICE_DELAY_MS = 1_000;
const LIST_REFRESH_GAP_MS = 15_000;
/** Uids named by notices, by mission, until that mission is fetched again. */
const noticed = new Map<string, Set<string>>();
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let listTimer: ReturnType<typeof setTimeout> | undefined;
let lastListRefresh = 0;

/** Each noticed mission as TAK has it now; its contents then follow that, not the notice. */
const refreshNoticed = async () => {
  noticeTimer = undefined;
  const due = new Map(noticed);
  noticed.clear();
  const fetched = await Promise.all(
    [...due.keys()].map((name) => fetchMission(name).catch(() => undefined)),
  );
  const missions = fetched.filter((m): m is Mission => !!m);
  const byName = new Map(missions.map((m) => [m.name, m]));
  if (state.missions) set({ missions: state.missions.map((m) => byName.get(m.name) ?? m) });
  for (const mission of missions) void refreshContents(mission, due.get(mission.name));
};

/** The list again, at most every LIST_REFRESH_GAP_MS whatever arrives meanwhile. */
const refreshListSoon = () => {
  if (listTimer) return;
  const wait = Math.max(0, lastListRefresh + LIST_REFRESH_GAP_MS - Date.now());
  listTimer = setTimeout(() => {
    listTimer = undefined;
    lastListRefresh = Date.now();
    void refreshMissions().catch(() => undefined);
  }, wait);
};

/**
 * TAK's change notice for a subscribed mission; true when `event` was one.
 * Anyone on TAK can send one, so it only says where to look: the missions it
 * names are fetched from TAK again, and other changes (files, the mission
 * itself) refresh the list.
 */
export const receiveMissionChange = (event: CotEvent): boolean => {
  if (event.type !== MISSION_CHANGE_TYPE) return false;
  for (const { mission, type, uid } of parseMissionChanges(event)) {
    const aboutItems = (type === "ADD_CONTENT" || type === "REMOVE_CONTENT") && uid;
    // Only missions loaded here: a notice must not make this browser fetch on a sender's say-so.
    if (!aboutItems) refreshListSoon();
    else if (state.contents.get(mission)?.kind === "loaded")
      noticed.set(mission, (noticed.get(mission) ?? new Set()).add(uid));
  }
  if (noticed.size > 0 && !noticeTimer)
    noticeTimer = setTimeout(() => void refreshNoticed(), NOTICE_DELAY_MS);
  return true;
};

/** Each loaded Data Sync feed's item uids, by feed name. */
export const feedItemUids = (state: MissionsState): Map<string, Set<string>> =>
  new Map(
    [...state.contents].flatMap(([name, contents]) =>
      contents.kind === "loaded" ? [[name, new Set(contents.items.map((i) => i.uid))]] : [],
    ),
  );

addTakReceiver({ live: receiveMissionChange });
