import type { EventResponse } from "../../api.ts";
import { FREE, members, TEAM_TYPE, type TeamState } from "../drone-shared/model.ts";
import type { NewRecord } from "../drone-shared/records.ts";

/** "1 drooni", "3 droonia". */
export const droneCount = (n: number): string => (n === 1 ? "1 drooni" : `${n} droonia`);

/** "1 jäsen", "3 jäsentä". */
export const memberCount = (n: number): string => (n === 1 ? "1 jäsen" : `${n} jäsentä`);

/** What blocks creating a team of this name. */
export const teamNameError = (name: string, teams: Pick<EventResponse, "header">[]) => {
  const n = name.trim().toLowerCase();
  if (!n) return "Pakollinen";
  if (teams.some((t) => t.header.trim().toLowerCase() === n)) return "Nimi on jo käytössä";
  return undefined;
};

export const buildTeam = (name: string): NewRecord => {
  const nimi = name.trim();
  const tila: TeamState = FREE;
  return { header: nimi, type: TEAM_TYPE, data: { nimi, jasenet: [], tila } };
};

/**
 * What blocks adding a callsign to a team: a blank, or one already in a team
 * (Pair finds a user's team by callsign, so a callsign is in one team only).
 */
export const memberError = (
  callsign: string,
  teamId: string,
  teams: Pick<EventResponse, "eventId" | "header" | "data">[],
) => {
  const c = callsign.trim().toLowerCase();
  if (!c) return "Pakollinen";
  const other = teams.find((t) => members(t).some((m) => m.trim().toLowerCase() === c));
  if (!other) return undefined;
  return other.eventId === teamId ? "On jo tiimissä" : `Tiimissä ${other.header}`;
};
