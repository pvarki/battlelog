import type { CotEvent } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";

/** `stored`: TAK confirmed the corridor. `missingFeeds`: the feeds it could not be added to. */
export type SendResult = { stored: boolean; missingFeeds: string[] };

type Io = {
  publish: (e: CotEvent) => Promise<boolean>;
  addItem: (feed: string, uid: string) => Promise<void>;
};

// A rejection is a failure like a refusal, so callers only ever see the answer.
const confirmed = (io: Io, event: CotEvent) => io.publish(event).catch(() => false);

/** Adds the item to each feed, one failing not stopping the rest; returns the feeds that failed. */
export const addToFeeds = async (
  uid: string,
  feeds: string[],
  io: Pick<Io, "addItem">,
): Promise<string[]> => {
  const failed: string[] = [];
  for (const feed of feeds) {
    try {
      await io.addItem(feed, uid);
    } catch {
      failed.push(feed);
    }
  }
  return failed;
};

/** Sends the corridor, and only once TAK has confirmed it puts it in the feeds. */
export const sendCorridor = async (
  event: CotEvent,
  feeds: string[],
  io: Io,
): Promise<SendResult> => {
  if (!(await confirmed(io, event))) return { stored: false, missingFeeds: [] };
  return { stored: true, missingFeeds: await addToFeeds(event.uid, feeds, io) };
};

/**
 * Version 1 to 2: old phones refuse version 2 but keep a version 1 they hold, so the old
 * corridor is ended first, and only once TAK confirms that is the new one sent. The ended one
 * stays in its feeds; `feeds` is where the new one goes.
 */
export const replaceCorridor = async (
  end: CotEvent,
  create: CotEvent,
  feeds: string[],
  io: Io,
): Promise<SendResult & { endedOld: boolean }> => {
  if (!(await confirmed(io, end))) return { stored: false, missingFeeds: [], endedOld: false };
  return { ...(await sendCorridor(create, feeds, io)), endedOld: true };
};

/** The loaded feeds whose content includes the item. */
export const feedsHolding = (missions: Mission[], uid: string): string[] =>
  missions.filter((m) => m.itemUids.includes(uid)).map((m) => m.name);
