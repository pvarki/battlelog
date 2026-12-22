import type { EventResponse } from "../../api.ts";
import { corridorRows } from "../../tak/corridors/list.ts";
import type { TakItem } from "../../tak/cot.ts";
import { labelOf } from "../../tak/items.ts";
import type { Corridor } from "../../tak/protocol/corridor-card.ts";
import { type DeskSetup, quotasOn } from "../drone-desk/board/setup.ts";
import { corridorLabel, type CorridorRef, pickerOptions } from "../drone-shared/model.ts";

export const TAK_GROUP = "TAK";
export const BATTLELOG_GROUP = "BattleLog";

/** A corridor drawn on TAK that Kohdistus offers: its uid, the label a task stores, and whether it is yet to open. */
export type TakCorridor = { uid: string; label: string; upcoming: boolean };

/** What the picker says after an upcoming corridor's label; never stored on the task. */
export const UPCOMING_MARK = "(tuleva)";

/** "K1 · 60 m" with BattleLog's height, else the name alone. */
export const takCorridorLabel = (item: TakItem & { corridor: Corridor }): string =>
  item.corridor.hgt === undefined ? labelOf(item) : `${labelOf(item)} · ${item.corridor.hgt} m`;

/**
 * The air corridors of the drone feed that are open now, then those upcoming, each by label. None while the setup
 * turns quotas and corridors off, as the phones then hide them.
 */
export const takCorridors = (
  corridors: TakItem[],
  setup: DeskSetup,
  now: number,
): TakCorridor[] => {
  if (!quotasOn(setup)) return [];
  const rows = corridorRows(corridors, Math.floor(now / 1000), { type: "air" });
  const listed = (group: typeof rows.open, upcoming: boolean): TakCorridor[] =>
    group
      .map(({ item, corridor }) => ({
        uid: item.uid,
        label: takCorridorLabel({ ...item, corridor }),
        upcoming,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  return [...listed(rows.open, false), ...listed(rows.upcoming, true)];
};

// One Select holds both kinds: the value says which.
const takValue = (uid: string) => `tak:${uid}`;
const slotValue = (eventId: string) => `bl:${eventId}`;

export type CorridorPicker = {
  data: { group: string; items: { value: string; label: string }[] }[];
  /** The picked one's value in `data`, or null. */
  value: string | null;
  /** The reference a value saves. */
  pick: (value: string | null) => CorridorRef | undefined;
};

/**
 * Kohdistus's Käytävä choices: the TAK corridors (undefined when TAK isn't read), an upcoming one marked
 * "(tuleva)", and the free typed slots, each group only when it has any. The one already picked stays shown in its group even when it is no longer offered.
 */
export const corridorPicker = (
  slots: Pick<EventResponse, "eventId" | "header" | "data">[],
  tak: readonly TakCorridor[] | undefined,
  picked: CorridorRef | undefined,
): CorridorPicker => {
  // In `tak`'s order: open, then upcoming. One picked earlier and no longer offered comes first, as stored.
  const offered = [...(tak ?? [])];
  if (picked && "uid" in picked && !offered.some((c) => c.uid === picked.uid))
    offered.unshift({ uid: picked.uid, label: picked.label, upcoming: false });
  const takItems = offered.map((c) => ({
    value: takValue(c.uid),
    label: c.upcoming ? `${c.label} ${UPCOMING_MARK}` : c.label,
  }));
  // A slot is offered by its name built from Käytävä and Korkeus, which the task stores as its label.
  const named = slots.map((slot) => ({ ...slot, header: corridorLabel(slot) }));
  const slotItems = pickerOptions(named, picked && "eventId" in picked ? picked : undefined).map(
    (o) => ({ value: slotValue(o.value), label: o.label }),
  );
  // The task stores the label without the marker: the corridor opens, the task's label stays.
  const refs = new Map<string, CorridorRef>([
    ...offered.map((c): [string, CorridorRef] => [takValue(c.uid), { uid: c.uid, label: c.label }]),
    ...slotItems.map((o): [string, CorridorRef] => [
      o.value,
      { eventId: o.value.slice("bl:".length), label: o.label },
    ]),
  ]);
  return {
    data: [
      { group: TAK_GROUP, items: takItems },
      { group: BATTLELOG_GROUP, items: slotItems },
    ].filter((g) => g.items.length > 0),
    value: picked ? ("uid" in picked ? takValue(picked.uid) : slotValue(picked.eventId)) : null,
    pick: (value) => (value === null ? undefined : refs.get(value)),
  };
};
