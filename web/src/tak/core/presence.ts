import type { CotEvent } from "./cot.ts";
import { MAX_FIX_AGE_MS, newPresenceEvent, type SelfIdentity } from "./self-sa.ts";
import { addTakReceiver, sendCot } from "./session.ts";

/**
 * Who this tab is on TAK. TAK routes mission updates by the uid a connection
 * reports as, so the user is announced on every connect, then whenever
 * nothing else has reported for a while; with the latest shared position, or none.
 */

// Well inside a report's two-minute stale time, so the user never greys out on TAK.
const PRESENCE_INTERVAL_MS = 60_000;

let presence: SelfIdentity | undefined;
/** The latest report with a real position, while the user shares it. */
let positionReport: CotEvent | undefined;
let lastReportAt = 0;
let sharers = 0;
let heartbeat: ReturnType<typeof setInterval> | undefined;

/** Sends the user's own report; while their position is shared, it's kept for re-sending. */
export const reportPosition = (event: CotEvent): boolean => {
  if (!sendCot(event)) return false;
  lastReportAt = Date.now();
  if (sharers > 0 && (event.lat !== 0 || event.lon !== 0)) positionReport = event;
  return true;
};

const announce = (force: boolean) => {
  const now = Date.now();
  if (!presence) return;
  if (!force && now - lastReportAt < PRESENCE_INTERVAL_MS) return;
  // An old fix re-dated now would show a position the device no longer has as current.
  const last =
    positionReport && now - positionReport.time < MAX_FIX_AGE_MS ? positionReport : undefined;
  const report = last
    ? { ...last, time: now, start: now, stale: now + (last.stale - last.time) }
    : newPresenceEvent(presence, navigator.platform, now);
  reportPosition(report);
  // The re-dated copy only repeats the fix: kept as the fix, it would stay fresh forever.
  if (last) positionReport = last;
};

/** Who this tab is on TAK. */
export const setTakPresence = (self: SelfIdentity | undefined) => {
  const known = presence?.uid === self?.uid;
  presence = self;
  if (!known) announce(true);
};

/**
 * Held by each map that shares the user's position: only then is the latest
 * report kept for re-sending. When the last one lets go, a report without a
 * position goes out, so the last fix doesn't linger on TAK.
 */
export const holdPositionSharing = (): (() => void) => {
  sharers++;
  return () => {
    if (--sharers > 0 || !positionReport) return;
    positionReport = undefined;
    announce(true);
  };
};

addTakReceiver({
  connected: () => {
    announce(true);
    // Sending fails quietly while disconnected, so the heartbeat can run for the page's life.
    if (!heartbeat) heartbeat = setInterval(() => announce(false), PRESENCE_INTERVAL_MS / 2);
  },
});
