import { useEffect } from "react";
import { api, type EventResponse } from "../../api.ts";
import { useCallsign } from "../../tak/identity.ts";
import type { UavopsMission } from "../drone-desk/wire/uavops.ts";
import { useRecords } from "./live.ts";
import { TASK_TYPE, TEAM_TYPE } from "./model.ts";
import {
  archivePass,
  type ArchiveStore,
  contextOf,
  type CopyContext,
  latestMissions,
} from "./uavops-archive.ts";
import { COPY_SOURCE } from "./uavops-copy.ts";
import type { UavopsReading } from "./useUavops.ts";

/** The most copies one read lists; one past it is still found by its uid before a copy is made. */
const PAGE = 500;

const read = async (query: Record<string, string>): Promise<EventResponse[]> => {
  const res = await api.events.$get({ query: { types: TASK_TYPE, limit: PAGE, ...query } });
  if (!res.ok) throw new Error(`Failed to read the UAVOps copies (${res.status})`);
  return res.json();
};

/** BattleLog's own API: the archive writes nothing else, and nothing to TAK. */
export const apiStore: ArchiveStore = {
  copies: () => read({ data: JSON.stringify({ lahde: COPY_SOURCE }) }),
  linkedTo: (uid) => read({ takUid: uid }),
  create: async (copy) => (await api.events.$post({ json: copy })).ok,
  patch: async (eventId, baseId, patch) => {
    const res = await api.events[":eventId"].$patch({
      param: { eventId },
      json: { ...patch, baseId },
    });
    return res.ok ? "ok" : res.status === 409 ? "conflict" : "failed";
  },
};

// One pass at a time in the tab, however many drone views mount the archive: a view's pass for missions another has
// just settled finds nothing to do. `done` is the missions the last pass settled, so an unchanged feed reads nothing.
let running = false;
let done: string | undefined;
let queued: (() => void) | undefined;

const keyOf = (missions: readonly UavopsMission[], me: string): string =>
  JSON.stringify([me, ...missions.map((m) => [m.uid, m.state, m.modified]).sort()]);

/** Runs a pass unless one already settled these missions; one asked for while a pass runs follows it. */
export const archiveNow = (
  missions: readonly UavopsMission[],
  ctx: CopyContext,
  me: string,
  store: ArchiveStore = apiStore,
): void => {
  const key = keyOf(missions, me);
  if (key === done) return;
  if (running) {
    queued = () => archiveNow(missions, ctx, me, store);
    return;
  }
  running = true;
  archivePass(store, missions, ctx, me, Date.now)
    .catch(() => false)
    .then((ok) => {
      // A failed write is tried again on the next reading of the feeds.
      done = ok ? key : undefined;
      running = false;
      const next = queued;
      queued = undefined;
      next?.();
    });
};

/** Forgets what the tab settled: for tests. */
export const resetArchive = (): void => {
  running = false;
  done = undefined;
  queued = undefined;
};

/**
 * Keeps BattleLog's record of each UAVOps mission that ended (`uavops-archive.ts`), from the feeds as read. Mount it
 * only where the OpenDefence plugins support is on, with the reading of `useUavopsReading`: it writes BattleLog
 * records, never TAK. It waits for the signed-in callsign, who each write is recorded as, and BattleLog's teams.
 */
export const useUavopsArchive = (reading: UavopsReading | null | undefined): void => {
  const callsign = useCallsign();
  const teams = useRecords(TEAM_TYPE);
  const ready = reading && callsign && teams ? { reading, callsign, teams } : undefined;
  useEffect(() => {
    if (!ready) return;
    const { reading: r, callsign: me, teams: t } = ready;
    archiveNow(latestMissions(r.shown.read, r.now), contextOf(r.shown.read, r.setup, t), me);
  });
};
