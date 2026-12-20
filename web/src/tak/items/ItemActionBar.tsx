import { ActionIcon, Button, Group, Menu, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconCircles,
  IconCurrentLocation,
  IconDots,
  IconDownload,
  IconLock,
  IconMessage,
  IconNotes,
  IconPencil,
  IconPhoto,
  IconRoute,
  IconRuler2,
  IconSend,
  IconShape,
  IconTarget,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import type { WriteState } from "../commands.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import { CorridorActions } from "../corridors/CorridorActions.tsx";
import type { CotEvent, TakItem } from "../cot.ts";
import type { RingsKind } from "../drawing/rings-look.ts";
import { takSender } from "../identity.ts";
import { hasPosition, labelOf } from "../items.ts";
import type { Mission } from "../missions/missions.ts";
import { accountVerified } from "../plans/plans.ts";
import { sendItem, sendItemWithFiles } from "../send.ts";
import { loadAttachment, useItemAttachments } from "./attachments.ts";
import { DeleteItem } from "./DeleteItem.tsx";
import { exportTrack, TRACK_FORMATS } from "./ExportTrack.tsx";
import {
  isPointItem,
  type ItemActions,
  type ItemSlot,
  itemSlots,
  type MoreAction,
  moreActions,
} from "./item-actions.ts";

type Props = {
  item: TakItem;
  actions: ItemActions;
  /** The item's latest write to TAK, if any. */
  write: WriteState | undefined;
  callsign: string | null | undefined;
  contacts: RecipientGroup[];
  /** Why the item can't be sent to people, or undefined when it can. */
  sendReason: string | undefined;
  /** Photos kept with the item's local draft; sent only with the item, to chosen people. */
  localPhotos: File[] | undefined;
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
  /** Opens the range rings or bullseye card on the item; undefined where it can't have them. */
  onRings?: (kind: RingsKind) => void;
  /** Opens a chat with a TAK user. */
  onChat: () => void;
  /** Why the item can't be edited, shown on the disabled Edit button. */
  readOnlyReason: string | undefined;
  onAttachPhoto: () => void;
  /** Opens "Log this…" on the item as it is at that moment. */
  onLog: (at: number) => void;
  onEdit: () => void;
  onMarkDestroyed: () => void;
  /** Starts moving or reshaping the item on the map; undefined when its geometry can't be edited. */
  onEditShape: (() => void) | undefined;
  editShapeLoading: boolean;
  /** Measures an R&B line from the item; undefined where it can't. */
  onRangeBearing?: () => void;
  /** An action chosen elsewhere (the map's ring) that this bar's dialogs carry out once. */
  request?: MoreAction;
  onRequestHandled?: () => void;
  /** A corridor's own edits, which take the place of Edit and Shape. */
  corridor?: CorridorEdits & { readOnlyReason: string | undefined };
  /** While the item is edited: the buttons go, but open dialogs and their choices stay. */
  hidden?: boolean;
};

export type CorridorEdits = { onEdit: () => void; onReopen: () => void; onEnd: () => void };

/**
 * The item's buttons and More menu, and the dialogs they open: three buttons
 * in the same places for every item, the first filled, the rest under More.
 */
export const ItemActionBar = ({
  item,
  actions,
  write,
  callsign,
  contacts,
  sendReason,
  localPhotos,
  allMissions,
  clientUid,
  replayAt,
  onSubmit,
  onCenter,
  following,
  onFollow,
  bloodhound,
  onRings,
  onChat,
  readOnlyReason,
  onAttachPhoto,
  onLog,
  onEdit,
  onMarkDestroyed,
  onEditShape,
  editShapeLoading,
  onRangeBearing,
  request,
  onRequestHandled,
  corridor,
  hidden,
}: Props) => {
  const [dialog, setDialog] = useState<"delete" | "send">();
  const attachments = useItemAttachments(item, localPhotos);
  const send = async (callsigns: string[], withAttachments: boolean) => {
    if (item.draft && !(await accountVerified()))
      throw new Error("Your account couldn't be verified, so the draft wasn't sent");
    if (!withAttachments) return sendItem(item, callsigns);
    const files = await Promise.all(attachments.map(loadAttachment));
    await sendItemWithFiles(item, files, takSender(callsign), callsigns);
  };
  const slots = itemSlots(item);
  const more = moreActions(item, actions, {
    // A corridor's area is reshaped from its own actions.
    canMove: !!onEditShape && !(actions.areaEdits && corridor),
    bloodhound: !!bloodhound,
    rangeBearing: !!onRangeBearing,
    rings: !!onRings,
  });
  const positioned = hasPosition(item);
  const sendTo = (primary: boolean, opened?: boolean) => (
    <SendTo
      what={labelOf(item)}
      contacts={contacts}
      note={[
        "Only the people you choose get it.",
        item.draft && "The draft stays here; nothing is broadcast.",
        localPhotos?.length &&
          "Included photos are stored on TAK for them, like an ATAK data package.",
      ]
        .filter(Boolean)
        .join(" ")}
      disabledReason={sendReason}
      attachments={attachments}
      onSend={send}
      feeds={
        actions.addToFeed && clientUid
          ? { items: [item], attachments, missions: allMissions, clientUid }
          : undefined
      }
      primary={primary}
      opened={opened}
      onClose={() => setDialog(undefined)}
    />
  );

  const slot = (name: ItemSlot, primary: boolean) => {
    const variant = primary ? "filled" : "default";
    switch (name) {
      case "send":
        return sendTo(primary);
      case "chat":
        return (
          <Button
            variant={variant}
            size="xs"
            leftSection={<IconMessage size={14} />}
            onClick={onChat}
          >
            Chat
          </Button>
        );
      case "centre":
        return (
          <Button
            variant={variant}
            size="xs"
            leftSection={<IconCurrentLocation size={14} />}
            onClick={onCenter}
            disabled={!positioned}
            title="Centre on the map (C)"
          >
            Centre
          </Button>
        );
      case "edit":
        if (actions.areaEdits && corridor)
          return (
            <CorridorActions
              item={item}
              {...corridor}
              onEditArea={onEditShape}
              editAreaLoading={editShapeLoading}
            />
          );
        return (
          <Tooltip label={readOnlyReason} disabled={actions.edit} withArrow>
            <Button
              variant={variant}
              size="xs"
              leftSection={<IconPencil size={14} />}
              onClick={onEdit}
              disabled={!actions.edit}
            >
              Edit
            </Button>
          </Tooltip>
        );
      case "follow":
        return (
          <Button
            variant={following ? "light" : variant}
            color={following ? "accent" : undefined}
            size="xs"
            leftSection={<IconLock size={14} />}
            onClick={onFollow}
            disabled={!positioned}
            aria-pressed={following}
            title={following ? "Stop following" : "Keep centred on the map"}
          >
            Follow
          </Button>
        );
    }
  };

  const startLog = () => onLog(replayAt ?? Date.now());
  useEffect(() => {
    if (!request) return;
    onRequestHandled?.();
    const dialogs: Partial<Record<MoreAction, () => void>> = {
      send: () => setDialog("send"),
      delete: () => setDialog("delete"),
      log: startLog,
      attachPhoto: onAttachPhoto,
      markDestroyed: onMarkDestroyed,
    };
    dialogs[request]?.();
    // Once per request; the handlers are the current render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const MORE: Record<MoreAction, () => ReactNode> = {
    follow: () => (
      <Menu.Item key="follow" leftSection={<IconLock size={14} />} onClick={onFollow}>
        {following ? "Stop following" : "Follow"}
      </Menu.Item>
    ),
    move: () => (
      <Menu.Item
        key="move"
        leftSection={<IconShape size={14} />}
        disabled={editShapeLoading}
        onClick={onEditShape}
      >
        {isPointItem(item) ? "Move" : "Edit shape"}
      </Menu.Item>
    ),
    rangeBearing: () => (
      <Menu.Item key="rangeBearing" leftSection={<IconRuler2 size={14} />} onClick={onRangeBearing}>
        R&B line from here
      </Menu.Item>
    ),
    bloodhound: () =>
      bloodhound && (
        <Menu.Item
          key="bloodhound"
          leftSection={<IconRoute size={14} />}
          onClick={bloodhound.onToggle}
        >
          {bloodhound.active ? "Stop Bloodhound" : "Bloodhound"}
        </Menu.Item>
      ),
    rings: () => (
      <Menu.Item
        key="rings"
        leftSection={<IconCircles size={14} />}
        onClick={() => onRings?.("rings")}
      >
        Range rings…
      </Menu.Item>
    ),
    bullseye: () => (
      <Menu.Item
        key="bullseye"
        leftSection={<IconTarget size={14} />}
        onClick={() => onRings?.("bullseye")}
      >
        Bullseye…
      </Menu.Item>
    ),
    send: () => (
      <Menu.Item key="send" leftSection={<IconSend size={14} />} onClick={() => setDialog("send")}>
        Send to…
      </Menu.Item>
    ),
    attachPhoto: () => (
      <Menu.Item
        key="attachPhoto"
        leftSection={<IconPhoto size={14} />}
        disabled={write === "sending"}
        onClick={onAttachPhoto}
      >
        Attach photo…
      </Menu.Item>
    ),
    log: () => (
      <Menu.Item key="log" leftSection={<IconNotes size={14} />} onClick={startLog}>
        Log this…
      </Menu.Item>
    ),
    exportTrack: () =>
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
      )),
    markDestroyed: () => (
      <Menu.Item
        key="markDestroyed"
        color="danger"
        leftSection={<IconX size={14} />}
        onClick={onMarkDestroyed}
      >
        Mark destroyed
      </Menu.Item>
    ),
    delete: () => (
      <Fragment key="delete">
        <Menu.Divider />
        <Menu.Item
          color="danger"
          leftSection={<IconTrash size={14} />}
          onClick={() => setDialog("delete")}
        >
          Delete…
        </Menu.Item>
      </Fragment>
    ),
  };

  return (
    <>
      {!hidden && (
        <Group gap={6} wrap="nowrap" className="tak-item-actions">
          {slots.map((name, i) => (
            <Fragment key={name}>{slot(name, i === 0)}</Fragment>
          ))}
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="default"
                size={30}
                aria-label="More actions"
                title="More actions"
                disabled={more.length === 0}
              >
                <IconDots size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>{more.map((action) => MORE[action]())}</Menu.Dropdown>
          </Menu>
        </Group>
      )}
      {(more.includes("send") || dialog === "send") && sendTo(false, dialog === "send")}
      <DeleteItem
        item={item}
        onSubmit={onSubmit}
        opened={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </>
  );
};
