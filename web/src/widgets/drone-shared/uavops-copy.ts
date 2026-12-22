import type { EventResponse } from "../../api.ts";
import { linkOfEvent } from "../../tak/links.ts";
import type { MissionResult, MissionState } from "../drone-desk/wire/uavops.ts";
import { dataOf, isDeleted, TASK_TYPE, text } from "./model.ts";

// What the drone views need to know of BattleLog's copies of ended UAVOps missions (`uavops-archive.ts` makes them):
// which tasks are copies, read only here, and which copy of a mission to show when two browsers both made one.

/** `data.lahde` of a copy, and its event's `inputSource`. */
export const COPY_SOURCE = "UAVOps";

/** The mission's facts a copy keeps that a BattleLog task has no field for. */
export type CopyFacts = {
  /** `n`: the creating device's number for the mission. */
  numero: number;
  /** The mission's state on the wire: `done`, `abort` or `cancel`. */
  tila: MissionState;
  /** `mod` of the version copied, epoch seconds: a newer one makes a new version of the copy. */
  mod: number;
  /** When the copy was first made, ISO: of two copies, the older is kept. */
  kopioitu: string;
  /** The callsign of the mission's last state change. */
  by?: string;
  /** The requester's callsign. */
  tilaaja?: string;
  /** The team's ORBAT unit. */
  yksikko?: { id: string; path: string };
  /** The ODMain request it was planned from. */
  pyynto?: string;
  /** The result as the wire has it, its source, and an Abort's reason. */
  tulos?: MissionResult;
  lahde?: string;
  syy?: string;
};

/** Whether the task is BattleLog's copy of a UAVOps mission: read only here, as TAK owns it. */
export const isUavopsCopy = (event: Pick<EventResponse, "type" | "data">): boolean =>
  event.type === TASK_TYPE &&
  dataOf(event).lahde === COPY_SOURCE &&
  linkOfEvent(event) !== undefined;

/** The mission uid a copy is of. */
export const copiedUid = (event: Pick<EventResponse, "data">): string | undefined =>
  linkOfEvent(event)?.uid;

export const factsOf = (event: Pick<EventResponse, "data">): Partial<CopyFacts> => {
  const v = dataOf(event).uavops;
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Partial<CopyFacts>) : {};
};

/** Oldest copy first: by when it was first made, then by event id, so every browser picks the same one. */
export const byAge = (a: EventResponse, b: EventResponse): number => {
  const [x, y] = [text(factsOf(a).kopioitu), text(factsOf(b).kopioitu)];
  return x < y ? -1 : x > y ? 1 : a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
};

/**
 * The events with one copy per mission: the oldest of a mission's copies stays, its newer duplicates go. Every other
 * event stays as it is, in its order.
 */
export const oneCopyEach = <T extends EventResponse>(events: readonly T[]): T[] => {
  const oldest = new Map<string, T>();
  for (const e of events) {
    const uid = isUavopsCopy(e) && !isDeleted(e) ? copiedUid(e) : undefined;
    if (uid === undefined) continue;
    const kept = oldest.get(uid);
    if (kept === undefined || byAge(e, kept) < 0) oldest.set(uid, e);
  }
  return events.filter((e) => {
    const uid = isUavopsCopy(e) && !isDeleted(e) ? copiedUid(e) : undefined;
    return uid === undefined || oldest.get(uid) === e;
  });
};
