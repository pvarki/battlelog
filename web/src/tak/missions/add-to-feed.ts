import { useEffect } from "react";
import type { FeedOption } from "../contacts/send-targets.ts";
import type { TakItem } from "../cot.ts";
import { type Attachment, storeAttachments } from "../items/attachments.ts";
import { notifyFailure } from "../notify.ts";
import type { Mission } from "./missions.ts";
import { addFiles, addItems, canWriteAs, loadSubscription, useSubscriptions } from "./writes.ts";

/** Data Sync feeds the items could be added to, like ATAK's Data Sync. */
export type FeedTarget = {
  items: TakItem[];
  /** Offered to go along, as files of the feed. */
  attachments?: Attachment[];
  missions: Mission[];
  clientUid: string;
};

/** The feeds still missing some of the items, and whether each can take them now. */
export const useFeedOptions = (target: FeedTarget | undefined, opened: boolean): FeedOption[] => {
  const subscriptions = useSubscriptions();
  const candidates = (target?.missions ?? []).filter((m) =>
    target?.items.some((i) => !m.itemUids.includes(i.uid)),
  );
  const candidateKey = candidates.map((m) => m.name).join("\n");
  const clientUid = target?.clientUid;
  useEffect(() => {
    if (!opened || !clientUid) return;
    for (const name of candidateKey.split("\n")) {
      if (name) void loadSubscription(name, clientUid).catch(() => undefined);
    }
  }, [opened, candidateKey, clientUid]);

  return candidates.map((m) => {
    const subscription = subscriptions.get(m.name);
    const state = !subscription
      ? "unsubscribed"
      : canWriteAs(subscription.role)
        ? "writable"
        : "read-only";
    return { name: m.name, state };
  });
};

/** Adds the items missing from the feed; attachments that fail to go along are reported, not thrown. */
export const addToFeed = async (target: FeedTarget, name: string, withAttachments: boolean) => {
  const mission = target.missions.find((m) => m.name === name);
  const uids = target.items.map((i) => i.uid).filter((uid) => !mission?.itemUids.includes(uid));
  const missed = await addItems(name, uids, target.clientUid);
  if (missed.length) throw new Error(`TAK didn't confirm ${missed.length} of them`);
  const attachments = target.attachments ?? [];
  if (withAttachments && attachments.length) {
    await storeAttachments(attachments, target.clientUid)
      .then((hashes) => addFiles(name, hashes, target.clientUid))
      .catch(notifyFailure(`Attachments not added to ${name}`));
  }
};
