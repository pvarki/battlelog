import { ActionIcon, Button, CloseButton, Group, Text, Tooltip } from "@mantine/core";
import { IconArrowsExchange, IconCheck, IconRoute, IconRuler2 } from "@tabler/icons-react";
import type { Bloodhound } from "../bloodhound/useBloodhound.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { CotEvent } from "../cot.ts";
import { formatDistance } from "../geo.ts";
import { formatDegrees, formatMils, fromTrue, type NorthRef } from "../north.ts";
import { sendCot } from "../session.ts";
import {
  addressedTo,
  keptEvent,
  type PositionOf,
  positionOfEnd,
  type RabEnd,
  readingOf,
} from "./rab.ts";
import type { RabTool } from "./useRabLine.ts";

type Props = {
  rab: RabTool;
  positionOf: PositionOf;
  /** A name for the kept item, e.g. "R&B 3". */
  name: string;
  /** Why keeping is unavailable (replay, no callsign), or undefined when it is. */
  keepReason: string | undefined;
  onKeep: (event: CotEvent) => void;
  contacts: RecipientGroup[];
  sendReason: string | undefined;
  hound: Bloodhound;
  selfUid: string;
  isMobile: boolean;
  northRef: NorthRef;
};

const endName = (end: RabEnd | undefined, positionOf: PositionOf) =>
  !end
    ? "—"
    : "at" in end
      ? "Point"
      : positionOfEnd(end, positionOf)
        ? end.name
        : `${end.name} (gone)`;

const Reading = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="tak-rab-number">
    <Text fz="md" fw={600} className="tak-mono">
      {value}
    </Text>
    {sub && (
      <Text fz="xs" className="tak-mono">
        {sub}
      </Text>
    )}
    <Text fz="xs" c="dimmed">
      {label}
    </Text>
  </div>
);

/** ATAK's R&B details as a card beside the line: its ends, the reading both ways, keep and send. */
export const RabCard = ({
  rab,
  positionOf,
  name,
  keepReason,
  onKeep,
  contacts,
  sendReason,
  hound,
  selfUid,
  isMobile,
  northRef,
}: Props) => {
  const { from, to, line } = rab;
  const start = from && positionOfEnd(from, positionOf);
  const end = to && positionOfEnd(to, positionOf);
  const reading = start && end ? readingOf(start, end) : undefined;
  const event = () => (line ? keptEvent(line, positionOf, name, northRef) : undefined);
  const tap = isMobile ? "Tap" : "Click";
  // Bloodhound runs from me, as ATAK's does: only a line that starts at me can hand over.
  const houndTo = from && "uid" in from && from.uid === selfUid ? to : undefined;

  return (
    <section className="tak-map-prompt tak-rab-card" aria-label="R&B line">
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap">
          <IconRuler2 size={14} color="var(--mantine-color-warning-5)" />
          <Text fz="sm" fw={600}>
            R&amp;B line
          </Text>
        </Group>
        <CloseButton size="sm" title="Close R&B line" onClick={rab.close} />
      </Group>
      {!line ? (
        <Text fz="xs" c="dimmed" role="status">
          {from
            ? `${tap} the end · an item or me to follow it · Esc`
            : `${tap} the start · an item or me to follow it · Esc`}
        </Text>
      ) : (
        <>
          <Group gap="xs" wrap="nowrap" className="tak-rab-ends">
            <div className="tak-rab-end">
              <Text fz="xs" c="dimmed">
                From
              </Text>
              <Text fz="sm" truncate>
                {endName(from, positionOf)}
              </Text>
            </div>
            <Tooltip label="Swap ends: the back bearing" withArrow>
              <ActionIcon variant="subtle" color="gray" aria-label="Swap ends" onClick={rab.swap}>
                <IconArrowsExchange size={16} />
              </ActionIcon>
            </Tooltip>
            <div className="tak-rab-end">
              <Text fz="xs" c="dimmed">
                To
              </Text>
              <Text fz="sm" truncate>
                {endName(to, positionOf)}
              </Text>
            </div>
          </Group>
          {reading && start && end && (
            <div className="tak-rab-numbers">
              <Reading
                label="Bearing"
                value={formatDegrees(reading.bearing, northRef, start)}
                sub={`${formatMils(fromTrue(reading.bearing, northRef, start))} mils`}
              />
              <Reading label="Range" value={formatDistance(reading.range)} />
              <Reading
                label="Back"
                value={formatDegrees(reading.back, northRef, end)}
                sub={`${formatMils(fromTrue(reading.back, northRef, end))} mils`}
              />
            </div>
          )}
          <Group gap={6} wrap="wrap">
            <Tooltip label={keepReason} disabled={!keepReason} withArrow>
              <Button
                size="xs"
                variant="default"
                leftSection={<IconCheck size={14} />}
                disabled={!!keepReason || !reading}
                onClick={() => {
                  const kept = event();
                  if (!kept) return;
                  onKeep(kept);
                  rab.close();
                }}
              >
                Keep
              </Button>
            </Tooltip>
            <SendTo
              what={name}
              contacts={contacts}
              disabledReason={
                sendReason ?? (reading ? undefined : "An end is no longer on the map")
              }
              onSend={(callsigns) => {
                const sent = event();
                if (!sent || !sendCot(addressedTo(sent, callsigns), { local: false }))
                  throw new Error("Not connected to TAK");
              }}
            />
            {houndTo && (
              <Button
                size="xs"
                variant="default"
                leftSection={<IconRoute size={14} />}
                onClick={() =>
                  "uid" in houndTo ? hound.houndItem(houndTo.uid) : hound.houndPoint(houndTo.at)
                }
              >
                Bloodhound
              </Button>
            )}
          </Group>
        </>
      )}
    </section>
  );
};
