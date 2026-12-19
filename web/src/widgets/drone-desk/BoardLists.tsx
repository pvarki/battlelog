import { Badge, Box, Group, Paper, SimpleGrid, Text, UnstyledButton } from "@mantine/core";
import { Fragment, type ReactNode } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { Kind, Opened } from "./board/facts.ts";
import type { Board, Group as RowGroup, Part, Row, Tone } from "./board/types.ts";
import { ENDED_HEADING, LIST_TITLES, liveCount, PAGE_TITLES, waitingCount } from "./board/words.ts";

/** Wire text has no break points of its own: it wraps wherever it must, and nothing is cut. */
export const WRAP = { overflowWrap: "anywhere" } as const;

/** The colour of a part's text: plain keeps the default text colour. */
const PART_COLOR: Record<Tone, string | undefined> = {
  plain: undefined,
  dimmed: "dimmed",
  warning: "warning",
  success: "success",
};

/** The colour of a flag's badge: the model sets only `warning` and `dimmed` today. */
const FLAG_COLOR: Record<Tone, string> = {
  plain: "gray",
  dimmed: "gray",
  warning: "warning",
  success: "success",
};

/** A row's flag, drawn as a badge in the colour of its tone. */
const RowFlag = ({ flag }: { flag: Part }) => (
  <Badge
    size="xs"
    variant="outline"
    color={FLAG_COLOR[flag.tone]}
    tt="none"
    h="auto"
    maw="100%"
    styles={{ label: { whiteSpace: "normal", overflowWrap: "anywhere", maxHeight: "none" } }}
  >
    {flag.text}
  </Badge>
);

/** A row's second line: its parts, joined by a dimmed comma, each in the colour of its tone. */
const RowParts = ({ parts }: { parts: Part[] }) => (
  <Text fz="xs" style={WRAP}>
    {parts.map((part, i) => (
      <Fragment key={i}>
        {i > 0 && (
          <Text span inherit c="dimmed">
            {", "}
          </Text>
        )}
        <Text span inherit c={PART_COLOR[part.tone]}>
          {part.text}
        </Text>
      </Fragment>
    ))}
  </Text>
);

const RowContent = ({ row }: { row: Row }) => (
  <>
    <Group gap={6} align="baseline">
      <Text fz="sm" fw={500} style={WRAP}>
        {row.title}
      </Text>
      {row.flag && <RowFlag flag={row.flag} />}
    </Group>
    {row.parts.length > 0 && <RowParts parts={row.parts} />}
  </>
);

/** The content of a row as one button that opens it: it fills the row's width and keeps the text on the left. */
export const OpenRow = ({
  rowKey,
  onOpen,
  children,
}: {
  rowKey: string;
  onOpen: (key: string) => void;
  children: ReactNode;
}) => (
  <UnstyledButton
    display="block"
    w="100%"
    ta="left"
    aria-haspopup="dialog"
    onClick={() => onOpen(rowKey)}
  >
    {children}
  </UnstyledButton>
);

const RowItem = ({
  row,
  first,
  onOpen,
}: {
  row: Row;
  first: boolean;
  onOpen?: (key: string) => void;
}) => (
  <Box
    component="li"
    py={6}
    style={first ? undefined : { borderTop: "1px solid var(--mantine-color-default-border)" }}
  >
    {onOpen ? (
      <OpenRow rowKey={row.key} onOpen={onOpen}>
        <RowContent row={row} />
      </OpenRow>
    ) : (
      <RowContent row={row} />
    )}
  </Box>
);

const Rows = ({ rows, onOpen }: { rows: Row[]; onOpen?: (key: string) => void }) => (
  <Box component="ul" m={0} p={0} style={{ listStyle: "none" }}>
    {rows.map((row, i) => (
      <RowItem key={row.key} row={row} first={i === 0} onOpen={onOpen} />
    ))}
  </Box>
);

/** A line over a list inside a panel. Not a section: the panel's title is. */
const Heading = ({ children }: { children: string }) => (
  <Text fz="xs" c="dimmed" mt="xs" style={WRAP}>
    {children}
  </Text>
);

const Empty = ({ children }: { children: string }) => (
  <Text fz="xs" c="dimmed" py={6} style={WRAP}>
    {children}
  </Text>
);

/** A list under its heading: its rows, or its empty text. */
const Rowed = ({
  heading,
  rows,
  empty,
  onOpen,
}: {
  heading: string;
  rows: Row[];
  empty: string;
  onOpen?: (key: string) => void;
}) => (
  <>
    <Heading>{heading}</Heading>
    {rows.length > 0 ? <Rows rows={rows} onOpen={onOpen} /> : <Empty>{empty}</Empty>}
  </>
);

const Panel = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) => (
  <Paper withBorder radius="md" p="sm" miw={0}>
    <section aria-label={title}>
      {/* SectionHeading brings a 10 px top margin: drop it, so the title starts as far under the border as text from the left one. */}
      <Group gap="xs" align="baseline" style={{ marginTop: -10 }}>
        <SectionHeading>{title}</SectionHeading>
        {count !== undefined && (
          <Text fz="xs" c="dimmed">
            {count}
          </Text>
        )}
      </Group>
      {children}
    </section>
  </Paper>
);

/** What a corridor list and a quota list share: the running rows, then the ended ones under their heading. */
const Cards = ({
  cards,
  onOpen,
}: {
  cards: NonNullable<Board["corridors"]>;
  onOpen?: (key: string) => void;
}) => {
  if (cards.running.length === 0 && cards.ended.length === 0) {
    return <Empty>{cards.empty}</Empty>;
  }
  return (
    <>
      {cards.running.length > 0 && <Rows rows={cards.running} onOpen={onOpen} />}
      {cards.ended.length > 0 && (
        <>
          <Heading>{ENDED_HEADING}</Heading>
          <Rows rows={cards.ended} onOpen={onOpen} />
        </>
      )}
    </>
  );
};

/** What a list is drawn as: its heading, when it has one, and its rows. */
type Listed = { heading?: string; rows: Row[] };

/** A group without a heading, after the first, goes on the list above it; the first and every headed group start one. */
const listsOf = (groups: RowGroup[]): Listed[] => {
  const lists: Listed[] = [];
  for (const { heading, rows } of groups) {
    const last = lists.at(-1);
    if (heading === undefined && last) last.rows.push(...rows);
    else lists.push({ heading, rows: [...rows] });
  }
  return lists;
};

const liveOf = (live: number): string | undefined => (live > 0 ? liveCount(live) : undefined);

/** What a row of `kind` calls to open: the caller's handler, given the kind and the row's key. None without a handler. */
const opening = (
  onOpen: ((opened: Opened) => void) | undefined,
  kind: Kind,
): ((key: string) => void) | undefined =>
  onOpen === undefined ? undefined : (uid) => onOpen({ kind, uid });

/**
 * The board's lists as panels. It draws the model and decides nothing, except that a feed that was not read has no
 * panels: `fires` is true when the fires feed was read (Requests), `drone` when the drone feed was (the others).
 * With `onOpen` each row of the Missions, Corridors and Quotas panels is one button that calls it with the row's kind
 * and key; a request row is not one.
 */
export const BoardLists = ({
  board,
  fires,
  drone,
  onOpen,
}: {
  board: Board;
  fires: boolean;
  drone: boolean;
  onOpen?: (opened: Opened) => void;
}) => {
  if (!fires && !drone) return null;
  const { requests, missions, corridors, quotas } = board;
  const lists = listsOf(requests.groups.filter((group) => group.rows.length > 0));
  // The container query reads the grid's own box, so the widget's width decides the columns, not the viewport's.
  return (
    <SimpleGrid type="container" cols={{ base: 1, "560px": 2 }} spacing="sm">
      {fires && (
        <Panel
          title={PAGE_TITLES.requests}
          count={requests.waiting > 0 ? waitingCount(requests.waiting) : undefined}
        >
          {lists.length === 0 ? (
            <Empty>{requests.empty}</Empty>
          ) : (
            lists.map((list, i) => (
              <Fragment key={i}>
                {list.heading !== undefined && <Heading>{list.heading}</Heading>}
                <Rows rows={list.rows} />
              </Fragment>
            ))
          )}
        </Panel>
      )}
      {drone && (
        <Panel title={PAGE_TITLES.missions}>
          <Text fz="xs" c="dimmed" style={WRAP}>
            {missions.numbers}
          </Text>
          <Rowed
            heading={LIST_TITLES.active}
            rows={missions.active}
            empty={missions.emptyActive}
            onOpen={opening(onOpen, "mission")}
          />
          <Rowed
            heading={LIST_TITLES.finished}
            rows={missions.finished}
            empty={missions.emptyFinished}
            onOpen={opening(onOpen, "mission")}
          />
        </Panel>
      )}
      {drone && corridors && (
        <Panel title={PAGE_TITLES.corridors} count={liveOf(corridors.live)}>
          <Cards cards={corridors} onOpen={opening(onOpen, "corridor")} />
        </Panel>
      )}
      {drone && quotas && (
        <Panel title={PAGE_TITLES.quotas} count={liveOf(quotas.live)}>
          <Cards cards={quotas} onOpen={opening(onOpen, "quota")} />
        </Panel>
      )}
    </SimpleGrid>
  );
};
