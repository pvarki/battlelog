import type { MeApi } from "@server/routes/me/me.routes.ts";
import { hc } from "hono/client";
import { useEffect, useState } from "react";
import { noteServerDate } from "../server-clock.ts";

const meApi = hc<MeApi>("/api/v1");

let cached: Promise<string | null> | undefined;

const fetchCallsign = async (): Promise<string | null> => {
  // Local dev has no mTLS proxy in front of the server to say who we are.
  if (import.meta.env.VITE_TAK_CALLSIGN) return import.meta.env.VITE_TAK_CALLSIGN;
  const res = await meApi.me.$get();
  noteServerDate(res);
  if (!res.ok) throw new Error(`Failed to load identity (${res.status})`);
  return (await res.json()).callsign;
};

export type Sender = { uid: string; callsign: string };

/** What a callsign here ends with, so TAK users can tell BattleLog's writes from the person's phone. */
export const BL_TAG = "-BL";

/**
 * Who BattleLog speaks as on TAK. The uid is its own, apart from the person's
 * ATAK; the callsign carries a -BL tag so TAK users can tell the two apart.
 */
export const takSender = (callsign: string | null | undefined): Sender => ({
  uid: `BattleLog-${callsign}`,
  callsign: callsign ? `${callsign}${BL_TAG}` : "",
});

let known: Sender | undefined;

/**
 * Who this browser writes as, once its callsign has been fetched; undefined before that and without one.
 * For the code that stamps what it writes where no one hands it a sender (re-issuing an item).
 */
export const currentSender = (): Sender | undefined => known;

/** The callsign, fetched once per page; a failed fetch is retried on the next call. */
export const loadCallsign = (): Promise<string | null> => {
  cached ??= fetchCallsign().then(
    (callsign) => {
      known = callsign ? takSender(callsign) : undefined;
      return callsign;
    },
    (err) => {
      cached = undefined;
      throw err;
    },
  );
  return cached;
};

/** The user's callsign: the CN of the client certificate TAK also knows them by. */
export const useCallsign = (): string | null | undefined => {
  const [callsign, setCallsign] = useState<string | null>();
  useEffect(() => {
    let current = true;
    loadCallsign().then(
      (value) => current && setCallsign(value),
      () => current && setCallsign(null),
    );
    return () => {
      current = false;
    };
  }, []);
  return callsign;
};
