import type { EventResponse } from "../../api.ts";
import type { TakLink } from "../../tak/links.ts";
import { notAhead, type Read } from "../drone-desk/board/read.ts";
import { type DeskSetup, pathOf } from "../drone-desk/board/setup.ts";
import type { OdmainMark, OdmainRequest } from "../drone-desk/wire/odmain.ts";
import type { MissionResult, MissionState, UavopsMission } from "../drone-desk/wire/uavops.ts";
import {
  dataOf,
  DELETED,
  DRONE_WIDGET_CREATES,
  type HistoryEntry,
  isDeleted,
  type Reference,
  TASK_TYPE,
  type TaskStatus,
  teamUnit,
  text,
  URGENT,
} from "./model.ts";
import {
  marksOf,
  mgrsOf,
  missionTitle,
  requestsById,
  TAK_KIND_WORDS,
  UNFINISHED,
  UNKNOWN_UNIT,
} from "./uavops.ts";
import {
  byAge,
  copiedUid,
  COPY_SOURCE,
  type CopyFacts,
  factsOf,
  isUavopsCopy,
} from "./uavops-copy.ts";
import { REASONS } from "./uavops-write.ts";

// BattleLog's own record of a UAVOps mission that ended (Done, Aborted or Cancelled), for the log and after-action
// reports. TAK stays the source of truth: the record is a read-only copy, a `form-flight-task` linked to the mission's
// CoT uid at `data.tak.uid` (the server's `takUid` filter), and is never written back to TAK. Any drone view with the
// OpenDefence plugins support on makes the copies (`useUavopsArchive`). With no unique key on the server, two browsers
// may both make one: readers keep the oldest per uid (`oneCopyEach`), and a browser marks its own newer duplicates
// deleted.

/** `data.poistettu.syy` of a copy that lost the race to an older one. */
export const DUPLICATE = "kaksoiskappale";
/** `data.poistettu.syy` of a copy whose mission left its final state: it comes back when the mission ends again. */
export const REOPENED = "avattu";

/** The CoT type of a mission route, as `data.tak.cotType` names it. */
const ROUTE_TYPE = "b-m-r";

/** The ending states of a mission: those not in `UNFINISHED`. */
export const isFinal = (state: MissionState): boolean => !UNFINISHED.has(state);

/** What a BattleLog task is in for each ending state of a mission. */
const STATUS_OF: Partial<Record<MissionState, TaskStatus>> = {
  done: "Raportoitu",
  abort: "Peruttu",
  cancel: "Peruttu",
};

/** A mission's result as the Finnish report says it. */
export const RESULT_WORDS: Record<MissionResult, string> = {
  ahit: "Oletettu osuma",
  amiss: "Oletettu ohi",
  dest: "Tuhottu",
  dmg: "Vaurioitettu",
  hit: "Osuma",
  miss: "Ohi",
  unk: "Ei tiedossa",
  full: "Tehty kokonaan",
  part: "Osittain tehty",
  nil: "Ei havaintoja",
};

const reasonWord = (reason: string | undefined): string | undefined =>
  REASONS.find((r) => r.value === reason)?.label;

const iso = (s: number): string => new Date(s * 1000).toISOString();

/** What the copy of a mission is built from, besides the mission. */
export type CopyContext = {
  marks: ReadonlyMap<string, OdmainMark>;
  requests: ReadonlyMap<string, Pick<OdmainRequest, "name">>;
  setup: DeskSetup;
  /** BattleLog's teams: the one whose ORBAT unit is the mission's team is the copy's `tiimi`. */
  teams: readonly Pick<EventResponse, "eventId" | "header" | "data">[];
};

/** The context of the feeds as read, with BattleLog's teams. */
export const contextOf = (
  read: Read,
  setup: DeskSetup,
  teams: CopyContext["teams"],
): CopyContext => ({ marks: marksOf(read), requests: requestsById(read), setup, teams });

/** The one BattleLog team with the mission's unit; none when no team, or more than one, has it. */
const teamOf = (teams: CopyContext["teams"], unit: string | undefined): Reference | undefined => {
  if (unit === undefined) return undefined;
  const found = teams.filter((t) => teamUnit(t)?.id === unit);
  const [team] = found;
  return found.length === 1 && team ? { eventId: team.eventId, label: team.header } : undefined;
};

/** A copy to create: the event's fields. */
export type NewCopy = {
  header: string;
  type: typeof TASK_TYPE;
  eventTime: string;
  locationPoint?: { lat: number; lng: number };
  inputSource: typeof COPY_SOURCE;
  data: Record<string, unknown>;
};

/**
 * The record of an ended mission, made at `now` (epoch milliseconds). Done is Raportoitu with the result, the comment
 * and the number of finds; Aborted and Cancelled are Peruttu, with Abort's reason.
 */
export const copyOf = (m: UavopsMission, ctx: CopyContext, now: number): NewCopy => {
  const tila = STATUS_OF[m.state] ?? "Peruttu";
  const mark = m.target === undefined ? undefined : ctx.marks.get(m.target);
  const target = mgrsOf(mark?.point);
  const path = m.team === undefined ? undefined : (pathOf(ctx.setup, m.team) ?? UNKNOWN_UNIT);
  const tiimi = teamOf(ctx.teams, m.team);
  const by = m.changedBy ?? COPY_SOURCE;
  const ended = iso(m.modified);
  const reason = reasonWord(m.reason);
  const findings = [
    m.comment,
    m.finds === undefined ? undefined : `Merkintöjä: ${m.finds}`,
    m.observer === undefined ? undefined : `Havaitsija: ${m.observer}`,
  ].filter((line): line is string => line !== undefined && line !== "");
  const historia: HistoryEntry[] = [{ tila, by, at: ended }];
  const link: TakLink = { uid: m.uid, cotType: ROUTE_TYPE, observedAt: ended };
  const facts: CopyFacts = {
    numero: m.number,
    tila: m.state,
    mod: m.modified,
    kopioitu: new Date(now).toISOString(),
    ...(m.changedBy === undefined ? {} : { by: m.changedBy }),
    ...(m.requester === undefined ? {} : { tilaaja: m.requester }),
    ...(m.team === undefined || path === undefined ? {} : { yksikko: { id: m.team, path } }),
    ...(m.requestId === undefined ? {} : { pyynto: m.requestId }),
    ...(m.result === undefined ? {} : { tulos: m.result }),
    ...(m.source === undefined ? {} : { lahde: m.source }),
    ...(m.reason === undefined ? {} : { syy: m.reason }),
  };
  return {
    header: missionTitle(m, mark, ctx.requests),
    type: TASK_TYPE,
    eventTime: iso(m.start),
    ...(mark?.point ? { locationPoint: { lat: mark.point.lat, lng: mark.point.lon } } : {}),
    inputSource: COPY_SOURCE,
    data: {
      tila,
      alkaa: iso(m.start),
      paattyy: iso(m.end),
      tehtavatyyppi: TAK_KIND_WORDS[m.kind],
      prioriteetti: m.priority === "high" ? URGENT : "normaali",
      ...(target === undefined ? {} : { kohde: target }),
      ...(tiimi === undefined ? {} : { tiimi }),
      paattyi: ended,
      ...(m.state === "done"
        ? {
            tulos: m.result === undefined ? "Valmis" : RESULT_WORDS[m.result],
            ...(findings.length ? { havainnot: findings.join("\n") } : {}),
          }
        : {
            peruutus_syy:
              m.state === "abort"
                ? `Keskeytetty${reason ? `: ${reason.toLowerCase()}` : ""}`
                : "Peruttu UAVOpsissa",
          }),
      historia,
      lahde: COPY_SOURCE,
      tak: link,
      uavops: facts,
    },
  };
};

/** One write of the archive: a new copy, or a new version of one read as `baseId`. */
export type ArchiveStep =
  | { kind: "create"; uid: string; copy: NewCopy }
  | {
      kind: "update";
      uid: string;
      eventId: string;
      baseId: string;
      patch: Pick<NewCopy, "header" | "eventTime" | "locationPoint" | "data">;
    }
  | { kind: "delete"; uid: string; eventId: string; baseId: string; data: Record<string, unknown> };

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The task keys a copy maps: a new version of the copy sets them afresh. */
const TASK_KEYS: readonly string[] = DRONE_WIDGET_CREATES[TASK_TYPE] ?? [];

/** What `who` deleted at `at`, and why. */
const deleted = (
  event: EventResponse,
  who: string,
  at: string,
  syy: string,
): Record<string, unknown> => ({ ...dataOf(event), [DELETED]: { by: who, at, syy } });

const reasonDeleted = (event: Pick<EventResponse, "data">): string | undefined => {
  const v = dataOf(event)[DELETED];
  return typeof v === "object" && v !== null ? text((v as { syy?: unknown }).syy) : undefined;
};

/**
 * The writes that bring the copies of one mission (`copies`: every record linked to its uid, deleted ones too) in line
 * with it, as `me` at `now` (epoch milliseconds). `mission` is undefined when the feed no longer has it.
 * - `me`'s own copies newer than the oldest are marked deleted as duplicates; another browser's are its to delete.
 * - An ended mission with no copy gets one, or the copy its reopening deleted comes back. A copy of an older version
 *   (another ending state, a changed report) gets a new version; one of this version is left alone.
 * - A mission no longer ended deletes its copies as reopened, so that it is not listed twice while TAK shows it live.
 */
export const archiveSteps = (
  mission: UavopsMission | undefined,
  copies: readonly EventResponse[],
  ctx: CopyContext,
  me: string,
  now: number,
): ArchiveStep[] => {
  const at = new Date(now).toISOString();
  const own = copies.filter(isUavopsCopy);
  const live = own.filter((c) => !isDeleted(c)).sort(byAge);
  const [keeper, ...newer] = live;
  const steps: ArchiveStep[] = [];
  const uid = mission?.uid ?? (keeper && copiedUid(keeper)) ?? "";
  const dropDuplicates = (from: EventResponse[]) => {
    for (const c of from)
      if (same(c.createdBy, me))
        steps.push({
          kind: "delete",
          uid,
          eventId: c.eventId,
          baseId: c.id,
          data: deleted(c, me, at, DUPLICATE),
        });
  };
  if (mission === undefined) {
    dropDuplicates(newer);
    return steps;
  }
  if (!isFinal(mission.state)) {
    for (const c of live)
      steps.push({
        kind: "delete",
        uid,
        eventId: c.eventId,
        baseId: c.id,
        data: deleted(c, me, at, REOPENED),
      });
    return steps;
  }
  dropDuplicates(newer);
  const copy = copyOf(mission, ctx, now);
  const reopened = own.filter((c) => isDeleted(c) && reasonDeleted(c) === REOPENED).sort(byAge)[0];
  const base = keeper ?? reopened;
  if (base === undefined) {
    steps.push({ kind: "create", uid, copy });
    return steps;
  }
  const facts = factsOf(base);
  if (keeper !== undefined && facts.tila === mission.state && facts.mod === mission.modified)
    return steps;
  // What the copy maps is replaced as a whole (a result does not outlive a change to Aborted); anything else a version
  // added stays. The history grows by the new ending.
  const before = dataOf(base);
  const kept = Object.fromEntries(
    Object.entries(before).filter(([key]) => key !== DELETED && !TASK_KEYS.includes(key)),
  );
  const history = Array.isArray(before.historia) ? before.historia : [];
  const data = {
    ...kept,
    ...copy.data,
    historia: [...history, ...(copy.data.historia as HistoryEntry[])],
    uavops: { ...(copy.data.uavops as CopyFacts), kopioitu: facts.kopioitu ?? at },
  };
  steps.push({
    kind: "update",
    uid,
    eventId: base.eventId,
    baseId: base.id,
    patch: {
      header: copy.header,
      eventTime: copy.eventTime,
      ...(copy.locationPoint ? { locationPoint: copy.locationPoint } : {}),
      data,
    },
  });
  return steps;
};

/** The latest version of each mission on the feed at `now` (epoch milliseconds), not ahead of the clock. */
export const latestMissions = (read: Read, now: number): UavopsMission[] => {
  const latest = new Map<string, UavopsMission>();
  for (const { item } of notAhead(read.missions, Math.floor(now / 1000))) {
    const seen = latest.get(item.uid);
    if (seen === undefined || item.modified > seen.modified) latest.set(item.uid, item);
  }
  return [...latest.values()];
};

/** What the archive reads and writes: BattleLog's own API, never TAK. */
export type ArchiveStore = {
  /** The copies the server has (latest versions, deleted ones too); may miss some past its page. */
  copies: () => Promise<EventResponse[]>;
  /** Every record linked to the mission `uid` (latest versions, deleted ones too). */
  linkedTo: (uid: string) => Promise<EventResponse[]>;
  create: (copy: NewCopy) => Promise<boolean>;
  /** A new version on `baseId`; "conflict" when another version superseded it (409). */
  patch: (
    eventId: string,
    baseId: string,
    patch: Partial<Pick<NewCopy, "header" | "eventTime" | "locationPoint" | "data">>,
  ) => Promise<"ok" | "conflict" | "failed">;
};

const apply = async (
  store: ArchiveStore,
  step: ArchiveStep,
): Promise<"ok" | "conflict" | "failed"> => {
  if (step.kind === "create") return (await store.create(step.copy)) ? "ok" : "failed";
  if (step.kind === "update") return store.patch(step.eventId, step.baseId, step.patch);
  return store.patch(step.eventId, step.baseId, { data: step.data });
};

/**
 * Brings one mission's copies in line, planned on the server's records linked to its uid as they are now: the list
 * the pass read may be behind. A 409 means another browser wrote first: read and plan again. After a copy is made,
 * the records are read once more, so a duplicate another browser made at the same time is settled at once.
 */
const settle = async (
  store: ArchiveStore,
  uid: string,
  mission: UavopsMission | undefined,
  ctx: CopyContext,
  me: string,
  now: () => number,
): Promise<boolean> => {
  let created = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    // Once this pass made a copy, a read that does not show it yet makes no second one.
    const steps = archiveSteps(mission, await store.linkedTo(uid), ctx, me, now()).filter(
      (s) => !(created && s.kind === "create"),
    );
    if (steps.length === 0) return true;
    let conflict = false;
    for (const step of steps) {
      const result = await apply(store, step);
      if (result === "failed") return false;
      if (result === "conflict") conflict = true;
      if (step.kind === "create") created = true;
    }
    if (!conflict && !steps.some((s) => s.kind === "create")) return true;
  }
  return false;
};

/**
 * One pass of the archive over the missions on the feed: each mission whose copies are not in line with it, by the
 * list of copies, is settled on the records linked to it. So is each mission no longer on the feed whose copies have
 * a duplicate. Resolves whether every write landed.
 */
export const archivePass = async (
  store: ArchiveStore,
  missions: readonly UavopsMission[],
  ctx: CopyContext,
  me: string,
  now: () => number,
): Promise<boolean> => {
  const byUid = new Map<string, EventResponse[]>();
  for (const c of await store.copies()) {
    const uid = isUavopsCopy(c) ? copiedUid(c) : undefined;
    if (uid !== undefined) byUid.set(uid, [...(byUid.get(uid) ?? []), c]);
  }
  const onFeed = new Map(missions.map((m) => [m.uid, m] as const));
  const uids = new Set([...onFeed.keys(), ...byUid.keys()]);
  let ok = true;
  for (const uid of uids) {
    const mission = onFeed.get(uid);
    if (archiveSteps(mission, byUid.get(uid) ?? [], ctx, me, now()).length === 0) continue;
    if (!(await settle(store, uid, mission, ctx, me, now))) ok = false;
  }
  return ok;
};
