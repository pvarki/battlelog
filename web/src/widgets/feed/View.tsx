import { ActionIcon, Badge, Box, Center, Loader, Table } from "@mantine/core";
import { IconFilterSearch } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import {
  lazy,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  Suspense,
  useState,
} from "react";
import type { EventResponse } from "../../api.ts";
import { EventImage } from "../../components/EventImage.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { WidgetHeaderAction } from "../../dashboard/WidgetHeaderSlot.tsx";
import { dataValue, matchesEventFilter, queryFor } from "../../event-binding/filter.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { linkedTo } from "../../tak/links.ts";
import { formatAge, formatDateTime, formatShortDateTime } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { TakSelectionPill } from "./TakSelectionPill.tsx";
import {
  columnWidth,
  type FeedColumn,
  type FeedConfig,
  type Field,
  labelFor,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
} from "./widget.ts";

const RESIZE_HIT_WIDTH = 9;

const CELL: Record<Field, (e: EventResponse) => ReactNode> = {
  time: (e) => (
    <span style={{ whiteSpace: "nowrap" }} title={formatDateTime(e.eventTime ?? e.createdAt)}>
      {formatShortDateTime(e.eventTime ?? e.createdAt)}
    </span>
  ),
  header: (e) => e.header,
  type: (e) =>
    e.type ? (
      <Badge variant="light" maw="100%" title={e.type}>
        {e.type}
      </Badge>
    ) : null,
  tags: (e) => e.tags?.join(", "),
  admiralty: (e) => [e.admiraltyReliability, e.admiraltyAccuracy].filter(Boolean).join(""),
  createdBy: (e) => e.createdBy,
  image: (e) => <EventImage event={e} preview="link" />,
};

const cell = (col: FeedColumn, e: EventResponse): ReactNode =>
  col.source === "data" ? dataValue(e.data, col.dataPath) : CELL[col.source](e);

/** When it was logged, which is the order the feed lists events in; the event's own time is on hover. */
const LoggedAgo = ({ event, now }: { event: EventResponse; now: number }) => (
  <span
    style={{ whiteSpace: "nowrap" }}
    title={`Logged ${formatDateTime(event.createdAt)}${event.eventTime ? `, happened ${formatDateTime(event.eventTime)}` : ""}`}
  >
    {formatAge(now - Date.parse(event.createdAt))} ago
  </span>
);

export const FeedTable = ({
  columns,
  events,
  arrived,
  onRowClick,
  onColumnWidthChange,
  relativeTime,
}: {
  columns: FeedColumn[];
  events: EventResponse[];
  /** "12 min ago" since each was logged, instead of the event's clock time: a glance at what's recent. */
  relativeTime?: boolean;
  /** Row ids that came in on the live stream; those rows wash once on arrival. */
  arrived?: ReadonlySet<string>;
  onRowClick?: (event: EventResponse) => void;
  onColumnWidthChange?: (columnId: string, width: number) => void;
}) => {
  const now = useNow(30_000);
  const totalWidth = columns.reduce((sum, col) => sum + columnWidth(col), 0);
  // Until someone resizes a column, widths are shares of the room there is, so a
  // narrow panel never scrolls sideways; after that they're the pixels asked for.
  const fit = columns.every((col) => col.width === undefined);
  const widthOf = (col: FeedColumn) =>
    fit ? `${(columnWidth(col) / totalWidth) * 100}%` : columnWidth(col);
  const startColumnResize = (col: FeedColumn, event: ReactPointerEvent) => {
    if (!onColumnWidthChange) return;

    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = columnWidth(col);
    const onMove = (moveEvent: PointerEvent) => {
      const nextWidth = Math.min(
        MAX_COLUMN_WIDTH,
        Math.max(MIN_COLUMN_WIDTH, startWidth + moveEvent.clientX - startX),
      );
      onColumnWidthChange(col.id, nextWidth);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return events.length === 0 ? (
    <Placeholder
      title="No matching events"
      detail="Nothing in the log matches this feed's filters."
    />
  ) : (
    <Table
      fz="xs"
      striped
      highlightOnHover
      verticalSpacing={4}
      stickyHeader
      style={{ minWidth: "100%", tableLayout: "fixed", width: fit ? "100%" : totalWidth }}
    >
      <colgroup>
        {columns.map((col) => (
          <col key={col.id} style={{ width: widthOf(col) }} />
        ))}
      </colgroup>
      <Table.Thead>
        <Table.Tr>
          {columns.map((col) => (
            <Table.Th key={col.id} style={{ position: "relative" }}>
              {labelFor(col)}
              {onColumnWidthChange && (
                <Box
                  aria-hidden
                  onPointerDown={(event) => startColumnResize(col, event)}
                  style={{
                    position: "absolute",
                    top: 0,
                    right: -Math.floor(RESIZE_HIT_WIDTH / 2),
                    bottom: 0,
                    width: RESIZE_HIT_WIDTH,
                    cursor: "col-resize",
                    zIndex: 1,
                  }}
                />
              )}
              {onColumnWidthChange && (
                <Box
                  aria-hidden
                  style={{
                    position: "absolute",
                    top: 6,
                    right: 0,
                    bottom: 6,
                    width: 1,
                    background: "var(--mantine-color-dark-3)",
                    pointerEvents: "none",
                  }}
                />
              )}
            </Table.Th>
          ))}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {events.map((event) => (
          <Table.Tr
            key={event.eventId}
            className={arrived?.has(event.id) ? "row-arrived" : undefined}
            onClick={onRowClick && (() => onRowClick(event))}
            style={onRowClick && { cursor: "pointer" }}
          >
            {columns.map((col) => {
              const content =
                relativeTime && col.source === "time" ? (
                  <LoggedAgo event={event} now={now} />
                ) : (
                  cell(col, event)
                );
              // A long value wraps over at most two lines, then ends in …; all of it shows on hover.
              return (
                <Table.Td
                  key={col.id}
                  title={
                    typeof content === "string" || typeof content === "number"
                      ? String(content)
                      : undefined
                  }
                >
                  <div
                    style={
                      col.source === "time"
                        ? // A date stays on one line; a too-narrow column ends it in ….
                          { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }
                        : {
                            display: "-webkit-box",
                            WebkitBoxOrient: "vertical",
                            WebkitLineClamp: 2,
                            overflow: "hidden",
                            overflowWrap: "anywhere",
                          }
                    }
                  >
                    {content}
                  </div>
                </Table.Td>
              );
            })}
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
};

const FeedFullscreen = lazy(() => import("./Fullscreen.tsx"));

const dashboardRoute = getRouteApi("/d/$dashboardId");

const FeedView = ({ config, updateConfig }: WidgetViewProps<FeedConfig>) => {
  const [fullscreen, setFullscreen] = useState(false);
  // Mounted once and kept: unmounting on close would skip the exit transition.
  const [everOpened, setEverOpened] = useState(false);
  const { tak } = dashboardRoute.useSearch();
  const followed = config.followTakSelection ? tak : undefined;
  const link = followed ? linkedTo(followed) : undefined;
  const query = { ...queryFor(config), ...link?.query };
  const match = (row: EventResponse) =>
    matchesEventFilter(row, config) && (!link || link.match(row));
  const { events, failed, arrived } = useLiveEvents({ limit: config.rows, query, match });
  const navigate = dashboardRoute.useNavigate();

  if (!events) {
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  }

  // An empty table after a failed load would read as "no events matched".
  if (failed && events.length === 0) {
    return (
      <Placeholder
        title="Couldn't load events"
        detail="New ones will still arrive on the live stream."
      />
    );
  }

  return (
    <Box h="100%">
      <WidgetHeaderAction>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label="Explore events"
          title="Explore events"
          onClick={() => {
            setEverOpened(true);
            setFullscreen(true);
          }}
        >
          <IconFilterSearch size={16} />
        </ActionIcon>
      </WidgetHeaderAction>
      {/* No top padding: the sticky header row would stop below it and let rows show above. */}
      <Box h="100%" px="xs" pb="xs" style={{ overflow: "auto" }}>
        {failed && <StaleNotice />}
        {followed && <TakSelectionPill uid={followed} events={events} />}
        <FeedTable
          columns={config.columns}
          events={events}
          arrived={arrived}
          onRowClick={(e) =>
            navigate({ search: (prev) => ({ ...prev, event: e.eventId }), replace: true })
          }
          onColumnWidthChange={(columnId, width) =>
            updateConfig({
              ...config,
              columns: config.columns.map((col) =>
                col.id === columnId ? { ...col, width: Math.round(width) } : col,
              ),
            })
          }
        />
      </Box>
      {everOpened && (
        <Suspense fallback={null}>
          <FeedFullscreen
            opened={fullscreen}
            config={config}
            followed={followed}
            onClose={() => setFullscreen(false)}
          />
        </Suspense>
      )}
    </Box>
  );
};

export default FeedView;
