import type { CotEvent } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";

/** `stored`: TAK confirmed the corridor. `missingFeeds`: the feeds it could not be added to. */
export type SendResult = { stored: boolean; missingFeeds: string[] };

export type Io = {
  publish: (e: CotEvent) => Promise<boolean>;
  addItem: (feed: string, uid: string) => Promise<void>;
};

/**
 * How long a corridor write waits on TAK for one confirmation or one feed write. A wait that runs out
 * counts as unconfirmed, so the user can leave or retry, and a retry keeps the uid.
 */
export const SEND_WAIT_MS = 15_000;

/** The answer, or `late()` once the wait runs out; the request itself goes on unwatched. */
export const within = <T>(work: Promise<T>, late: () => T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        resolve(late());
      } catch (err) {
        reject(err);
      }
    }, SEND_WAIT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

/** A feed write that gives up after `SEND_WAIT_MS`: a hung request must not hang the user. */
export const timedAdd =
  (addItem: Io["addItem"]): Io["addItem"] =>
  (feed, uid) =>
    within(addItem(feed, uid), () => {
      throw new Error(`TAK didn't answer about ${feed} in time`);
    });

/** The same writes, each given up on after `SEND_WAIT_MS`. */
export const timed = ({ publish, addItem }: Io): Io => ({
  publish: (event) => within(publish(event), () => false),
  addItem: timedAdd(addItem),
});

/** Feeds by whether this user may add to them: `unchecked` are those that could not be asked about. */
export type FeedSplit = { writable: string[]; skipped: string[]; unchecked: string[] };

/**
 * Splits feeds by whether this user may add to them: `canAdd` says so. A feed it says no to is `skipped`, a
 * feed it can't be asked about in time or fails for is `unchecked`; neither is written to, as the form counts
 * a feed it can't ask about as unwritable, but only the first can never be added to.
 */
export const splitFeeds = async (
  feeds: string[],
  canAdd: (feed: string) => Promise<boolean>,
): Promise<FeedSplit> => {
  const answers = await Promise.all(
    feeds.map((feed) =>
      within<boolean | undefined>(canAdd(feed), () => undefined).catch(() => undefined),
    ),
  );
  return {
    writable: feeds.filter((_, i) => answers[i] === true),
    skipped: feeds.filter((_, i) => answers[i] === false),
    unchecked: feeds.filter((_, i) => answers[i] === undefined),
  };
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
