import { useRef, useState } from "react";
import { clockProblem } from "../../server-clock.ts";
import { type Position, type TakItem, toChange } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { addItem } from "../missions/writes.ts";
import { stateAt } from "../protocol/corridor-card.ts";
import type { useTakWrites } from "../use-tak-writes.ts";
import {
  changesVersion,
  type CorridorFields,
  editCorridorEvent,
  endCorridorEvent,
  needsReplacing,
  newCorridorEvent,
  newCorridorUid,
} from "./events.ts";
import { replaceCorridor, sendCorridor, timed } from "./send.ts";
import { type Unit, unitLabel } from "./units.ts";

type Request = {
  fields: CorridorFields;
  points: Position[];
  /** The corridor being changed, as it is now; undefined for a new one. */
  item: TakItem | undefined;
  /** The item is a plan's draft TAK has never had, so even a version change only edits it. */
  unsent?: boolean;
  /** Where it goes once TAK has it; none in a plan. */
  feeds: string[];
  /** It only goes into a plan's drafts, which no phone sees yet. */
  staged?: boolean;
  units: Unit[];
};

/** What landed; `uid` is the new corridor's when the old one was replaced. */
export type Sent = { uid: string; missingFeeds: string[]; edited: boolean };

const ENDED_ONLY =
  "The old corridor has ended, but TAK didn't confirm the new one. Retry sends only the new one.";

/** What leaving the form now would lose, as the form asks before it lets go. */
export type LeaveAsk = { title: string; text: string };

const LEAVE_ENDED: LeaveAsk = {
  title: "Leave without the new corridor?",
  text: "The old corridor has already ended, and the new one wasn't sent. If you leave now, no corridor is open in its place.",
};
const LEAVE_END_UNCONFIRMED: LeaveAsk = {
  title: "Leave without the new corridor?",
  text: "TAK didn't confirm that the old corridor ended, and the new one wasn't sent. The old one may have ended. If you leave now, no corridor may be open in its place.",
};
const LEAVE_CREATE_UNCONFIRMED: LeaveAsk = {
  title: "Leave before TAK confirms it?",
  text: "TAK didn't confirm the corridor, which may be on TAK already, in no feed. Retry sends it again under the same id and adds it to the feed. If you leave now, people who follow only the feed may never get it.",
};

/**
 * Sends what one corridor form holds, as often as it takes: a retry goes out under the same uid, and
 * an old corridor that has been ended isn't ended again.
 */
export const useSendCorridor = ({
  sender,
  clientUid,
  submitAll,
  forget,
}: {
  sender: Sender;
  clientUid: string | undefined;
} & Pick<ReturnType<typeof useTakWrites>, "submitAll" | "forget">) => {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [endedOld, setEndedOld] = useState(false);
  // What was sent without TAK's word, and so may have landed: the end of the old corridor, or the new one.
  const [unconfirmed, setUnconfirmed] = useState<"end" | "create">();
  // State would let a second click through before the next render.
  const busy = useRef(false);
  // The first try's undo step covers the retries; another would undo only to the failed try.
  const recorded = useRef(false);
  const first = () => {
    const isFirst = !recorded.current;
    recorded.current = true;
    return isFirst;
  };
  const newUid = useRef<string>(undefined);
  const tried = useRef<TakItem>(undefined);

  // `replaced` links the new corridor to the old one, so broadcasting it reaches the old one's feeds.
  const io = (undo: boolean, replaced?: { by: string; uid: string }) =>
    timed({
      publish: (event) =>
        submitAll([event], {
          undo,
          replaces: event.uid === replaced?.by ? replaced.uid : undefined,
        }).then((answers) => answers[0] ?? false),
      addItem: async (feed, uid) => {
        if (!clientUid) throw new Error("no client uid");
        await addItem(feed, uid, clientUid);
      },
    });

  const attempt = async ({ fields, points, item, unsent = false, feeds, units }: Request) => {
    const unitName = unitLabel(units, fields.unit);
    // What phones may hold already: an unconfirmed try can have reached them all the same.
    const previous = item && !endedOld ? item : tried.current;
    const before = previous?.corridor;
    const replacing = !unsent && !!previous && !!before && needsReplacing(before, fields);
    // One that has ended is not ended again: that would keep its old start, which no phone reads past
    // seven days, and it has nothing left to end.
    const endsOld = replacing && stateAt(before, Math.floor(Date.now() / 1000)) !== "ended";
    // Ending an unconfirmed try uses up its uid.
    if (!newUid.current || (endsOld && previous === tried.current))
      newUid.current = newCorridorUid();
    const uid = newUid.current;
    const create = () => {
      const event = newCorridorEvent(fields, points, sender, unitName, Date.now(), uid);
      const change = toChange(event);
      const remember = () => {
        tried.current = change?.kind === "upsert" ? change.item : undefined;
      };
      return { event, remember };
    };

    if (replacing) forget(previous.uid);
    if (endsOld) {
      const end = endCorridorEvent(previous, sender, unitLabel(units, before.unit));
      const { event, remember } = create();
      const result = await replaceCorridor(
        end,
        event,
        feeds,
        io(false, { by: event.uid, uid: previous.uid }),
      );
      if (result.stored)
        return { uid: event.uid, missingFeeds: result.missingFeeds, edited: false };
      if (!result.endedOld) {
        // The end went out; only TAK's word is missing.
        setUnconfirmed("end");
        return "TAK didn't confirm that the old corridor ended, so the new one wasn't sent. The old one may have ended. Try again.";
      }
      remember();
      setUnconfirmed(undefined);
      setEndedOld(true);
      return ENDED_ONLY;
    }
    if (item && !endedOld && !replacing) {
      const undoable = unsent || !before || !changesVersion(before, fields);
      if (!undoable) forget(item.uid);
      const event = editCorridorEvent(item, fields, sender, unitName);
      const { stored, missingFeeds } = await sendCorridor(event, feeds, io(undoable && first()));
      if (stored) return { uid: event.uid, missingFeeds, edited: true };
      return "TAK didn't confirm the change. Try again.";
    }
    const { event, remember } = create();
    // An old corridor that had ended already, or that this form ended, is still the one replaced.
    const replacedUid = endedOld || (replacing && previous === item) ? item?.uid : undefined;
    const { stored, missingFeeds } = await sendCorridor(
      event,
      feeds,
      io(!endedOld && first(), replacedUid ? { by: event.uid, uid: replacedUid } : undefined),
    );
    if (stored) return { uid: event.uid, missingFeeds, edited: false };
    remember();
    if (endedOld) return ENDED_ONLY;
    // It went out, so it may be on TAK in no feed: only a retry under the same uid can finish that.
    setUnconfirmed("create");
    return "TAK didn't confirm the corridor. It may be on TAK already. Retry sends the same one again, never a second.";
  };

  /** Resolves to what landed, or undefined with `problem` saying why nothing did. */
  const send = async (request: Request): Promise<Sent | undefined> => {
    if (busy.current) return undefined;
    // Phones order changes by the stamp this computer's clock gives.
    const clock = request.staged ? undefined : clockProblem();
    if (clock) {
      setProblem(clock);
      return undefined;
    }
    busy.current = true;
    setSending(true);
    setProblem(undefined);
    try {
      const result = await attempt(request);
      if (typeof result !== "string") return result;
      setProblem(result);
    } catch (err) {
      setProblem(`Not sent: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      busy.current = false;
      setSending(false);
    }
    return undefined;
  };

  const leaveAsk = endedOld
    ? LEAVE_ENDED
    : unconfirmed === "end"
      ? LEAVE_END_UNCONFIRMED
      : unconfirmed === "create"
        ? LEAVE_CREATE_UNCONFIRMED
        : undefined;
  return { send, sending, problem, endedOld, leaveAsk };
};
