import { Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconClockPlay, IconClockStop, IconPencil, IconShape } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { clockProblem } from "../../server-clock.ts";
import { useNow } from "../../use-now.ts";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { labelOf } from "../items.ts";
import type { Mission } from "../missions/missions.ts";
import { addItem, canWriteAs, loadSubscription } from "../missions/writes.ts";
import { CORRIDOR_SHAPE, CORRIDOR_UID, stateAt } from "../protocol/corridor-card.ts";
import type { useTakWrites } from "../use-tak-writes.ts";
import { endCorridorEvent } from "./events.ts";
import { changedSince } from "./held.ts";
import { notifyMissingFeeds } from "./MissingFeeds.tsx";
import {
  addToFeeds,
  feedsHolding,
  type Io,
  sendCorridor,
  splitFeeds,
  timed,
  timedAdd,
} from "./send.ts";
import { type Unit, unitLabel, unitsForNaming } from "./units.ts";

/** What a change to a corridor needs besides the change. */
export type CorridorWrites = {
  sender: Sender;
  clientUid: string | undefined;
  missions: Mission[];
  /** A plan's drafts reach feeds when the plan is published, not now. */
  planActive: boolean;
  /** The active plan's name, for saying a change was added to it. */
  planName?: string;
  /** The unit list the page loaded, which names a unit in what is written; none while it isn't there. */
  units?: Unit[];
} & Pick<ReturnType<typeof useTakWrites>, "submitAll">;

const addTo =
  (clientUid: string | undefined): Io["addItem"] =>
  async (feed, uid) => {
    if (!clientUid) throw new Error("no client uid");
    await addItem(feed, uid, clientUid);
  };

/** Of the feeds, those this user may add to: subscribed, and not as a reader. The rest are skipped, or unchecked. */
const feedsToAdd = (feeds: string[], clientUid: string | undefined) =>
  splitFeeds(feeds, async (feed) => {
    if (!clientUid) return false;
    const subscription = await loadSubscription(feed, clientUid);
    return !!subscription && canWriteAs(subscription.role);
  });

/**
 * Sends a change to a corridor, then adds it again to every feed known to hold it that this user may
 * add to, so people who follow only a feed get the change too. Says what didn't land and which feeds
 * were skipped; resolves to whether TAK confirmed it.
 */
export const sendCorridorChange = async (
  event: CotEvent,
  name: string,
  { clientUid, missions, planActive, submitAll }: CorridorWrites,
) => {
  // Phones order changes by the stamp this computer's clock gave it; nothing is sent in a plan yet.
  const clock = planActive ? undefined : clockProblem();
  if (clock) {
    notifications.show({ color: "danger", message: clock });
    return false;
  }
  const holding = planActive ? [] : feedsHolding(missions, event.uid);
  // Asked while the change goes out, so a slow answer about a feed never holds the change back.
  const access = feedsToAdd(holding, clientUid);
  const { stored } = await sendCorridor(
    event,
    [],
    timed({
      publish: async (e) => (await submitAll([e]))[0] ?? false,
      addItem: addTo(clientUid),
    }),
  );
  if (!stored) {
    notifications.show({
      color: "danger",
      message: `TAK didn't confirm the change to ${name}. Try again.`,
    });
    return false;
  }
  const { writable, skipped, unchecked } = await access;
  const missingFeeds = await addToFeeds(event.uid, writable, {
    addItem: timedAdd(addTo(clientUid)),
  });
  tellMissing(event.uid, name, missingFeeds, clientUid);
  tellSkipped(name, skipped, unchecked);
  return true;
};

const tellMissing = (
  uid: string,
  name: string,
  missingFeeds: string[],
  clientUid: string | undefined,
) => {
  if (missingFeeds.length > 0 && clientUid)
    notifyMissingFeeds({ uid, name, feeds: missingFeeds, clientUid, edited: true });
  else if (missingFeeds.length > 0)
    notifications.show({
      color: "warning",
      message: `Change to ${name} sent to TAK but not added to ${missingFeeds.join(", ")}`,
    });
};

/**
 * Feeds that hold the corridor but did not get the change: those this user may not add to, where a Retry
 * could never succeed, and those that could not be asked about, which are said apart.
 */
const tellSkipped = (name: string, skipped: string[], unchecked: string[]) => {
  if (skipped.length > 0)
    notifications.show({
      color: "warning",
      message: `Change to ${name} sent to TAK but not added to ${skipped.join(", ")}: you can't add to ${skipped.length > 1 ? "them" : "it"}.`,
    });
  if (unchecked.length > 0)
    notifications.show({
      color: "warning",
      message: `Change to ${name} sent to TAK but couldn't check ${unchecked.join(", ")}, so it was not added.`,
    });
};

type ReaddOptions = {
  stopped?: () => boolean;
  replaces?: Record<string, string>;
  /** The feeds couldn't be loaded, so which hold what isn't known. */
  feedsUnknown?: boolean;
};

const endedNow = (event: CotEvent) => {
  const change = toChange(event);
  const corridor = change?.kind === "upsert" ? change.item.corridor : undefined;
  return !!corridor && stateAt(corridor, Math.floor(Date.now() / 1000)) === "ended";
};

/**
 * After writes sent another way, a group move, an undo or a published plan, adds each corridor TAK
 * confirmed to the feeds known to hold it again, as `sendCorridorChange` does; says which feeds it
 * didn't reach and which it skipped. `except` is a feed that has them already. A corridor in `replaces`
 * goes to the feeds of the one it replaced, after that one's end, and not to a feed the end didn't
 * reach. Stops before writing to a feed once `stopped` says so.
 */
export const readdCorridors = async (
  events: CotEvent[],
  confirmed: boolean[],
  {
    clientUid,
    missions,
    planActive,
  }: Pick<CorridorWrites, "clientUid" | "missions" | "planActive">,
  except?: string,
  { stopped = () => false, replaces = {} }: ReaddOptions = {},
) => {
  if (planActive) return;
  const corridors = events.filter(
    (event, i) => confirmed[i] && event.type === CORRIDOR_SHAPE && CORRIDOR_UID.test(event.uid),
  );
  const missed = new Map<string, string[]>();
  const readd = async (event: CotEvent) => {
    const holder = replaces[event.uid] ?? event.uid;
    const feeds = feedsHolding(missions, holder).filter((feed) => feed !== except);
    if (feeds.length === 0) return;
    const { writable, skipped, unchecked } = await feedsToAdd(feeds, clientUid);
    if (stopped()) return;
    const endMissed = holder === event.uid ? [] : (missed.get(holder) ?? []);
    const added = await addToFeeds(
      event.uid,
      writable.filter((feed) => !endMissed.includes(feed)),
      { addItem: timedAdd(addTo(clientUid)) },
    );
    const missingFeeds = [...added, ...writable.filter((feed) => endMissed.includes(feed))];
    missed.set(event.uid, missingFeeds);
    const change = toChange(event);
    const name = change?.kind === "upsert" ? labelOf(change.item) : event.uid;
    tellMissing(event.uid, name, missingFeeds, clientUid);
    tellSkipped(name, skipped, unchecked);
  };
  // Feed-only phones get a replacement only after the end, as the broadcast sent them.
  await Promise.all(corridors.filter(endedNow).map(readd));
  await Promise.all(corridors.filter((event) => !endedNow(event)).map(readd));
};

/**
 * After a plan is published, adds its corridors to the feeds known to hold them, as every other write does.
 * What was published is on TAK, so each counts as confirmed, and the active plan no longer holds the
 * change back. `except` is the feed the plan was published into, which has them already.
 */
export const readdPublished = (
  events: CotEvent[],
  writes: Pick<CorridorWrites, "clientUid" | "missions" | "planActive">,
  except?: string,
  options?: ReaddOptions,
) => {
  if (options?.feedsUnknown && events.some((e) => CORRIDOR_UID.test(e.uid)))
    notifications.show({
      color: "warning",
      message:
        "The feeds weren't loaded, so the broadcast corridors weren't added to any feed. Add them from Data Sync.",
    });
  tellUnfiled(events, writes.missions, options?.replaces ?? {});
  return readdCorridors(
    events,
    events.map(() => true),
    { ...writes, planActive: false },
    except,
    options,
  );
};

/**
 * A plan from a file has lost which corridor each replacement took over from: when one went out with
 * an end held by feeds, says it reached no feed rather than leave those feeds' people without it.
 */
const tellUnfiled = (events: CotEvent[], missions: Mission[], replaces: Record<string, string>) => {
  const nowS = Math.floor(Date.now() / 1000);
  const corridors = events.flatMap((event) => {
    const change = toChange(event);
    return change?.kind === "upsert" && change.item.corridor && CORRIDOR_UID.test(event.uid)
      ? [{ item: change.item, corridor: change.item.corridor }]
      : [];
  });
  const linked = new Set(Object.values(replaces));
  const endFeeds = corridors
    .filter(({ item, corridor }) => stateAt(corridor, nowS) === "ended" && !linked.has(item.uid))
    .flatMap(({ item }) => feedsHolding(missions, item.uid));
  if (endFeeds.length === 0) return;
  for (const { item, corridor } of corridors) {
    if (stateAt(corridor, nowS) === "ended" || item.uid in replaces) continue;
    if (feedsHolding(missions, item.uid).length > 0) continue;
    notifications.show({
      color: "warning",
      message: `${labelOf(item)} was broadcast but is in no feed. If it replaces a corridor in ${[...new Set(endFeeds)].join(", ")}, add it there.`,
    });
  }
};

/** Ends it now by the plugin's rule, in every feed that holds it; nothing is deleted. */
export const endCorridor = async (item: TakItem, writes: CorridorWrites) => {
  const { corridor } = item;
  if (!corridor) return;
  const name = labelOf(item);
  // The unit is named only in the remarks, from the list the page loaded, else the one this browser
  // kept, else the built-in company. Asking TAK could keep the end waiting on an answer that never comes.
  const event = endCorridorEvent(
    item,
    writes.sender,
    unitLabel(unitsForNaming(writes.units), corridor.unit),
  );
  const id = `corridor-end-${item.uid}`;
  notifications.show({ id, loading: true, message: `Ending ${name}…`, autoClose: false });
  try {
    if (await sendCorridorChange(event, name, writes))
      notifications.show({
        color: "success",
        // In a plan nothing has reached phones: it ends when the plan is published.
        message: writes.planActive
          ? `${name} end added to ${writes.planName ?? "the plan"}`
          : `${name} ended`,
      });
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
  // The corridor as it was when End now was pressed: what the user decided on.
  const [confirming, setConfirming] = useState<TakItem>();
  if (!item.corridor) return null;
  const ended = stateAt(item.corridor, Math.floor(now / 1000)) === "ended";
  // Someone ended it meanwhile: there is nothing left to confirm, and a reopening must not bring the question back.
  if (confirming && ended) setConfirming(undefined);
  const changed = confirming && changedSince(confirming, item);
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
          onClick={() => setConfirming(item)}
        >
          End now
        </Button>
      )}
      <ConfirmDialog
        opened={!!confirming}
        onClose={() => setConfirming(undefined)}
        title={`End ${name} now?`}
        confirmLabel={changed ? "End anyway" : "End now"}
        onConfirm={onEnd}
      >
        {changed &&
          `Changed on TAK by ${changed.corridor?.by ?? "someone else"} since you chose End now. `}
        Drones in it keep flying, but no new flights can be planned in it.
      </ConfirmDialog>
    </>
  );
};
