import {
  ActionIcon,
  Button,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowBackUp,
  IconCheck,
  IconChecks,
  IconChevronDown,
  IconChevronRight,
  IconTrash,
} from "@tabler/icons-react";
import { useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { PanelActions, PanelMenu } from "../panel.tsx";
import { isUnreadNotice, type Notice } from "./notices.ts";
import { clearHandledNotices, handleNotice, markNoticesRead, useNotices } from "./store.ts";

const NoticeRow = ({
  notice,
  now,
  by,
  onOpen,
}: {
  notice: Notice;
  now: number;
  by: string | undefined;
  onOpen: () => void;
}) => {
  const unread = isUnreadNotice(notice);
  const handled = notice.handled !== undefined;
  const toggleLabel = handled ? "Back to queue" : "Mark handled";
  return (
    <Group gap={4} wrap="nowrap">
      <UnstyledButton
        className="tak-row"
        data-unread={unread || undefined}
        data-faded={handled || undefined}
        style={{ flex: 1, minWidth: 0 }}
        onClick={onOpen}
      >
        <Group gap="xs" wrap="nowrap">
          <Text fz="sm" fw={unread ? 700 : 500} truncate style={{ flex: 1, minWidth: 0 }}>
            {notice.name}
          </Text>
          <Text fz="xs" c="dimmed" className="tak-mono" style={{ flexShrink: 0 }}>
            {formatAge(now - notice.time)}
          </Text>
        </Group>
        <Text fz="xs" c="dimmed" truncate>
          {notice.feed}
          {notice.hash ? " · file" : ""}
          {by ? ` · by ${by}` : ""}
        </Text>
      </UnstyledButton>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        aria-label={`${toggleLabel}: ${notice.name}`}
        title={toggleLabel}
        onClick={() => handleNotice(notice.id, !handled)}
      >
        {handled ? <IconArrowBackUp size={16} /> : <IconCheck size={16} />}
      </ActionIcon>
    </Group>
  );
};

/** New items and files in subscribed feeds: a review queue, newest first. */
export const NotificationsDrawer = ({
  subscribed,
  callsignOf,
  onOpen,
}: {
  /** Whether any feed is subscribed here, i.e. whether updates can arrive. */
  subscribed: boolean;
  callsignOf: (uid: string) => string | undefined;
  onOpen: (notice: Notice) => void;
}) => {
  const notices = useNotices();
  const now = useNow(30_000);
  const [showHandled, setShowHandled] = useState(false);
  const queue = notices.filter((n) => n.handled === undefined);
  const handled = notices.filter((n) => n.handled !== undefined);
  const open = (notice: Notice) => {
    markNoticesRead((n) => n.id === notice.id);
    onOpen(notice);
  };
  const row = (notice: Notice) => (
    <NoticeRow
      key={notice.id}
      notice={notice}
      now={now}
      by={notice.creatorUid && (callsignOf(notice.creatorUid) ?? notice.creatorUid)}
      onOpen={() => open(notice)}
    />
  );

  return (
    <>
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconChecks size={14} />}
            disabled={!notices.some(isUnreadNotice)}
            onClick={() => markNoticesRead(() => true)}
          >
            Mark all read
          </Menu.Item>
          <Menu.Item
            leftSection={<IconTrash size={14} />}
            disabled={handled.length === 0}
            onClick={clearHandledNotices}
          >
            Clear handled
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      {notices.length === 0 ? (
        <Placeholder
          title="No updates"
          detail={
            subscribed
              ? "New items and files in your subscribed feeds show up here."
              : "Show a feed on the map in Data Sync to get its updates."
          }
        />
      ) : (
        <ScrollArea style={{ flex: 1 }}>
          <Stack gap={2}>
            {queue.length > 0 ? (
              <Text fz="xs" c="dimmed" px="xs">
                {queue.length} to handle
              </Text>
            ) : (
              <Text fz="sm" c="dimmed" ta="center" p="sm">
                All handled.
              </Text>
            )}
            {queue.map(row)}
            {handled.length > 0 && (
              <Button
                size="xs"
                variant="subtle"
                color="gray"
                justify="start"
                leftSection={
                  showHandled ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />
                }
                onClick={() => setShowHandled((shown) => !shown)}
              >
                Handled {handled.length}
              </Button>
            )}
            {showHandled && handled.map(row)}
          </Stack>
        </ScrollArea>
      )}
    </>
  );
};
