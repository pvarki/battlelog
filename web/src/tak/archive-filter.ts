import type { TakChange } from "./cot.ts";
import { isEmergency } from "./items.ts";

/**
 * What this browser takes from TAK's archive, the way ATAK fills its map on
 * connect: TAK users' positions (SA), deletes and disconnects, emergencies,
 * and our own items. Other people's items come only as they are delivered to
 * us live, or from a feed: TAK Server strips `<marti><dest>` before archiving,
 * so the archive hands an item sent to one user to everyone who asks.
 */
export const takenFromArchive = (change: TakChange, selfCallsign: string | undefined): boolean => {
  if (change.kind !== "upsert") return true;
  const { item } = change;
  return !!item.team || isEmergency(item) || (!!selfCallsign && item.creator === selfCallsign);
};
