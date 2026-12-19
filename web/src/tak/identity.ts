import type { MeApi } from "@server/routes/me/me.routes.ts";
import { hc } from "hono/client";
import { useEffect, useState } from "react";
import { noteServerDate } from "../server-clock.ts";

const meApi = hc<MeApi>("/api/v1");

let cached: Promise<string | null> | undefined;

export const verifiedCallsign = async (): Promise<string | null> => {
  const res = await meApi.me.$get({}, { init: { cache: "no-store" } });
  noteServerDate(res);
  if (!res.ok) throw new Error(`Failed to load identity (${res.status})`);
  return (await res.json()).callsign;
};

export type Sender = { uid: string; callsign: string };

/**
 * Who BattleLog speaks as on TAK. The uid is its own, apart from the person's
 * ATAK; the callsign carries a -BL tag so TAK users can tell the two apart.
 */
export const takSender = (callsign: string | null | undefined): Sender => ({
  uid: `BattleLog-${callsign}`,
  callsign: callsign ? `${callsign}-BL` : "",
});

/** The callsign, fetched once per page; a failed fetch is retried on the next call. */
export const loadCallsign = (): Promise<string | null> => {
  if (import.meta.env.VITE_TAK_CALLSIGN) return Promise.resolve(import.meta.env.VITE_TAK_CALLSIGN);
  cached ??= verifiedCallsign().catch((err) => {
    cached = undefined;
    throw err;
  });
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
