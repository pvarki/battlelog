import { Badge, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import { useLiveEvents } from "../../events/live-events.ts";
import { formatShortDateTime } from "../../time.ts";
import { linkedTo } from "../links.ts";
import { formatDiaryNumber } from "./log-this.ts";

/** The newest log entries linked to the item `uid`; nothing while there are none. */
export const ItemLogEntries = ({
  uid,
  onOpenEvent,
}: {
  uid: string;
  onOpenEvent: (eventId: string) => void;
}) => {
  const { events, failed } = useLiveEvents({ limit: 20, ...linkedTo(uid) });
  if (!events?.length && !failed) return null;
  return (
    <div>
      <Text fz="xs" c="dimmed">
        Log entries
      </Text>
      {failed && !!events?.length && <StaleNotice />}
      {failed && !events?.length && (
        <Text fz="xs" c="dimmed">
          Could not load log entries
        </Text>
      )}
      <Stack gap={2}>
        {events?.map((event) => (
          <UnstyledButton key={event.eventId} onClick={() => onOpenEvent(event.eventId)}>
            <Group gap={6} wrap="nowrap" fz="xs">
              <Text fz="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {formatShortDateTime(event.eventTime ?? event.createdAt)}
              </Text>
              <Text fz="xs" truncate style={{ flex: 1 }}>
                {event.diaryNumber ? `${formatDiaryNumber(event.diaryNumber)} ` : ""}
                {event.header}
              </Text>
              {event.type && (
                <Badge size="xs" variant="light" style={{ flexShrink: 0 }}>
                  {event.type}
                </Badge>
              )}
            </Group>
          </UnstyledButton>
        ))}
      </Stack>
    </div>
  );
};
