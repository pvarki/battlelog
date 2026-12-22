import type { EventResponse } from "../../api.ts";

let n = 0;
/** A minimal event row for tests. */
export const row = (over: Partial<EventResponse> & { data?: unknown }): EventResponse => {
  n++;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id,
    eventId: id,
    createdBy: "HQ-1",
    updatedBy: null,
    createdAt: "2026-12-20T16:00:00.000Z",
    header: `event ${n}`,
    eventTime: null,
    tags: null,
    hcoeDomains: null,
    admiraltyReliability: null,
    admiraltyAccuracy: null,
    location: null,
    locationPoint: null,
    inputSource: null,
    sourceUri: null,
    type: null,
    data: null,
    diaryNumber: null,
    ...over,
  };
};

/**
 * A record with only a tunnus and a state, the shape of the oldest drone
 * records: for the state and picker helpers, which read any record's `tila`.
 */
export const drone = (tunnus: string, tila: string) =>
  row({ type: "form-drone", header: tunnus, data: { tunnus, tila } });

/**
 * A drone type as Kalusto's Droonit Form saves it: the name is the header
 * (no data.nimi or tunniste), the required choices, and Poistettu "Ei". The
 * Form leaves out a field never filled in (it drops only empty values), so
 * Aseistettu is absent unless it was ticked; ticked and then unticked it is
 * saved as false. `data` adds the optional fields.
 */
export const droneType = (nimi: string, data: Record<string, unknown> = {}) =>
  row({
    type: "form-drone",
    header: nimi,
    data: { runko: "VTOL", tehtavalaji: "Tiedustelu", linkki: "Kuitu", poistettu: "Ei", ...data },
  });

/** A fuze (Sytytin) as Kalusto's Sytyttimet Form saves it: the name is the header. */
export const fuze = (nimi: string) =>
  row({ type: "form-drone-fuze", header: nimi, data: { poistettu: "Ei" } });

export const team = (nimi: string, tila: string, jasenet: string[]) =>
  row({ type: "drone-team", header: nimi, data: { nimi, tila, jasenet } });

export const task = (data: Record<string, unknown>, over: Partial<EventResponse> = {}) =>
  row({ type: "form-flight-task", header: "Tiedustelu B", data, ...over });
