// Reads SDK rooms, which mutate in place — see View.tsx.
"use no memo";

import {
  Button,
  Group,
  Input,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { MatrixClient, Room } from "matrix-js-sdk";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import { signIn, signOut, useChatStatus, useRoomListChanges } from "./matrix.ts";
import type { ChatConfig } from "./widget.ts";

const RoomSelect = ({
  client,
  value,
  onChange,
}: {
  client: MatrixClient;
  value: string | undefined;
  onChange: (roomId: string | undefined, roomName: string | undefined) => void;
}) => {
  useRoomListChanges(client);
  const rooms = client
    .getRooms()
    .filter((room) => room.getMyMembership() === "join" && !room.isSpaceRoom())
    .map((room) => ({ value: room.roomId, label: room.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return (
    <Select
      label={t("chat.room")}
      description={t("chat.roomHint")}
      placeholder={t("chat.pickRoom")}
      searchable
      data={rooms}
      value={value ?? null}
      onChange={(roomId, option) => onChange(roomId ?? undefined, option?.label)}
    />
  );
};

const inviterOf = (client: MatrixClient, room: Room) => {
  const inviter = room.getMember(client.getSafeUserId())?.events.member?.getSender();
  return inviter && (room.getMember(inviter)?.name ?? inviter);
};

const Invite = ({
  client,
  room,
  onJoined,
}: {
  client: MatrixClient;
  room: Room;
  onJoined: (room: Room) => void;
}) => {
  const [busy, setBusy] = useState<"accept" | "decline">();
  const run = async (kind: "accept" | "decline") => {
    setBusy(kind);
    try {
      if (kind === "accept") {
        await client.joinRoom(room.roomId);
        onJoined(room);
      } else {
        await client.leave(room.roomId);
      }
    } catch (err) {
      notifications.show({
        color: "danger",
        title: t(kind === "accept" ? "chat.acceptFailed" : "chat.declineFailed", {
          room: room.name,
        }),
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(undefined);
    }
  };
  const inviter = inviterOf(client, room);
  return (
    <Paper withBorder p="xs">
      <Group gap="xs" wrap="nowrap">
        <Stack gap={0} flex={1} miw={0}>
          <Text fz="sm" truncate>
            {room.name}
          </Text>
          {inviter && (
            <Text fz="xs" c="dimmed" truncate>
              {t("chat.invitedBy", { name: inviter })}
            </Text>
          )}
        </Stack>
        <Button
          size="compact-xs"
          variant="default"
          loading={busy === "decline"}
          disabled={busy !== undefined}
          onClick={() => void run("decline")}
        >
          {t("common.decline")}
        </Button>
        <Button
          size="compact-xs"
          loading={busy === "accept"}
          disabled={busy !== undefined}
          onClick={() => void run("accept")}
        >
          {t("common.accept")}
        </Button>
      </Group>
    </Paper>
  );
};

const Invites = ({
  client,
  onJoined,
}: {
  client: MatrixClient;
  onJoined: (room: Room) => void;
}) => {
  useRoomListChanges(client);
  const invites = client
    .getRooms()
    .filter((room) => room.getMyMembership() === "invite" && !room.isSpaceRoom());
  if (invites.length === 0) return null;
  return (
    <Stack gap={4}>
      <SectionHeading>{t("chat.invites")}</SectionHeading>
      {invites.map((room) => (
        <Invite key={room.roomId} client={client} room={room} onJoined={onJoined} />
      ))}
    </Stack>
  );
};

const ChatConfigForm = ({ config, onChange }: WidgetConfigProps<ChatConfig>) => {
  const status = useChatStatus();

  const selectRoom = (roomId: string | undefined, roomName: string | undefined) => {
    const client = status.kind === "ready" ? status.client : undefined;
    const previousName = config.roomId && client?.getRoom(config.roomId)?.name;
    const titleIsDefault = !config.title || config.title === previousName;
    const title = titleIsDefault ? roomName?.slice(0, 100) : config.title;
    onChange({ ...config, roomId, title });
  };

  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <Stack gap="xs">
        <Switch
          label={t("chat.showTimestamps")}
          checked={config.showTimestamps !== false}
          onChange={(e) => onChange({ ...config, showTimestamps: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.showMedia")}
          checked={config.showMedia !== false}
          onChange={(e) => onChange({ ...config, showMedia: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.readOnly")}
          description={t("chat.readOnlyHint")}
          checked={config.readOnly === true}
          onChange={(e) => onChange({ ...config, readOnly: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.markRead")}
          description={t("chat.markReadHint")}
          checked={config.markAsRead ?? config.readOnly !== true}
          onChange={(e) => onChange({ ...config, markAsRead: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.showReactions")}
          checked={config.showReactions !== false}
          onChange={(e) => onChange({ ...config, showReactions: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.showSeenBy")}
          checked={config.showSeenBy ?? config.readOnly !== true}
          onChange={(e) => onChange({ ...config, showSeenBy: e.currentTarget.checked })}
        />
        <Switch
          label={t("chat.compact")}
          checked={config.compact === true}
          onChange={(e) => onChange({ ...config, compact: e.currentTarget.checked })}
        />
        <Input.Wrapper label={t("chat.textSize")}>
          <SegmentedControl
            size="xs"
            data={[
              { value: "sm", label: "S" },
              { value: "md", label: "M" },
              { value: "lg", label: "L" },
              { value: "xl", label: "XL" },
            ]}
            value={config.textSize ?? "md"}
            onChange={(value) =>
              onChange({ ...config, textSize: value as NonNullable<ChatConfig["textSize"]> })
            }
          />
        </Input.Wrapper>
        <Select
          label={t("chat.notify")}
          description={t("chat.notifyHint")}
          data={[
            { value: "off", label: t("common.off") },
            { value: "mentions", label: t("chat.notifyMentions") },
            { value: "all", label: t("chat.notifyAll") },
          ]}
          value={config.notify ?? "off"}
          allowDeselect={false}
          onChange={(value) => {
            const notify = (value ?? "off") as NonNullable<ChatConfig["notify"]>;
            if (notify !== "off" && Notification.permission === "default") {
              void Notification.requestPermission();
            }
            onChange({ ...config, notify });
          }}
        />
        <Text fz="xs" c="dimmed">
          {t("chat.smallHint")}
        </Text>
      </Stack>
      {status.kind === "ready" ? (
        <>
          <RoomSelect client={status.client} value={config.roomId} onChange={selectRoom} />
          <Invites
            client={status.client}
            onJoined={(room) => {
              if (!config.roomId) selectRoom(room.roomId, room.name);
            }}
          />
          <Stack gap={2} mt="xs">
            <SectionHeading>{t("chat.account")}</SectionHeading>
            <Text fz="xs" c="dimmed">
              {t("chat.signedInAs", { user: status.client.getUserId() ?? "" })}
            </Text>
          </Stack>
          <Button variant="default" size="xs" onClick={() => void signOut()}>
            {t("chat.signOut")}
          </Button>
        </>
      ) : status.kind === "signed-out" ? (
        <Button size="xs" onClick={signIn}>
          {t("chat.signInToPick")}
        </Button>
      ) : (
        <Text fz="xs" c="dimmed">
          {t("chat.notConnected")}
        </Text>
      )}
    </Stack>
  );
};

export default ChatConfigForm;
