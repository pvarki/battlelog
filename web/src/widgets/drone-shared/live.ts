import type { EventResponse } from "../../api.ts";
import { matchesEventFilter, queryFor } from "../../event-binding/filter.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { isDeleted } from "./model.ts";
import { oneCopyEach } from "./uavops-copy.ts";

/** One event, kept current from the live stream; null when it doesn't exist, undefined while loading. */
export const useLiveEvent = (eventId: string): EventResponse | null | undefined => {
  const { events } = useLiveEvents({
    limit: 1,
    query: { eventId },
    match: (e) => e.eventId === eventId,
  });
  return events === null ? undefined : (events[0] ?? null);
};

/**
 * Every event of a type (latest versions), optionally narrowed by data values;
 * null while loading. Records deleted in Hallinta are left out, and so is a
 * newer duplicate of a UAVOps mission's copy: the oldest copy is the one shown.
 */
export const useRecords = (
  type: string,
  dataFilters: { path: string; value: string }[] = [],
): EventResponse[] | null => {
  const filter = { types: [type], dataFilters: dataFilters.map((f, i) => ({ id: `${i}`, ...f })) };
  const { events } = useLiveEvents({
    limit: 200,
    query: queryFor(filter),
    match: (e) => matchesEventFilter(e, filter),
  });
  return events && oneCopyEach(events.filter((e) => !isDeleted(e)));
};
