import { Button, Group, Menu } from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconChevronDown,
  IconCurrentLocation,
  IconDownload,
  IconLock,
  IconNotes,
  IconPencil,
  IconPhoto,
  IconRoute,
  IconShape,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useState } from "react";
import type { WriteState } from "../commands.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { CotEvent, TakItem } from "../cot.ts";
import { takSender } from "../identity.ts";
import { hasPosition, labelOf } from "../items.ts";
import type { Mission } from "../missions/missions.ts";
import { sendItem, sendItemWithFiles } from "../send.ts";
import { loadAttachment, useItemAttachments } from "./attachments.ts";
import { AttachPhoto } from "./AttachPhoto.tsx";
import { DeleteItem } from "./DeleteItem.tsx";
import { exportTrack, TRACK_FORMATS } from "./ExportTrack.tsx";
import { isPointItem, type ItemActions } from "./item-actions.ts";
import { LogItemDialog } from "./ItemLog.tsx";

type Props = {
  item: TakItem;
  actions: ItemActions;
  /** The item's latest write to TAK, if any. */
  write: WriteState | undefined;
  callsign: string | null | undefined;
  contacts: RecipientGroup[];
  /** Why the item can't be sent to people, or undefined when it can. */
  sendReason: string | undefined;
  planActive: boolean;
  allMissions: Mission[];
  clientUid: string | undefined;
  /** The moment shown when replaying history; undefined when live. */
  replayAt: number | undefined;
  onSubmit: (event: CotEvent) => void;
  onCenter: () => void;
  following: boolean;
  /** Locks the map on the item, or lets go of it. */
  onFollow: () => void;
  /** ATAK's Bloodhound on this item; undefined where it can't be a target. */
  bloodhound?: { active: boolean; onToggle: () => void };
  onEdit: () => void;
  onMarkDestroyed: () => void;
  /** Starts moving or reshaping the item on the map; undefined when its geometry can't be edited. */
  onEditShape: (() => void) | undefined;
  editShapeLoading: boolean;
  /** While the item is edited: the buttons go, but open dialogs and their choices stay. */
  hidden?: boolean;
};

/** The item's buttons and More menu, and the dialogs they open. */
export const ItemActionBar = ({
  item,
  actions,
  write,
  callsign,
  contacts,
  sendReason,
  planActive,
  allMissions,
  clientUid,
  replayAt,
  onSubmit,
  onCenter,
  following,
  onFollow,
  bloodhound,
  onEdit,
  onMarkDestroyed,
  onEditShape,
  editShapeLoading,
  hidden,
}: Props) => {
  const [loggingAt, setLoggingAt] = useState<number>();
  const [dialog, setDialog] = useState<"delete">();
  const [photo, setPhoto] = useState<File | null>(null);
  const attachments = useItemAttachments(item);
  const send = async (callsigns: string[], withAttachments: boolean) => {
    if (!withAttachments) return sendItem(item, callsigns);
    const files = await Promise.all(attachments.map(loadAttachment));
    await sendItemWithFiles(item, files, takSender(callsign), callsigns);
  };
  const photoDialog = useFileDialog({
    accept: "image/*",
    multiple: false,
    resetOnOpen: true,
    onChange: (files) => setPhoto(files?.[0] ?? null),
  });

  return (
    <>
      {!hidden && (
        <Group gap={6}>
          <Button
            variant="default"
            size="xs"
            leftSection={<IconCurrentLocation size={14} />}
            onClick={onCenter}
            disabled={!hasPosition(item)}
            title="Centre on the map (C)"
          >
            Centre
          </Button>
          <Button
            variant={following ? "light" : "default"}
            color={following ? "accent" : undefined}
            size="xs"
            leftSection={<IconLock size={14} />}
            onClick={onFollow}
            disabled={!hasPosition(item)}
            aria-pressed={following}
            title={following ? "Stop following" : "Keep centred on the map"}
          >
            Follow
          </Button>
          {actions.edit && (
            <Button
              variant="default"
              size="xs"
              leftSection={<IconPencil size={14} />}
              onClick={onEdit}
            >
              Edit
            </Button>
          )}
          {onEditShape && actions.edit && (
            <Button
              variant="default"
              size="xs"
              leftSection={<IconShape size={14} />}
              loading={editShapeLoading}
              onClick={onEditShape}
            >
              {isPointItem(item) ? "Move" : "Shape"}
            </Button>
          )}
          {actions.send && (
            <SendTo
              what={labelOf(item)}
              contacts={contacts}
              note={planActive ? "Sent now, not staged in the active plan." : undefined}
              disabledReason={sendReason}
              attachments={attachments.length}
              onSend={send}
              feeds={
                actions.addToFeed && clientUid
                  ? { items: [item], attachments, missions: allMissions, clientUid }
                  : undefined
              }
            />
          )}
          {(actions.more || bloodhound) && (
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <Button variant="default" size="xs" rightSection={<IconChevronDown size={14} />}>
                  More
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                {bloodhound && (
                  <Menu.Item leftSection={<IconRoute size={14} />} onClick={bloodhound.onToggle}>
                    {bloodhound.active ? "Stop Bloodhound" : "Bloodhound"}
                  </Menu.Item>
                )}
                {actions.attachPhoto && (
                  <Menu.Item
                    leftSection={<IconPhoto size={14} />}
                    disabled={write === "sending"}
                    onClick={photoDialog.open}
                  >
                    Attach photo…
                  </Menu.Item>
                )}
                {actions.log && (
                  <Menu.Item
                    leftSection={<IconNotes size={14} />}
                    onClick={() => setLoggingAt(replayAt ?? Date.now())}
                  >
                    Log this…
                  </Menu.Item>
                )}
                {actions.exportTrack &&
                  TRACK_FORMATS.map((format) => (
                    <Menu.Item
                      key={format}
                      leftSection={<IconDownload size={14} />}
                      onClick={() =>
                        void exportTrack(item, format).catch((err: Error) =>
                          notifications.show({ color: "warning", message: err.message }),
                        )
                      }
                    >
                      Track {format.toUpperCase()}
                    </Menu.Item>
                  ))}
                {actions.markDestroyed && (
                  <Menu.Item
                    color="danger"
                    leftSection={<IconX size={14} />}
                    onClick={onMarkDestroyed}
                  >
                    Mark destroyed
                  </Menu.Item>
                )}
                {actions.delete && (
                  <>
                    <Menu.Divider />
                    <Menu.Item
                      color="danger"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => setDialog("delete")}
                    >
                      Delete…
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      )}
      {loggingAt !== undefined && (
        <LogItemDialog item={item} at={loggingAt} onClose={() => setLoggingAt(undefined)} />
      )}
      {actions.attachPhoto && callsign && (
        <AttachPhoto
          item={item}
          callsign={callsign}
          contacts={contacts}
          photo={photo}
          onClose={() => setPhoto(null)}
        />
      )}
      <DeleteItem
        item={item}
        onSubmit={onSubmit}
        opened={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </>
  );
};
