import { useSyncExternalStore } from "react";
import { createListeners } from "../../listeners.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { editEvent, isStoredAs, setRemarks } from "./cot-edit.ts";
import { fetchLatestCot, publicContentUrl, uploadFile } from "./rest.ts";
import { sendCot, takStore } from "./session.ts";
import type { StoredUid } from "./store.ts";

/**
 * Sending changes to TAK (built with `cot-edit.ts`). TAK doesn't echo a
 * sender's own events, so after sending, the item is read back from TAK's REST
 * API to confirm it was stored, and put back as TAK has it when it wasn't.
 */

export type WriteState = "sending" | "confirmed" | "unconfirmed" | "failed";

/**
 * How a write ended, for the caller to tell the user: not sent at all (no
 * connection), confirmed, reverted (TAK has something else), or unknown
 * (TAK couldn't be asked; the map shows the item as it was).
 */
export type WriteOutcome = "not-sent" | "confirmed" | "reverted" | "unknown";

const VERIFY_DELAY_MS = 2_000;

let writes = new Map<string, WriteState>();
const changes = createListeners();

const setWrite = (uid: string, state: WriteState) => {
  writes = new Map(writes).set(uid, state);
  changes.notify();
};

/** How the latest change to each item went, by uid. */
export const useWrites = (): ReadonlyMap<string, WriteState> =>
  useSyncExternalStore(changes.subscribe, () => writes);

/**
 * The map shows TAK's copy again: what was here before the write, with TAK's
 * latest on top by the usual newest-wins rule. A write TAK didn't store would
 * otherwise stay on this map, and in the saved picture, seen by nobody else.
 */
const revert = (event: CotEvent, before: StoredUid | undefined, stored: CotEvent | undefined) => {
  const { uid } = event;
  // Only while the map still shows this write: an update arriving meanwhile is newer than both.
  const latest = takStore.get(uid)?.time ?? takStore.deletedAt(uid);
  if (latest === event.time) takStore.replace(uid, before);
  const change = stored && toChange(stored);
  if (change) takStore.apply(change);
};

/** Sends the item and confirms with TAK that it stored it. */
export const publish = async (event: CotEvent): Promise<WriteOutcome> => {
  const before = takStore.recordOf(event.uid);
  setWrite(event.uid, "sending");
  if (!sendCot(event)) {
    setWrite(event.uid, "failed");
    return "not-sent";
  }
  await new Promise((resolve) => setTimeout(resolve, VERIFY_DELAY_MS));
  let stored: CotEvent | undefined;
  try {
    stored = await fetchLatestCot(event.uid);
  } catch {
    revert(event, before, undefined);
    setWrite(event.uid, "unconfirmed");
    return "unknown";
  }
  if (isStoredAs(stored, event)) {
    // An earlier write's revert may have taken this one off the map meanwhile.
    const change = toChange(event);
    if (change) takStore.apply(change);
    setWrite(event.uid, "confirmed");
    return "confirmed";
  }
  revert(event, before, stored);
  setWrite(event.uid, "failed");
  return "reverted";
};

/**
 * Uploads a photo to TAK and adds its download link to the item's remarks,
 * which every TAK client shows. Throws when the upload fails, so nothing is
 * sent for a photo TAK doesn't have.
 */
export const attachPhotoLink = async (
  item: TakItem,
  photo: File,
  callsign: string,
): Promise<WriteOutcome> => {
  setWrite(item.uid, "sending");
  let hash: string;
  try {
    hash = await uploadFile(photo, photo.name || "photo.jpg", `BattleLog-${callsign}`);
  } catch (err) {
    setWrite(item.uid, "failed");
    throw err;
  }
  // The upload can take a while; changes made meanwhile must survive the link, and an item
  // deleted meanwhile must stay deleted.
  const latest = await fetchLatestCot(item.uid).catch(() => {
    setWrite(item.uid, "failed");
    throw new Error("Couldn't read the item back from TAK to add the photo; try again.");
  });
  const change = latest && toChange(latest);
  if (change?.kind === "delete" && change.time >= item.time) {
    setWrite(item.uid, "failed");
    throw new Error("The item was deleted on TAK while the photo uploaded.");
  }
  const current = change?.kind === "upsert" && change.item.time > item.time ? change.item : item;
  const line = `Photo: ${publicContentUrl(hash)}`;
  return publish(
    editEvent(current, (detail) =>
      setRemarks(detail, current.remarks ? `${current.remarks}\n${line}` : line),
    ),
  );
};
