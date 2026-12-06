import { Badge, Button, Code, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";
import type { EventResponse } from "./api.ts";
import { t } from "./i18n/index.ts";
import { formatDateTime } from "./time.ts";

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
  onShowHistory,
}: {
  event: EventResponse;
  onShowHistory: () => void;
}) => (
  <Stack gap="sm">
    {event.type && (
      <Badge variant="light" style={{ alignSelf: "flex-start" }}>
        {event.type}
      </Badge>
    )}
    <Field label={t("field.eventTime")}>
      {event.eventTime ? formatDateTime(event.eventTime) : null}
    </Field>
    <Field label={t("field.logged")}>{formatDateTime(event.createdAt)}</Field>
    <Field label={t("field.admiraltyRating")}>
      {event.admiraltyReliability || event.admiraltyAccuracy
        ? t("event.admiraltyDetail", {
            code: `${event.admiraltyReliability ?? "–"}${event.admiraltyAccuracy ?? "–"}`,
            reliability: event.admiraltyReliability ?? t("event.notRated"),
            credibility: event.admiraltyAccuracy ?? t("event.notRated"),
          })
        : null}
    </Field>
    <Field label={t("field.tags")}>{event.tags?.join(", ")}</Field>
    <Field label={t("field.hcoeDomains")}>{event.hcoeDomains?.join(", ")}</Field>
    <Field label={t("field.location")}>{event.location}</Field>
    <Field label={t("field.coordinates")}>
      {event.locationPoint ? `${event.locationPoint.lat}, ${event.locationPoint.lng}` : null}
    </Field>
    <Field label={t("field.source")}>{event.sourceUri}</Field>
    <Field label={t("field.by")}>{event.updatedBy ?? event.createdBy}</Field>
    {event.data != null && (
      <div>
        <Text fz="xs" c="dimmed">
          {t("field.data")}
        </Text>
        <Code block fz="xs" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {JSON.stringify(event.data, null, 2)}
        </Code>
      </div>
    )}
    <Button variant="light" size="xs" style={{ alignSelf: "flex-start" }} onClick={onShowHistory}>
      {t("event.showHistory")}
    </Button>
  </Stack>
);
