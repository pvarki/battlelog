import { Anchor, Badge, Button, Code, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";
import type { EventResponse } from "../api.ts";
import { t } from "../i18n/index.ts";
import { formatDateTime } from "../time.ts";
import { EventImage } from "./EventImage.tsx";
import { ImageTagEditor } from "./ImageTagEditor.tsx";

const Field = ({ label, children }: { label: string; children: ReactNode }) => {
  if (children == null || children === "") return null;
  return (
    <div>
      <Text fz="xs" c="dimmed">
        {label}
      </Text>
      <Text fz="sm">{children}</Text>
    </div>
  );
};

export const EventDetail = ({
  event,
  onUpdated,
  onShowHistory,
}: {
  event: EventResponse;
  onUpdated?: (updated: EventResponse) => void;
  onShowHistory: () => void;
}) => (
  <Stack gap="sm">
    {event.type && (
      <Badge variant="light" style={{ alignSelf: "flex-start" }}>
        {event.type}
      </Badge>
    )}
    <EventImage event={event} />
    <Field label={t("field.eventTime")}>
      {event.eventTime ? formatDateTime(event.eventTime) : null}
    </Field>
    <Field label={t("field.logged")}>{formatDateTime(event.createdAt)}</Field>
    <Field label={t("field.admiraltyRating")}>
      {event.admiraltyReliability || event.admiraltyAccuracy
        ? `${event.admiraltyReliability ?? "–"}${event.admiraltyAccuracy ?? "–"} — source reliability ${event.admiraltyReliability ?? t("event.notRated")}, information credibility ${event.admiraltyAccuracy ?? t("event.notRated")}`
        : null}
    </Field>
    <Field label={t("field.tags")}>{event.tags?.join(", ")}</Field>
    {event.type === "image" && onUpdated && <ImageTagEditor event={event} onSaved={onUpdated} />}
    <Field label={t("field.hcoeDomains")}>{event.hcoeDomains?.join(", ")}</Field>
    <Field label={t("field.location")}>{event.location}</Field>
    <Field label={t("field.coordinates")}>
      {event.locationPoint ? `${event.locationPoint.lat}, ${event.locationPoint.lng}` : null}
    </Field>
    <Field label={t("field.source")}>
      {event.type === "rss-news" &&
      event.sourceUri &&
      URL.canParse(event.sourceUri) &&
      /^https?:\/\//i.test(event.sourceUri) ? (
        <Anchor
          href={event.sourceUri}
          target="_blank"
          rel="noopener noreferrer"
          style={{ overflowWrap: "anywhere" }}
        >
          {event.sourceUri}
        </Anchor>
      ) : (
        event.sourceUri
      )}
    </Field>
    <Field label={t("field.by")}>{event.updatedBy ?? event.createdBy}</Field>
    {event.data != null && (
      <details key={event.id} open={event.type !== "image"}>
        <Text component="summary" fz="xs" c="dimmed" style={{ cursor: "pointer" }}>
          {t("field.data")}
        </Text>
        <Code block fz="xs" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {JSON.stringify(event.data, null, 2)}
        </Code>
      </details>
    )}
    <Button variant="default" size="xs" style={{ alignSelf: "flex-start" }} onClick={onShowHistory}>
      {t("event.showHistory")}
    </Button>
  </Stack>
);
