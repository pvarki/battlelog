import { useEffect, useState } from "react";
import type { TakItem } from "../../../tak/cot.ts";
import { type Read, readFeeds } from "./read.ts";

/** A finished reading and the two arrays it was made from, so that a caller can tell what the reading is of. */
export type Shown = { read: Read; uav: readonly TakItem[]; fires: readonly TakItem[] };

/** What the two feeds hold, read again whenever either changes. Undefined until the first reading is done. */
export const useRead = (uav: readonly TakItem[], fires: readonly TakItem[]): Shown | undefined => {
  const [shown, setShown] = useState<Shown>();
  useEffect(() => {
    // A reading that ends after a newer one began, or after the unmount, is dropped; until a newer one ends, the last stays.
    let current = true;
    void readFeeds(uav, fires).then((read) => {
      if (current) setShown({ read, uav, fires });
    });
    return () => {
      current = false;
    };
  }, [uav, fires]);
  return shown;
};
