import { corridorsOf, quotasOf } from "./cards.ts";
import { missionsOf } from "./missions.ts";
import type { Read } from "./read.ts";
import { requestsOf } from "./requests.ts";
import type { DeskSetup } from "./setup.ts";
import type { Board } from "./types.ts";

/**
 * The drone board: what the two feeds hold, said as rows of words, for an HQ that covers every unit. `read` is
 * `readFeeds`' result, `setup` names the units (`NO_SETUP` until the unit list is there) and `now` is epoch milliseconds.
 * Each part applies its own rules, so this is only their composition.
 */
export const boardOf = (read: Read, setup: DeskSetup, now: number): Board => ({
  requests: requestsOf(read, setup, now),
  missions: missionsOf(read, setup, now),
  corridors: corridorsOf(read, setup, now),
  quotas: quotasOf(read, setup, now),
});
