import { useEffect, useState } from "react";
import type { Opened } from "./facts.ts";
import { type Copy, readHistory } from "./history.ts";

/** What an item's stored copies are as the panel sees them. */
export type History =
  | { state: "idle" }
  | { state: "reading" }
  | { state: "failed" }
  | { state: "loaded"; copies: Copy[] };

/** The last reading to end, and the item it was of. */
type Ended = { opened: Opened; copies: Copy[] | undefined };

/**
 * The copies TAK has stored of the item `opened`, read again whenever `opened` or `modified` (the time of the copy the
 * board holds) changes. `opened` goes to the reading as it came. Nothing is read for no `opened`. A new item reads at
 * once and never shows the lines of another; a new `modified` of the same item keeps the lines it had until the new
 * reading ends.
 */
export const useHistory = (opened: Opened | undefined, modified: number | undefined): History => {
  const [ended, setEnded] = useState<Ended>();
  useEffect(() => {
    if (opened === undefined) {
      setEnded(undefined);
      return;
    }
    // A reading that ends after a newer one began, or after the unmount, is dropped.
    let current = true;
    const abort = new AbortController();
    void readHistory(opened, abort.signal).then(
      (copies) => {
        if (current) setEnded({ opened, copies });
      },
      () => {
        if (current) setEnded({ opened, copies: undefined });
      },
    );
    return () => {
      current = false;
      abort.abort();
    };
  }, [opened, modified]);
  if (opened === undefined) return { state: "idle" };
  if (ended?.opened.kind !== opened.kind || ended.opened.uid !== opened.uid) {
    return { state: "reading" };
  }
  return ended.copies === undefined
    ? { state: "failed" }
    : { state: "loaded", copies: ended.copies };
};
