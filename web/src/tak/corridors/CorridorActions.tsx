import { Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconClockPlay, IconClockStop, IconPencil, IconShape } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { useNow } from "../../use-now.ts";
import type { CotEvent, TakItem } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { labelOf } from "../items.ts";
import type { Mission } from "../missions/missions.ts";
import { addItem } from "../missions/writes.ts";
import type { useTakWrites } from "../use-tak-writes.ts";
import { stateAt } from "./card.ts";
import { endCorridorEvent } from "./events.ts";
import { notifyMissingFeeds } from "./MissingFeeds.tsx";
import { feedsHolding, sendCorridor } from "./send.ts";
import { storedUnits, unitLabel } from "./units.ts";

/** What a change to a corridor needs besides the change. */
export type CorridorWrites = {
  sender: Sender;
  clientUid: string | undefined;
  missions: Mission[];
  /** A plan's drafts reach feeds when the plan is published, not now. */
  planActive: boolean;
} & Pick<ReturnType<typeof useTakWrites>, "submitAll">;

/**
 * Sends a change to a corridor, then adds it again to every feed known to hold it, so people who
 * follow only a feed get the change too. Says what didn't land; resolves to whether TAK confirmed it.
 */
export const sendCorridorChange = async (
  event: CotEvent,
  name: string,
  { clientUid, missions, planActive, submitAll }: CorridorWrites,
) => {
  const feeds = planActive ? [] : feedsHolding(missions, event.uid);
  const { stored, missingFeeds } = await sendCorridor(event, feeds, {
    publish: async (e) => (await submitAll([e]))[0] ?? false,
    addItem: async (feed, uid) => {
      if (!clientUid) throw new Error("no client uid");
      await addItem(feed, uid, clientUid);
    },
  });
  if (!stored) {
    notifications.show({
      color: "danger",
      message: `TAK didn't confirm the change to ${name}. Try again.`,
    });
    return false;
  }
  if (missingFeeds.length > 0 && clientUid)
    notifyMissingFeeds({ uid: event.uid, name, feeds: missingFeeds, clientUid, edited: true });
  else if (missingFeeds.length > 0)
    notifications.show({
      color: "warning",
      message: `Change to ${name} sent to TAK but not added to ${missingFeeds.join(", ")}`,
    });
  return true;
};

/** Ends it now by the plugin's rule, in every feed that holds it; nothing is deleted. */
export const endCorridor = async (item: TakItem, writes: CorridorWrites) => {
  const { corridor } = item;
  if (!corridor) return;
  const name = labelOf(item);
  // The unit is named only in the remarks: the list this browser kept will do, else its id.
  // Asking TAK could keep the end waiting on an answer that never comes.
  const event = endCorridorEvent(item, writes.sender, unitLabel(storedUnits(), corridor.unit));
  const id = `corridor-end-${item.uid}`;
  notifications.show({ id, loading: true, message: `Ending ${name}…`, autoClose: false });
  try {
    if (await sendCorridorChange(event, name, writes))
      notifications.show({ color: "success", message: `${name} ended` });
  } finally {
    notifications.hide(id);
  }
};

type Props = {
  item: TakItem;
  /** Why it can't be changed from here, or undefined when it can. */
  readOnlyReason: string | undefined;
  onEdit: () => void;
  onReopen: () => void;
  onEnd: () => void;
  /** Starts reshaping it on the map; undefined when that isn't possible. */
  onEditArea: (() => void) | undefined;
  editAreaLoading: boolean;
};

/** A corridor's own buttons: its form, its area, and ending or reopening it. */
export const CorridorActions = ({
  item,
  readOnlyReason,
  onEdit,
  onReopen,
  onEnd,
  onEditArea,
  editAreaLoading,
}: Props) => {
  const now = useNow(15_000);
  const [confirming, setConfirming] = useState(false);
  if (!item.corridor) return null;
  const ended = stateAt(item.corridor, Math.floor(now / 1000)) === "ended";
  const disabled = !!readOnlyReason;
  const name = labelOf(item);
  return (
    <>
      <Button
        variant="default"
        size="xs"
        leftSection={<IconPencil size={14} />}
        disabled={disabled}
        onClick={onEdit}
      >
        Edit
      </Button>
      {onEditArea && (
        <Button
          variant="default"
          size="xs"
          leftSection={<IconShape size={14} />}
          loading={editAreaLoading}
          disabled={disabled}
          onClick={onEditArea}
        >
          Edit area
        </Button>
      )}
      {ended ? (
        <Button
          variant="default"
          size="xs"
          leftSection={<IconClockPlay size={14} />}
          disabled={disabled}
          onClick={onReopen}
        >
          Reopen
        </Button>
      ) : (
        <Button
          variant="default"
          size="xs"
          leftSection={<IconClockStop size={14} />}
          disabled={disabled}
          onClick={() => setConfirming(true)}
        >
          End now
        </Button>
      )}
      <ConfirmDialog
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={`End ${name} now?`}
        confirmLabel="End now"
        onConfirm={onEnd}
      >
        Drones in it keep flying, but no new flights can be planned in it.
      </ConfirmDialog>
    </>
  );
};
