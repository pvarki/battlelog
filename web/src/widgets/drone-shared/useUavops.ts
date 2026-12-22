import { useUnits } from "../../tak/corridors/units.ts";
import { takSender, useCallsign } from "../../tak/identity.ts";
import { useMissions, useMissionsSync } from "../../tak/missions/store.ts";
import { useNow } from "../../use-now.ts";
import { type DeskSetup, setupOf } from "../drone-desk/board/setup.ts";
import { type Shown, useRead } from "../drone-desk/board/use-read.ts";
import {
  deskLink,
  type FeedItems,
  feedItems,
  firstReadPending,
  NO_ITEMS,
  wantedFeeds,
} from "../drone-desk/link.ts";
import { type TakTask, takTasks } from "./uavops.ts";
import { useUavopsArchive } from "./useUavopsArchive.ts";

/** What a view shows when TAK gives nothing: no feeds, no access, or TAK unreachable. */
export const NO_TAK_TASKS: readonly TakTask[] = [];

/** The feeds as read, with the setup and the clock they are read against. */
export type UavopsReading = { shown: Shown; setup: DeskSetup; now: number };

/**
 * The UAV and FIRES feeds read as the drone desk reads them, over plain requests and no TAK session. Undefined while
 * the feeds are still being listed or read; null when TAK cannot be reached or the feeds are not there. Mount it only
 * where the OpenDefence plugins support is on: it asks TAK for the feeds while mounted.
 */
export const useUavopsReading = (): UavopsReading | null | undefined => {
  const callsign = useCallsign();
  const clientUid = callsign ? takSender(callsign).uid : undefined;
  const { units, areasOn } = useUnits();
  // The routing rule reads the plugins' Quotas and corridors switch, which the published setup carries.
  const setup = { ...setupOf(units), quotas: areasOn };
  const missions = useMissions();
  useMissionsSync(wantedFeeds(missions), clientUid);
  const link = deskLink(missions);
  const items: FeedItems = link.kind === "ready" ? feedItems(missions) : [NO_ITEMS, NO_ITEMS];
  const shown = useRead(...items);
  const now = useNow(30_000);
  if (link.kind === "listing") return undefined;
  if (link.kind !== "ready") return null;
  // A feed that cannot be read gives nothing; one that is loaded is waited for until its reading is shown.
  if (
    shown === undefined ||
    link.feeds.some((feed) => feed.state === "reading") ||
    firstReadPending(link.feeds, items, shown)
  )
    return undefined;
  return { shown, setup, now };
};

/**
 * The UAVOps requests and missions TOC has open (`takTasks`), read from the UAV and FIRES feeds as the drone desk reads
 * them, over plain requests and no TAK session. Undefined while the feeds are still being listed or read; empty when
 * TAK cannot be reached or the feeds are not there. Mount it only where the OpenDefence plugins support is on
 * (`WithUavops`): it asks TAK for the feeds while mounted, and keeps BattleLog's record of each mission that ended
 * (`useUavopsArchive`).
 */
export const useUavops = (): readonly TakTask[] | undefined => {
  const reading = useUavopsReading();
  useUavopsArchive(reading);
  return tasksOf(reading);
};

/** The open items of a reading: undefined while it is read, none when TAK gave nothing. */
export const tasksOf = (
  reading: UavopsReading | null | undefined,
): readonly TakTask[] | undefined => {
  if (reading === undefined) return undefined;
  if (reading === null) return NO_TAK_TASKS;
  return takTasks(reading.shown.read, reading.setup, reading.now);
};
