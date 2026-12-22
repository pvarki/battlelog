import { useCallsign } from "../../tak/identity.ts";
import { markDeleted } from "./hallinta.ts";
import { editRecord, type SaveResult } from "./records.ts";

/** Deletes a Hallinta record, stamped with the signed-in callsign and the time. */
export const useDelete = () => {
  const callsign = useCallsign();
  return (eventId: string): Promise<SaveResult> =>
    editRecord(eventId, markDeleted({ by: callsign ?? "", at: new Date().toISOString() }));
};
