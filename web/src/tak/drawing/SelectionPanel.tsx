import { Button, Group, Menu, Popover, Text, TextInput } from "@mantine/core";
import {
  IconArrowsMove,
  IconChevronDown,
  IconDownload,
  IconHash,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { TakItem } from "../cot.ts";
import { download } from "../download.ts";
import { validateTag } from "../items/hashtags.ts";
import type { Mission } from "../missions/missions.ts";
import { onTak, selectionPackage, sendItems } from "./selection-actions.ts";

type Props = {
  items: TakItem[];
  /** How many of the selected items this user may move and delete. */
  movable: number;
  deletable: number;
  /** How many of the selected items are areas, which can be moved but never deleted. */
  areas?: number;
  moving: boolean;
  onMove: () => void;
  onCancelMove: () => void;
  onDelete: () => void;
  onClear: () => void;
  /** Adds the tag to the remarks of the items this user may change, and re-sends them. */
  onTag: (tag: string) => void;
  /** The local plan changes are kept in until sent. */
  planName: string;
  contacts: RecipientGroup[];
  /** Why the items can't be sent to people, or undefined when they can. */
  sendReason: string | undefined;
  allMissions: Mission[];
  /** Who this browser writes to TAK as; undefined when feeds can't be changed. */
  clientUid: string | undefined;
  children?: ReactNode;
};

const hintFor = ({ items, movable, deletable, areas = 0, moving }: Props) => {
  const count = items.length;
  if (moving) return "Click where the middle of the group goes.";
  const locked = count - Math.min(movable, deletable + areas);
  const lockedNote = locked > 0 ? ` ${locked} of them can't be changed from here.` : "";
  const areaNote = areas > 0 ? " Areas are never deleted: end them instead." : "";
  return `Shift-click, Shift-drag or the lasso (Tools) adds or removes items.${lockedNote}${areaNote}`;
};

/** ATAK's "+" on the Hashtags list: one tag added to every picked item. */
const TagButton = ({ count, onTag }: { count: number; onTag: (tag: string) => void }) => {
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const tag = validateTag(draft);
  return (
    <Popover opened={opened} onChange={setOpened} position="top" withinPortal trapFocus>
      <Popover.Target>
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<IconHash size={14} />}
          disabled={count === 0}
          onClick={() => setOpened((o) => !o)}
        >
          Tag {count}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!tag) return;
            onTag(tag);
            setDraft("");
            setOpened(false);
          }}
        >
          <Group gap={4} wrap="nowrap" align="end">
            <TextInput
              size="xs"
              label={`Add a tag to ${count} items`}
              placeholder="#tag"
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              data-autofocus
            />
            <Button size="xs" type="submit" disabled={!tag}>
              Add {tag}
            </Button>
          </Group>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
};

const packageName = () => `Selection ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;

/** Several items picked together, to act on in one go like ATAK's lasso. */
export const SelectionPanel = (props: Props) => {
  const { items, movable, deletable, moving, onMove, onCancelMove, onDelete, onClear } = props;
  const { planName, contacts, sendReason, allMissions, clientUid } = props;
  const [dialog, setDialog] = useState<"delete">();
  const shared = onTak(items);
  const draftNote = shared.length < items.length ? " Plan drafts stay out." : "";
  const exportPackage = () => {
    const name = packageName();
    download(selectionPackage(items, name), `${name.replace(/[ :]/g, "-")}.zip`);
  };
  return (
    <>
      <Group gap={4} wrap="nowrap" justify="space-between">
        <Text fz="xs" fw={600} px={6}>
          {items.length} selected
        </Text>
        <Group gap={4} wrap="nowrap" className="tak-selection-actions">
          {moving ? (
            <Button size="compact-xs" variant="subtle" color="gray" onClick={onCancelMove}>
              Cancel move (Esc)
            </Button>
          ) : (
            <>
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<IconArrowsMove size={14} />}
                disabled={movable === 0}
                onClick={onMove}
              >
                Move {movable}
              </Button>
              <SendTo
                what={shared.length === 1 ? "1 item" : `${shared.length} items`}
                contacts={contacts}
                note={`Sent now to the chosen people only.${draftNote}`}
                disabledReason={shared.length ? sendReason : "Only plan drafts are selected"}
                onSend={(callsigns) => sendItems(shared, callsigns)}
                feeds={
                  clientUid && shared.length
                    ? { items: shared, missions: allMissions, clientUid }
                    : undefined
                }
              />
              <TagButton count={deletable} onTag={props.onTag} />
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    rightSection={<IconChevronDown size={14} />}
                  >
                    More
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconDownload size={14} />} onClick={exportPackage}>
                    Export data package
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
              <Button
                size="compact-xs"
                variant="subtle"
                color="danger"
                leftSection={<IconTrash size={14} />}
                disabled={deletable === 0}
                onClick={() => setDialog("delete")}
              >
                Delete {deletable}
              </Button>
              <Button
                size="compact-xs"
                variant="subtle"
                color="gray"
                leftSection={<IconX size={14} />}
                onClick={onClear}
              >
                Clear (Esc)
              </Button>
            </>
          )}
          {props.children}
        </Group>
      </Group>
      <Text fz="xs" c="dimmed" px={6} pt={2}>
        {hintFor(props)}
      </Text>
      <ConfirmDialog
        opened={dialog === "delete"}
        onClose={() => setDialog(undefined)}
        title={`Delete ${deletable} items?`}
        confirmLabel="Delete"
        onConfirm={onDelete}
      >
        The deletes are kept in {planName}. They reach other TAK users only if you broadcast them
        from Plans. Undo takes them back.
      </ConfirmDialog>
    </>
  );
};
