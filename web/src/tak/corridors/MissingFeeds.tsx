import { Button, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { addItem } from "../missions/writes.ts";
import { addToFeeds, timedAdd } from "./send.ts";

type Missing = {
  uid: string;
  name: string;
  /** The feeds it could not be added to. */
  feeds: string[];
  clientUid: string;
  /** A change to a corridor the feeds already hold, rather than a new one. */
  edited: boolean;
};

const noticeId = (uid: string) => `corridor-feeds-${uid}`;

const notice = (missing: Missing) => ({
  id: noticeId(missing.uid),
  color: "warning",
  title: `${missing.edited ? `Change to ${missing.name}` : missing.name} not added to ${missing.feeds.join(", ")}`,
  message: <MissingFeeds {...missing} />,
  autoClose: false as const,
});

/** The corridor is on TAK already, so Retry only adds it to the feeds. */
const MissingFeeds = (missing: Missing) => {
  const { uid, name, feeds, clientUid, edited } = missing;
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    const failed = await addToFeeds(uid, feeds, {
      addItem: timedAdd((feed, itemUid) => addItem(feed, itemUid, clientUid)),
    });
    setBusy(false);
    if (failed.length > 0) return notifications.update(notice({ ...missing, feeds: failed }));
    notifications.update({
      id: noticeId(uid),
      color: "success",
      title: undefined,
      message: `${edited ? `Change to ${name}` : name} added to ${feeds.join(", ")}`,
      autoClose: 5_000,
    });
  };
  return (
    <Stack gap={6} align="flex-start">
      <Text fz="xs">
        {edited ? "The change" : "The corridor"} is on TAK, but people who follow only the feed may
        not get it.
      </Text>
      <Button size="compact-xs" variant="default" loading={busy} onClick={() => void retry()}>
        Retry
      </Button>
    </Stack>
  );
};

/** Says which feeds lack the corridor, or the change to it, until they have it or it is dismissed. */
export const notifyMissingFeeds = (missing: Missing) => {
  // One already up for this corridor would keep its old feeds.
  notifications.hide(noticeId(missing.uid));
  notifications.show(notice(missing));
};
