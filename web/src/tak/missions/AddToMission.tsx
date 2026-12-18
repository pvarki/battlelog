import { Button, Group, Modal, Select, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useEffect, useState } from "react";
import type { TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";
import { type Attachment, attachmentCount, storeAttachments } from "../items/attachments.ts";
import { IncludeAttachments } from "../items/IncludeAttachments.tsx";
import { notifyFailure } from "../notify.ts";
import type { Mission } from "./missions.ts";
import { addFiles, addItems, canWriteAs, loadSubscription, useSubscriptions } from "./writes.ts";

type Props = {
  items: TakItem[];
  /** Offered to go along, as files of the feed. */
  attachments?: Attachment[];
  missions: Mission[];
  clientUid: string;
  opened: boolean;
  onClose: () => void;
};

/** Adds the items to one of the missions this user is subscribed to, like ATAK's Data Sync. */
export const AddToMission = ({
  items,
  attachments = [],
  missions,
  clientUid,
  opened,
  onClose,
}: Props) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [withAttachments, setWithAttachments] = useState(true);
  useEffect(() => {
    if (opened) setWithAttachments(true);
  }, [opened]);
  const subscriptions = useSubscriptions();
  const what = items.length === 1 && items[0] ? labelOf(items[0]) : `${items.length} items`;
  const candidates = missions.filter((m) => items.some((i) => !m.itemUids.includes(i.uid)));
  const candidateKey = candidates.map((m) => m.name).join("\n");
  useEffect(() => {
    if (!opened) return;
    for (const name of candidateKey.split("\n")) {
      if (name) void loadSubscription(name, clientUid).catch(() => undefined);
    }
  }, [opened, candidateKey, clientUid]);

  const options = candidates.map((m) => {
    const subscription = subscriptions.get(m.name);
    const why = !subscription
      ? " (subscribe first)"
      : canWriteAs(subscription.role)
        ? ""
        : " (read-only)";
    return { value: m.name, label: m.name + why, disabled: !!why };
  });

  const add = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      const mission = candidates.find((m) => m.name === chosen);
      const uids = items.map((i) => i.uid).filter((uid) => !mission?.itemUids.includes(uid));
      const missed = await addItems(chosen, uids, clientUid);
      if (missed.length) throw new Error(`TAK didn't confirm ${missed.length} of them`);
      if (withAttachments && attachments.length) {
        await storeAttachments(attachments, clientUid)
          .then((hashes) => addFiles(chosen, hashes, clientUid))
          .then(
            () =>
              notifications.show({
                color: "success",
                message: `${what} added to ${chosen} with ${attachmentCount(attachments.length)}`,
              }),
            notifyFailure(`Attachments not added to ${chosen}`),
          );
      }
      onClose();
      setChosen(null);
    } catch (err) {
      notifyFailure(`${what} not added to ${chosen}`)(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={`Add ${what} to a Data Sync feed`} centered>
      <Stack gap="sm">
        <Select
          size="xs"
          label="Feed"
          placeholder={candidates.length ? "Choose a feed" : "No other feeds"}
          data={options}
          value={chosen}
          onChange={setChosen}
          searchable
          comboboxProps={{ withinPortal: true }}
        />
        <IncludeAttachments
          count={attachments.length}
          description="Added to the feed as files alongside the marker."
          checked={withAttachments}
          onChange={setWithAttachments}
        />
        <Text fz="xs" c="dimmed">
          Only feeds you're subscribed to take items: TAK ignores changes from users who aren't.
          Subscribe in Data Sync.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button size="xs" loading={busy} disabled={!chosen} onClick={() => void add()}>
            Add
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
