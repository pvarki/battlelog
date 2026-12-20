import {
  ActionIcon,
  Button,
  Chip,
  Group,
  Pill,
  Popover,
  ScrollArea,
  SegmentedControl,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { IconAdjustmentsHorizontal, IconCheck } from "@tabler/icons-react";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { STATUS_LABEL } from "../items.ts";
import {
  activeFilters,
  type Affiliation,
  type Domain,
  type ItemFilters,
  type ItemSort,
  NO_FILTERS,
} from "./item-filters.ts";

type Option<T extends string> = { value: T; label: string };

const SORT_OPTIONS: Option<ItemSort>[] = [
  { value: "name", label: "Name" },
  { value: "distance", label: "Distance" },
  { value: "newest", label: "Newest" },
  { value: "type", label: "Type" },
];

const AFFILIATION_OPTIONS: Option<Affiliation>[] = [
  { value: "friendly", label: "Friendly" },
  { value: "hostile", label: "Hostile" },
  { value: "neutral", label: "Neutral" },
  { value: "unknown", label: "Unknown" },
];
const DOMAIN_OPTIONS: Option<Domain>[] = [
  { value: "ground", label: "Ground" },
  { value: "air", label: "Air" },
  { value: "sea", label: "Sea" },
  { value: "space", label: "Space" },
  { value: "subsurface", label: "Subsurface" },
];
const UPDATED_OPTIONS = [
  { value: "", label: "Any" },
  { value: "60", label: "1 h" },
  { value: "360", label: "6 h" },
  { value: "1440", label: "24 h" },
];
const HIDE_STALE: ItemFilters["statuses"] = ["online"];
const hidesStale = (f: ItemFilters) => f.statuses.length === 1 && f.statuses[0] === "online";

/** The Items list's filters and sort, kept across visits. */
export const useItemListSettings = () => {
  const [storedFilters, setStoredFilters] = useStoredSetting<ItemFilters>({
    key: "battleops.tak.items.filters",
    defaultValue: NO_FILTERS,
  });
  const filters = { ...NO_FILTERS, ...storedFilters };
  const setFilters = (update: Partial<ItemFilters>) =>
    setStoredFilters((current) => ({ ...NO_FILTERS, ...current, ...update }));
  const [sort, setSort] = useStoredSetting<ItemSort>({
    key: "battleops.tak.items.sort",
    defaultValue: "name",
  });
  return { filters, setFilters, sort, setSort };
};

const FilterChips = <T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option<T>[];
  value: T[];
  onChange: (value: T[]) => void;
}) => (
  <Stack gap={4}>
    <SectionHeading>{label}</SectionHeading>
    <Chip.Group multiple value={value} onChange={(v) => onChange(v as T[])}>
      <Group gap={4}>
        {options.map((o) => (
          <Chip key={o.value} value={o.value} size="xs">
            {o.label}
          </Chip>
        ))}
      </Group>
    </Chip.Group>
  </Stack>
);

export const LabelledSwitch = ({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <Switch
    size="sm"
    labelPosition="left"
    label={label}
    description={detail}
    checked={checked}
    onChange={(e) => onChange(e.currentTarget.checked)}
    classNames={{ body: "tak-om-switch" }}
  />
);

/** ATAK's sort and filter slicer, in words, opened from the control in the search field. */
export const SortAndFilter = ({
  filters,
  setFilters,
  sort,
  setSort,
  sources,
  tags,
}: {
  filters: ItemFilters;
  setFilters: (update: Partial<ItemFilters>) => void;
  sort: ItemSort;
  setSort: (sort: ItemSort) => void;
  sources: Option<string>[];
  tags: Option<string>[];
}) => {
  const [opened, setOpened] = useState(false);
  // A chosen tag no item carries any more stays listed, so it can be turned off.
  const tagOptions = [
    ...tags,
    ...filters.tags
      .filter((t) => !tags.some((o) => o.value === t))
      .map((t) => ({ value: t, label: t })),
  ];
  const count = activeFilters(filters) + (sort === "name" ? 0 : 1);
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      width={320}
      shadow="md"
      withinPortal
      trapFocus
    >
      <Popover.Target>
        <ActionIcon
          variant={count > 0 ? "light" : "subtle"}
          color={count > 0 ? "accent" : "gray"}
          size="sm"
          aria-label={count > 0 ? `Sort and filter, ${count} on` : "Sort and filter"}
          title="Sort and filter"
          onClick={() => setOpened((o) => !o)}
        >
          <IconAdjustmentsHorizontal size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown aria-label="Sort and filter">
        <ScrollArea.Autosize mah="70vh" type="auto">
          <Stack gap="sm">
            <Stack gap={4}>
              <SectionHeading>Sort by</SectionHeading>
              <SegmentedControl
                size="xs"
                fullWidth
                data={SORT_OPTIONS}
                value={sort}
                onChange={(v) => setSort(v as ItemSort)}
              />
            </Stack>
            <FilterChips
              label="Affiliation"
              options={AFFILIATION_OPTIONS}
              value={filters.affiliations}
              onChange={(affiliations) => setFilters({ affiliations })}
            />
            <FilterChips
              label="Domain"
              options={DOMAIN_OPTIONS}
              value={filters.domains}
              onChange={(domains) => setFilters({ domains })}
            />
            <Stack gap={4}>
              <SectionHeading>Age</SectionHeading>
              <SegmentedControl
                size="xs"
                fullWidth
                data={UPDATED_OPTIONS}
                value={filters.updatedWithin === null ? "" : String(filters.updatedWithin)}
                onChange={(v) => setFilters({ updatedWithin: v ? Number(v) : null })}
              />
            </Stack>
            <LabelledSwitch
              label="Self authored"
              detail="Only what I created"
              checked={filters.selfAuthored}
              onChange={(selfAuthored) => setFilters({ selfAuthored })}
            />
            <LabelledSwitch
              label="In view"
              detail="Only what is inside the map view"
              checked={filters.inView}
              onChange={(inView) => setFilters({ inView })}
            />
            <LabelledSwitch
              label="Hide stale items"
              checked={hidesStale(filters)}
              onChange={(hide) => setFilters({ statuses: hide ? HIDE_STALE : [] })}
            />
            {sources.length > 0 && (
              <FilterChips
                label="Source"
                options={sources}
                value={filters.sources}
                onChange={(chosen) => setFilters({ sources: chosen })}
              />
            )}
            {tagOptions.length > 0 && (
              <ScrollArea.Autosize mah={120} type="auto">
                <FilterChips
                  label="Tags"
                  options={tagOptions}
                  value={filters.tags}
                  onChange={(chosen) => setFilters({ tags: chosen })}
                />
              </ScrollArea.Autosize>
            )}
            <Group gap="xs">
              <Button
                size="xs"
                variant="default"
                disabled={count === 0}
                onClick={() => {
                  setFilters(NO_FILTERS);
                  setSort("name");
                }}
              >
                Reset
              </Button>
              <Button
                size="xs"
                leftSection={<IconCheck size={14} />}
                onClick={() => setOpened(false)}
              >
                Done
              </Button>
            </Group>
          </Stack>
        </ScrollArea.Autosize>
      </Popover.Dropdown>
    </Popover>
  );
};

/** What narrows or reorders the list, each removable, with how many items are left; nothing when the list is whole. */
export const FilterPills = ({
  filters,
  setFilters,
  sort,
  setSort,
  sources,
  tags,
  fromOwnPosition,
  searching,
  listedCount,
  totalCount,
}: {
  filters: ItemFilters;
  setFilters: (update: Partial<ItemFilters>) => void;
  sort: ItemSort;
  setSort: (sort: ItemSort) => void;
  sources: Option<string>[];
  tags: Option<string>[];
  /** Nearest is measured from the user rather than the map centre. */
  fromOwnPosition: boolean;
  searching: boolean;
  listedCount: number;
  totalCount: number;
}) => {
  const without = <T,>(list: T[], value: T) => list.filter((v) => v !== value);
  const pills: { key: string; label: string; onRemove: () => void }[] = [
    ...(filters.inView
      ? [{ key: "view", label: "In view", onRemove: () => setFilters({ inView: false }) }]
      : []),
    ...(filters.selfAuthored
      ? [
          {
            key: "self",
            label: "Self authored",
            onRemove: () => setFilters({ selfAuthored: false }),
          },
        ]
      : []),
    ...(hidesStale(filters)
      ? [{ key: "stale", label: "Hide stale", onRemove: () => setFilters({ statuses: [] }) }]
      : filters.statuses.map((v) => ({
          key: `status ${v}`,
          label: STATUS_LABEL[v],
          onRemove: () => setFilters({ statuses: without(filters.statuses, v) }),
        }))),
    ...filters.affiliations.map((v) => ({
      key: `affiliation ${v}`,
      label: AFFILIATION_OPTIONS.find((o) => o.value === v)?.label ?? v,
      onRemove: () => setFilters({ affiliations: without(filters.affiliations, v) }),
    })),
    ...filters.domains.map((v) => ({
      key: `domain ${v}`,
      label: DOMAIN_OPTIONS.find((o) => o.value === v)?.label ?? v,
      onRemove: () => setFilters({ domains: without(filters.domains, v) }),
    })),
    ...(filters.updatedWithin !== null
      ? [
          {
            key: "updated",
            label: `Last ${UPDATED_OPTIONS.find((o) => o.value === String(filters.updatedWithin))?.label ?? `${filters.updatedWithin} min`}`,
            onRemove: () => setFilters({ updatedWithin: null }),
          },
        ]
      : []),
    ...filters.sources.map((v) => ({
      key: `source ${v}`,
      label: sources.find((o) => o.value === v)?.label ?? v,
      onRemove: () => setFilters({ sources: without(filters.sources, v) }),
    })),
    ...filters.tags.map((v) => ({
      key: `tag ${v}`,
      label: tags.find((o) => o.value === v)?.label ?? v,
      onRemove: () => setFilters({ tags: without(filters.tags, v) }),
    })),
    ...(sort === "name"
      ? []
      : [
          {
            key: "sort",
            label:
              sort === "newest"
                ? "Newest first"
                : sort === "type"
                  ? "By type"
                  : `Nearest to ${fromOwnPosition ? "you" : "map centre"}`,
            onRemove: () => setSort("name"),
          },
        ]),
  ];
  if (pills.length === 0 && !searching) return null;
  return (
    <Group gap={4}>
      {pills.map((pill) => (
        <Pill key={pill.key} size="sm" withRemoveButton onRemove={pill.onRemove}>
          {pill.label}
        </Pill>
      ))}
      <Text fz="xs" c="dimmed" px={2}>
        {listedCount} of {totalCount}
      </Text>
      {pills.length > 1 && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="gray"
          onClick={() => {
            setFilters(NO_FILTERS);
            setSort("name");
          }}
        >
          Clear
        </Button>
      )}
    </Group>
  );
};
