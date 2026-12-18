import type { CotEvent } from "../protocol/cot-event.ts";

/**
 * TAK's mission change notices (`t-x-m-c`), sent to a mission's subscribers
 * over the stream: what was added to or removed from which mission.
 */

export const MISSION_CHANGE_TYPE = "t-x-m-c";

export type MissionChange = {
  mission: string;
  /** TAK's change type: ADD_CONTENT, REMOVE_CONTENT, CREATE_MISSION, … */
  type: string;
  /** The map item it concerns; files carry a hash instead. */
  uid?: string;
  /** Epoch ms TAK made the change. */
  time?: number;
  /** The TAK client uid that made it. */
  creatorUid?: string;
  /** The item's callsign and CoT type, as TAK summarises it. */
  callsign?: string;
  itemType?: string;
  /** A file's name and hash, for file changes. */
  fileName?: string;
  hash?: string;
};

const text = (parent: Element, tag: string) =>
  parent.getElementsByTagName(tag)[0]?.textContent?.trim() || undefined;

const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

/** The changes a notice carries; one for the mission itself when it lists none. */
export const parseMissionChanges = (event: CotEvent): MissionChange[] => {
  const doc = new DOMParser().parseFromString(
    `<detail>${event.detail}</detail>`,
    "application/xml",
  );
  const mission = doc.getElementsByTagName("mission")[0];
  const name = mission?.getAttribute("name");
  if (!mission || !name) return [];
  const changes = Array.from(mission.getElementsByTagName("MissionChange"));
  if (changes.length === 0) return [{ mission: name, type: mission.getAttribute("type") ?? "" }];
  return changes.map((change) => {
    const details = change.getElementsByTagName("details")[0];
    const resource = change.getElementsByTagName("contentResource")[0];
    const timestamp = Date.parse(text(change, "timestamp") ?? "");
    return withoutUndefined({
      mission: text(change, "missionName") ?? name,
      type: text(change, "type") ?? "",
      uid: text(change, "contentUid"),
      time: Number.isNaN(timestamp) ? undefined : timestamp,
      creatorUid: text(change, "creatorUid"),
      callsign: details?.getAttribute("callsign") || undefined,
      itemType: details?.getAttribute("type") || undefined,
      fileName: resource ? text(resource, "name") : undefined,
      hash: resource ? text(resource, "hash") : undefined,
    });
  });
};
