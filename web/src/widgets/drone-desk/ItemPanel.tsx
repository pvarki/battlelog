import { Box, Divider, Drawer, Group, Loader, Stack, Text, Timeline } from "@mantine/core";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import type { ItemFacts } from "./board/facts.ts";
import { type HistoryLine, linesOf } from "./board/history.ts";
import type { DeskSetup } from "./board/setup.ts";
import type { History } from "./board/use-history.ts";
import { HISTORY_HEADING, HISTORY_TEXTS, versionCount } from "./board/words.ts";
import { WRAP } from "./BoardLists.tsx";

/** The facts as a list of label and value, two columns: the label dimmed in one fixed width, the value wrapping wherever it must. */
const Facts = ({ facts }: { facts: ItemFacts["facts"] }) => (
  <Box
    component="dl"
    m={0}
    style={{
      display: "grid",
      gridTemplateColumns: "6.5rem minmax(0, 1fr)",
      columnGap: "var(--mantine-spacing-lg)",
      rowGap: "var(--mantine-spacing-xs)",
    }}
  >
    {facts.map(({ label, text }) => (
      <Box key={label} display="contents">
        <Text component="dt" fz="sm" c="dimmed">
          {label}
        </Text>
        <Text component="dd" fz="sm" m={0} style={WRAP}>
          {text}
        </Text>
      </Box>
    ))}
  </Box>
);

/** What stands under the heading: the lines, or what says why there are none. */
const Lines = ({ lines, history }: { lines: HistoryLine[]; history: History }) => {
  switch (history.state) {
    case "idle":
      return null;
    case "reading":
      return (
        <Group gap="xs">
          <Loader size="xs" />
          <Text c="dimmed" fz="xs">
            {HISTORY_TEXTS.reading}
          </Text>
        </Group>
      );
    case "failed":
      return <StaleNotice>{HISTORY_TEXTS.failed}</StaleNotice>;
    case "loaded":
      return lines.length === 0 ? (
        <Text c="dimmed" fz="xs" style={WRAP}>
          {HISTORY_TEXTS.empty}
        </Text>
      ) : (
        <Timeline color="gray" active={lines.length - 1} bulletSize={12} lineWidth={2}>
          {lines.map(({ key, text }) => (
            <Timeline.Item
              key={key}
              title={
                <Text fw={400} fz="sm" style={WRAP}>
                  {text}
                </Text>
              }
            />
          ))}
        </Timeline>
      );
  }
};

/**
 * Everything in the panel under its title: the item's lead line when it has one, its facts when it has any, and its
 * history from TAK, which shows its reading, its failure or its lines in place. The divider stands between what the
 * item says and its history, so it is left out when the item says nothing. Every string is drawn as plain text, wire
 * text included. `setup` names the units of a history line and `now` is epoch milliseconds.
 */
export const ItemPanelBody = ({
  facts,
  history,
  setup,
  now,
}: {
  facts: ItemFacts;
  history: History;
  setup: DeskSetup;
  now: number;
}) => {
  const lines = history.state === "loaded" ? linesOf(facts.kind, history.copies, setup, now) : [];
  const hasFacts = facts.facts.length > 0;
  return (
    <Stack gap="xs">
      {facts.lead !== undefined && (
        <Text c="dimmed" fz="sm" style={WRAP}>
          {facts.lead}
        </Text>
      )}
      {hasFacts && <Facts facts={facts.facts} />}
      {(facts.lead !== undefined || hasFacts) && <Divider my="xs" />}
      <Group gap="xs" align="baseline">
        <SectionHeading>{HISTORY_HEADING}</SectionHeading>
        {lines.length > 0 && (
          <Text fz="xs" c="dimmed">
            {versionCount(lines.length)}
          </Text>
        )}
      </Group>
      <Lines lines={lines} history={history} />
    </Stack>
  );
};

/**
 * An item's facts and history in a drawer at the right edge of the page; it is open while there are facts. The title
 * is the item's own, the strongest line of the panel: a mission's name and its target, a corridor's name, a quota's
 * holder and team.
 */
export const ItemPanel = ({
  facts,
  history,
  setup,
  now,
  onClose,
}: {
  facts: ItemFacts | undefined;
  history: History;
  setup: DeskSetup;
  now: number;
  onClose: () => void;
}) => (
  <Drawer
    opened={facts !== undefined}
    onClose={onClose}
    position="right"
    size="md"
    title={
      facts && (
        <Text span fw={600} fz="md">
          {facts.title}
        </Text>
      )
    }
    styles={{ title: WRAP }}
  >
    {facts && <ItemPanelBody facts={facts} history={history} setup={setup} now={now} />}
  </Drawer>
);
