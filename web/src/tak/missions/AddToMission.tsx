import { Button, Group, Modal, Select, Stack, Text } from "@mantine/core";
import { IconFolderPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { TakItem } from "../core/cot.ts";
import { labelOf } from "../core/items.ts";
import { notifyFailure } from "../ui/notify.ts";
import type { Mission } from "./missions.ts";
import { addItems, canWriteAs, loadSubscription, useSubscriptions } from "./writes.ts";

type Props = {
  /** One item from its details, or a lasso selection. */
  items: TakItem[];
  missions: Mission[];
  clientUid: string;
  opened: boolean;
  onClose: () => void;
};

const describe = (items: TakItem[]) =>
  items.length === 1 && items[0] ? labelOf(items[0]) : `${items.length} items`;

/** Adds the items to one of the missions this user is subscribed to, like ATAK's Data Sync. */
export const AddToMission = ({ items, missions, clientUid, opened, onClose }: Props) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const subscriptions = useSubscriptions();
  const what = describe(items);
  // A feed that already has some of the items still takes the rest.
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
      const inFeed = new Set(missions.find((m) => m.name === chosen)?.itemUids);
      const uids = items.map((i) => i.uid).filter((uid) => !inFeed.has(uid));
      const missed = await addItems(chosen, uids, clientUid);
      if (missed.length) {
        throw new Error(
          missed.length === uids.length
            ? "TAK didn't confirm the change."
            : `TAK took ${uids.length - missed.length} of ${uids.length}; the rest aren't in the feed.`,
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

type ButtonProps = Omit<Props, "opened" | "onClose">;

/** The lasso selection's way into a feed, as ATAK's Data Sync adds items by lasso. */
export const AddToMissionButton = (props: ButtonProps) => {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Button
        size="compact-xs"
        variant="subtle"
        leftSection={<IconFolderPlus size={14} />}
        onClick={() => setOpened(true)}
      >
        Add {props.items.length} to feed
      </Button>
      <AddToMission {...props} opened={opened} onClose={() => setOpened(false)} />
    </>
  );
};
