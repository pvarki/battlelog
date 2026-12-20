import {
  ActionIcon,
  Box,
  Button,
  Group,
  Menu,
  ScrollArea,
  Stack,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconEye,
  IconLasso,
  IconSearch,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { type Components, Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { useNow } from "../../use-now.ts";
import type { Position, TakItem } from "../cot.ts";
import { download } from "../download.ts";
import type { EventLayer } from "../event-layers/layers.ts";
import { teamColor } from "../items.ts";
import { useMapView } from "../map/camera.ts";
import { type Eye, eyeOf, GROUP_LABEL, groupTree, isItemHidden, toggleEye } from "../overlays.ts";
import { PanelActions, PanelFooter, PanelMenu, ViewOption } from "../panel.tsx";
import { kmlBlob } from "../plans/overlay-files.ts";
import type { MapSettings } from "../settings.ts";
import { FilterPills, SortAndFilter, useItemListSettings } from "./FilterControls.tsx";
import { HashtagsSection } from "./HashtagsSection.tsx";
import { filterSources, filterTags, inBounds, matchesFilters } from "./item-filters.ts";
import { ItemRow } from "./ItemRow.tsx";
import {
  ancestorKeys,
  groupKeys,
  isGroupOpen,
  listRows,
  matchesQuery,
  type Row,
} from "./items-list.ts";
import { EyeIcon, MapOverlaysSection } from "./MapOverlaysSection.tsx";

type Props = {
  items: TakItem[];
  selectedUid: string | undefined;
  onPick: (item: TakItem) => void;
  /** Items picked together with Shift-click, to move or delete as a group. */
  grouped?: ReadonlySet<string>;
  onToggleGrouped?: (item: TakItem) => void;
  settings: MapSettings;
  eventLayers: EventLayer[];
  /** This client's TAK uid, for the Self authored filter. */
  selfUid: string | undefined;
  lassoing: boolean;
  /** Starts the lasso, to act on many items at once; none while a tool is busy. */
  onToggleLasso?: () => void;
  map: MapLibreMap | undefined;
  /** Distances are measured from here when known, else from the map centre. */
  ownPosition: Position | undefined;
  /** Item uids per Data Sync feed, for the Source filter. */
  feeds: ReadonlyMap<string, ReadonlySet<string>>;
  /** Makes these items the selection, replacing what was picked. */
  onSelectItems?: (uids: string[]) => void;
};

const LIST_COMPONENTS: Components<Row, ReactNode> = { Footer: ({ context }) => context };

const EYE_TITLE: Record<Eye, string> = {
  on: "Shown on the map",
  partial: "Partly shown on the map",
  off: "Not on the map",
};

/** ATAK's Overlay Manager: every item in its overlay groups, with an eye per group, and the map's own overlays. */
export const ItemsDrawer = ({
  items,
  selectedUid,
  onPick,
  grouped,
  onToggleGrouped,
  settings,
  eventLayers,
  selfUid,
  lassoing,
  onToggleLasso,
  map,
  ownPosition,
  feeds,
  onSelectItems,
}: Props) => {
  const [query, setQuery] = useState("");
  const { filters, setFilters, sort, setSort } = useItemListSettings();
  /** Groups the user opened or closed; the rest follow the BIG_GROUP rule. */
  const [groupOpen, setGroupOpen] = useStoredSetting<Record<string, boolean>>({
    key: "battleops.tak.items.groupsOpen",
    defaultValue: {},
  });
  const [compact, setCompact] = useStoredSetting({
    key: "battleops.tak.items.compact",
    defaultValue: false,
  });
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  /** The keyboard cursor, by row key so new rows can't shift it onto another item. */
  const [activeKey, setActiveKey] = useState<string>();
  const list = useRef<VirtuosoHandle>(null);
  const now = useNow(10_000);
  const view = useMapView(map);
  const from = ownPosition ?? view?.centre;
  const searching = query.trim() !== "";
  const { hidden, setHidden } = settings;
  const listed = items.filter(
    (i) =>
      matchesQuery(i, query) &&
      matchesFilters(i, filters, { now, view: view?.bounds, feeds, selfUid }),
  );
  const rows = listRows(listed, {
    sort,
    from,
    hidden,
    isOpen: (group) => isGroupOpen(group, groupOpen, searching),
  });
  const shown = listed.filter((i) => !isItemHidden(i, hidden));
  const bounds = view?.bounds;
  const inViewCount = bounds ? listed.filter((i) => inBounds(i, bounds)).length : undefined;
  const groupKeyList = [...new Set([...Object.keys(GROUP_LABEL), ...groupKeys(groupTree(items))])];
  const onEye = (key: string) => setHidden(toggleEye(hidden, key, groupKeyList));
  const sources = filterSources(items, feeds);
  const tags = filterTags(items);
  const active = activeKey === undefined ? -1 : rows.findIndex((r) => r.key === activeKey);

  const setOpen = (key: string, open: boolean) =>
    setGroupOpen((current) => ({ ...current, [key]: open }));
  const setAllOpen = (open: boolean) =>
    setGroupOpen((current) => ({
      ...current,
      ...Object.fromEntries(groupKeys(groupTree(listed)).map((key) => [key, open])),
    }));

  // An item picked elsewhere (map, search, a link) opens its groups here and scrolls into view, once per pick.
  const pickedHere = useRef<string>(undefined);
  const scrollPending = useRef<string>(undefined);
  const selectedPresent = items.some((i) => i.uid === selectedUid);
  // A new pick, or its item arriving, opens groups; not every picture update.
  useEffect(() => {
    if (selectedUid === pickedHere.current) return;
    scrollPending.current = selectedUid;
    const item = selectedUid && items.find((i) => i.uid === selectedUid);
    if (!item || sort !== "name") return;
    const closed = ancestorKeys(item).filter((k) => !groupOpen[k]);
    if (closed.length)
      setGroupOpen((current) => ({
        ...current,
        ...Object.fromEntries(closed.map((key) => [key, true])),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- groups and sort are read only for this pick
  }, [selectedUid, selectedPresent]);
  const selectedIndex = rows.findIndex((r) => r.kind === "item" && r.item.uid === selectedUid);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list mounts with the viewport, so a pick made before then scrolls once it can
  useEffect(() => {
    if (scrollPending.current === undefined || selectedIndex < 0 || !list.current) return;
    scrollPending.current = undefined;
    list.current.scrollIntoView({ index: selectedIndex, align: "center" });
  }, [selectedIndex, viewport]);

  const pickRow = (row: Row, event?: { shiftKey: boolean }) => {
    if (row.kind === "group") return setOpen(row.group.key, !row.open);
    pickedHere.current = row.item.uid;
    (event?.shiftKey && onToggleGrouped ? onToggleGrouped : onPick)(row.item);
  };

  const moveActive = (to: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, to));
    setActiveKey(rows[next]?.key);
    list.current?.scrollIntoView({ index: next });
  };

  const onListKey = (e: KeyboardEvent) => {
    // A focused eye button keeps its own keys.
    if (e.target !== e.currentTarget) return;
    const row = rows[active];
    if (e.key === "ArrowDown") moveActive(active + 1);
    else if (e.key === "ArrowUp") moveActive(active < 0 ? 0 : active - 1);
    else if (e.key === "Home") moveActive(0);
    else if (e.key === "End") moveActive(rows.length - 1);
    else if (e.key === "Enter" && row) pickRow(row, e);
    else if (e.key === "ArrowLeft" && row?.kind === "group" && row.open)
      setOpen(row.group.key, false);
    else if (e.key === "ArrowRight" && row?.kind === "group" && !row.open)
      setOpen(row.group.key, true);
    else return;
    e.preventDefault();
  };

  const itemRow = (item: TakItem, onRowPick: (e: { shiftKey: boolean }) => void) => (
    <ItemRow
      item={item}
      now={now}
      from={from}
      compact={compact}
      selected={item.uid === selectedUid || !!grouped?.has(item.uid)}
      onPick={onRowPick}
    />
  );

  const renderRow = (row: Row) => {
    if (row.kind === "item") return itemRow(row.item, (e) => pickRow(row, e));
    const { group, open } = row;
    const eye = eyeOf(group.key, hidden);
    return (
      <div className="tak-group-header">
        <UnstyledButton
          className="tak-group-toggle"
          aria-expanded={open}
          disabled={searching}
          tabIndex={-1}
          onClick={() => setOpen(group.key, !open)}
        >
          {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          {group.key.startsWith("markers/team/") && (
            <span className="tak-swatch" style={{ background: teamColor(group.label) }} />
          )}
          {group.label} <span className="tak-group-count">{group.count}</span>
        </UnstyledButton>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          className="tak-om-eye"
          data-eye={eye}
          aria-label={`Show ${group.label} on the map`}
          aria-pressed={eye === "partial" ? "mixed" : eye === "on"}
          title={EYE_TITLE[eye]}
          onClick={() => onEye(group.key)}
        >
          <EyeIcon eye={eye} />
        </ActionIcon>
      </div>
    );
  };

  const treeShown = sort === "name" && !searching;
  const overlaysSection = !searching && (
    <>
      <HashtagsSection
        items={items}
        hidden={hidden}
        setHidden={setHidden}
        open={groupOpen.hashtags ?? false}
        onOpen={(open) => setOpen("hashtags", open)}
        renderItem={(item) =>
          itemRow(item, (e) => (e.shiftKey && onToggleGrouped ? onToggleGrouped : onPick)(item))
        }
        onSelect={onSelectItems}
        onTagOnMap={lassoing ? undefined : onToggleLasso}
      />
      <MapOverlaysSection
        settings={settings}
        eventLayers={eventLayers}
        open={groupOpen["map-overlays"] ?? false}
        onOpen={(open) => setOpen("map-overlays", open)}
        eventsOpen={groupOpen["battleops-events"] ?? false}
        onEventsOpen={(open) => setOpen("battleops-events", open)}
      />
    </>
  );

  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconDownload size={14} />}
            disabled={shown.length === 0}
            title="The items listed, without hidden groups"
            onClick={() => download(kmlBlob("TAK overlays", shown), "tak-overlays.kml")}
          >
            Export {shown.length} as KML
          </Menu.Item>
          <Menu.Divider />
          <ViewOption checked={compact} onChange={setCompact}>
            Compact rows
          </ViewOption>
          <Menu.Divider />
          <Menu.Item
            leftSection={<IconChevronDown size={14} />}
            disabled={!treeShown}
            onClick={() => setAllOpen(true)}
          >
            Expand all groups
          </Menu.Item>
          <Menu.Item
            leftSection={<IconChevronRight size={14} />}
            disabled={!treeShown}
            onClick={() => setAllOpen(false)}
          >
            Collapse all groups
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      <TextInput
        size="xs"
        placeholder="Search items, #hashtags, callsigns"
        aria-label="Search items"
        leftSection={<IconSearch size={14} />}
        rightSectionPointerEvents="all"
        rightSection={
          <SortAndFilter
            filters={filters}
            setFilters={setFilters}
            sort={sort}
            setSort={setSort}
            sources={sources}
            tags={tags}
          />
        }
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || rows.length === 0) return;
          e.preventDefault();
          viewport?.closest<HTMLElement>("[data-items-list]")?.focus();
          moveActive(0);
        }}
      />
      <FilterPills
        filters={filters}
        setFilters={setFilters}
        sort={sort}
        setSort={setSort}
        sources={sources}
        tags={tags}
        fromOwnPosition={!!ownPosition}
        searching={searching}
        listedCount={listed.length}
        totalCount={items.length}
      />
      <Box
        data-items-list
        tabIndex={0}
        role="listbox"
        aria-label="Items"
        aria-activedescendant={active < 0 ? undefined : `tak-item-row-${active}`}
        onKeyDown={onListKey}
        onBlur={(e) => e.target === e.currentTarget && setActiveKey(undefined)}
        style={{ flex: 1, minHeight: 0, display: "flex", outline: "none" }}
      >
        <ScrollArea style={{ flex: 1 }} offsetScrollbars="present" viewportRef={setViewport}>
          {rows.length === 0 ? (
            <Box py="md">
              {items.length === 0 ? (
                <Placeholder
                  title="Nothing on the TAK picture yet"
                  detail="Items appear here as TAK users report in and markers are placed."
                />
              ) : (
                <Placeholder
                  title="No items match"
                  detail={
                    filters.inView
                      ? "Nothing listed is inside the map view: move the map or turn off In view."
                      : "Change or clear the search and filters."
                  }
                />
              )}
              {overlaysSection}
            </Box>
          ) : (
            viewport && (
              <Virtuoso
                ref={list}
                customScrollParent={viewport}
                context={overlaysSection}
                components={LIST_COMPONENTS}
                data={rows}
                computeItemKey={(_, row) => row.key}
                itemContent={(index, row) => (
                  <div
                    id={`tak-item-row-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={row.kind === "item" && row.item.uid === selectedUid}
                    className="tak-group"
                    data-hidden={row.dimmed || undefined}
                    data-active={index === active || undefined}
                    data-depth={row.depth || undefined}
                    style={{ paddingLeft: row.depth * 14, "--depth": row.depth } as CSSProperties}
                  >
                    {renderRow(row)}
                  </div>
                )}
              />
            )
          )}
        </ScrollArea>
      </Box>
      <PanelFooter>
        <Group gap="xs" wrap="nowrap" w="100%">
          <Button
            size="xs"
            variant="default"
            leftSection={<IconEye size={14} />}
            disabled={hidden.size === 0}
            title="Turn every group's eye back on"
            onClick={() => setHidden(new Set())}
          >
            Show all
          </Button>
          <Button
            size="xs"
            variant={lassoing ? "light" : "default"}
            leftSection={<IconLasso size={14} />}
            disabled={!onToggleLasso}
            aria-pressed={lassoing}
            title="Lasso items on the map to act on them together"
            onClick={onToggleLasso}
          >
            {lassoing ? "Selecting…" : "Select…"}
          </Button>
          <span className="tak-om-count">
            {listed.length} items
            {inViewCount !== undefined && ` · ${inViewCount} in view`}
          </span>
        </Group>
      </PanelFooter>
    </Stack>
  );
};
