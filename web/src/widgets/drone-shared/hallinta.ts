import type { EventResponse } from "../../api.ts";
import {
  dataOf,
  DELETED,
  FREE,
  isDeleted,
  type Reference,
  reference,
  TEAM_STATE_LABELS,
  TEAM_TYPE,
  type TeamState,
  teamState,
  type TeamUnit,
  UNAVAILABLE,
} from "./model.ts";
import type { Plan } from "./records.ts";

/**
 * The hand-made changes of the Hallinta widgets, each planned on the record's
 * current version (see editRecord). None touches `tehtava`. Tiimit neither
 * frees, makes unavailable nor deletes a team a task holds; Resurssit sets
 * any team's state (setTeamState).
 */

/** The task holding the record, if any. */
export const heldBy = (record: Pick<EventResponse, "data">): Reference | undefined =>
  reference(dataOf(record).tehtava);

const held = (record: EventResponse) => {
  const task = heldBy(record);
  return task ? { error: `${record.header}: tehtävällä (${task.label})` } : undefined;
};

const stateNow = (current: EventResponse) =>
  `${current.header}: tila on nyt ${TEAM_STATE_LABELS[teamState(current)]}`;

/**
 * The state Tiimit's toggle turns a team to: a free team to ei käytettävissä,
 * an unavailable one (or an older "lepo") back to vapaa. Undefined when the
 * team is on a task, or a task holds it.
 */
export const manualToggle = (record: Pick<EventResponse, "data">): TeamState | undefined => {
  if (heldBy(record)) return undefined;
  const state = teamState(record);
  if (state === FREE) return UNAVAILABLE;
  if (state === UNAVAILABLE) return FREE;
  return undefined;
};

/** Toggles a team vapaa ↔ ei käytettävissä, if the team still allows it. */
export const toggleManual =
  (to: TeamState): Plan =>
  (current) => {
    const refused = held(current);
    if (refused) return refused;
    if (manualToggle(current) !== to) return { error: stateNow(current) };
    return { data: { ...dataOf(current), tila: to } };
  };

/**
 * TOC's hand-set state in Resurssit: any of the three, held by a task or not
 * (`tehtava` stays). Refused when the team's state is no longer `from`, the
 * one TOC saw, so a change made meanwhile is never silently overwritten.
 */
export const setTeamState =
  (from: TeamState, to: TeamState): Plan =>
  (current) => {
    if (isDeleted(current)) return { error: `${current.header} on poistettu` };
    if (teamState(current) !== from) return { error: stateNow(current) };
    return { data: { ...dataOf(current), tila: to } };
  };

/** Callsigns trimmed, without blanks or repeats (compared case-insensitively). */
export const cleanMembers = (list: string[]): string[] => {
  const out: string[] = [];
  for (const m of list.map((s) => s.trim()).filter(Boolean))
    if (!out.some((o) => o.toLowerCase() === m.toLowerCase())) out.push(m);
  return out;
};

/** Adds or removes one callsign on the team as it is now. */
export const changeMembers =
  (change: { add: string } | { remove: string }): Plan =>
  (current) => {
    const data = dataOf(current);
    const list = Array.isArray(data.jasenet)
      ? data.jasenet.filter((m): m is string => typeof m === "string")
      : [];
    const jasenet =
      "add" in change
        ? cleanMembers([...list, change.add])
        : list.filter((m) => m.trim().toLowerCase() !== change.remove.trim().toLowerCase());
    return { data: { ...data, jasenet } };
  };

/** Who deleted a record, and when: the `poistettu` marker. */
export type Deletion = { by: string; at: string };

/**
 * Deletes a Hallinta record: a new version marked `poistettu`, which the drone
 * views hide; its history stays. A team a task holds is refused.
 */
export const markDeleted =
  (stamp: Deletion): Plan =>
  (current) => {
    if (isDeleted(current)) return { error: `${current.header} on jo poistettu` };
    if (current.type === TEAM_TYPE) {
      const refused = held(current);
      if (refused) return refused;
    }
    return { data: { ...dataOf(current), [DELETED]: stamp } };
  };

/**
 * Sets the team's ORBAT unit, or clears it with undefined, on the team as it is now. A task holding the team does not
 * stop it: the unit only names the team on TAK.
 */
export const setUnit =
  (unit: TeamUnit | undefined): Plan =>
  (current) => {
    const data = { ...dataOf(current) };
    delete data.yksikko;
    return { data: unit ? { ...data, yksikko: { id: unit.id, path: unit.path } } : data };
  };
