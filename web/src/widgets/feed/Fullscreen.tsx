import {
  Box,
  Button,
  Center,
  Chip,
  Drawer,
  Fieldset,
  Group,
  Loader,
  Modal,
  SimpleGrid,
  TagsInput,
  TextInput,
} from "@mantine/core";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { EventResponse } from "../../api.ts";
import { EventDetail } from "../../components/EventDetail.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import { type FilterExtras, matchesEventFilter, queryFor } from "../../event-binding/filter.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { t } from "../../i18n/index.ts";
import { linkedTo } from "../../tak/links.ts";
import { TakSelectionPill } from "./TakSelectionPill.tsx";
import { FeedTable } from "./View.tsx";
import { type FeedColumn, type FeedConfig, FIELD_LABEL, FIELDS, labelFor } from "./widget.ts";

const LIMIT = 100;

const EMPTY = {
  types: [] as string[],
  tags: [] as string[],
  search: "",
  createdBy: "",
  eventTimeFrom: "",
  eventTimeTo: "",
  createdAtFrom: "",
  createdAtTo: "",
};

const toExtras = (f: typeof EMPTY): FilterExtras => ({
  ...(f.types.length ? { types: f.types } : {}),
  ...(f.tags.length ? { tags: f.tags } : {}),
  ...(f.search ? { search: f.search } : {}),
  ...(f.createdBy ? { createdBy: f.createdBy } : {}),
  ...(f.eventTimeFrom ? { eventTimeFrom: f.eventTimeFrom } : {}),
  ...(f.eventTimeTo ? { eventTimeTo: f.eventTimeTo } : {}),
  ...(f.createdAtFrom ? { createdAtFrom: f.createdAtFrom } : {}),
  ...(f.createdAtTo ? { createdAtTo: f.createdAtTo } : {}),
});

const lockedNote = (values: string[] | undefined): string | undefined =>
  values?.length ? t("feed.lockedValues", { values: values.join(", ") }) : undefined;

const FeedFullscreen = ({
  opened,
  config,
  followed,
  onClose,
}: {
  opened: boolean;
  config: FeedConfig;
  /** The TAK item the widget is narrowed to, kept in fullscreen. */
  followed: string | undefined;
  onClose: () => void;
}) => {
  const navigate = useNavigate();
  // Open one tick after mount: a Modal that mounts already-open skips its
  // enter transition, and this component mounts on the first open click.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [selected, setSelected] = useState<EventResponse | null>(null);
  const [filters, setFilters] = useState(EMPTY);
  const set = (patch: Partial<typeof EMPTY>) => setFilters((f) => ({ ...f, ...patch }));

  // Every built-in field plus the config's columns is toggleable; config
  // columns start visible. All of this is view-state — nothing persists.
  const candidates: FeedColumn[] = [
    ...config.columns,
    ...FIELDS.filter((f) => !config.columns.some((c) => c.source === f)).map((f) => ({
      id: `builtin-${f}`,
      label: "",
      source: f,
      dataPath: "",
    })),
  ];
  const [visible, setVisible] = useState<string[]>(config.columns.map((c) => c.id));
  const columns = candidates.filter((c) => visible.includes(c.id));

  const extras = toExtras(filters);
  const link = followed ? linkedTo(followed) : undefined;
  const { events, failed, arrived } = useLiveEvents({
    limit: LIMIT,
    query: { ...queryFor(config, extras), ...link?.query },
    match: (row: EventResponse) =>
      matchesEventFilter(row, config, extras) && (!link || link.match(row)),
  });

  return (
    <Modal
      opened={opened && mounted}
      onClose={onClose}
      fullScreen
      title={config.title || t("widgets.feed.name")}
      transitionProps={{ transition: "pop", duration: 180 }}
    >
      {followed && <TakSelectionPill uid={followed} events={events} />}
      <Fieldset legend={t("explorer.filters")} mb="sm">
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
          <TagsInput
            label={t("field.types")}
            description={lockedNote(config.types) ?? t("feed.narrowTypes")}
            value={filters.types}
            onChange={(types) => set({ types })}
          />
          <TagsInput
            label={t("field.tags")}
            description={lockedNote(config.tags) ?? t("feed.requireTags")}
            value={filters.tags}
            onChange={(tags) => set({ tags })}
          />
          <TextInput
            label={t("filter.search")}
            description={
              config.search ? t("feed.lockedValues", { values: config.search }) : undefined
            }
            placeholder={t("feed.headerContains")}
            value={filters.search}
            onChange={(e) => set({ search: e.currentTarget.value })}
          />
          <TextInput
            label={t("field.createdBy")}
            value={config.createdBy ?? filters.createdBy}
            disabled={Boolean(config.createdBy)}
            description={config.createdBy ? t("feed.locked") : undefined}
            onChange={(e) => set({ createdBy: e.currentTarget.value })}
          />
          <TextInput
            type="datetime-local"
            label={t("explorer.eventTimeFrom")}
            value={filters.eventTimeFrom}
            onChange={(e) => set({ eventTimeFrom: e.currentTarget.value })}
          />
          <TextInput
            type="datetime-local"
            label={t("explorer.eventTimeTo")}
            value={filters.eventTimeTo}
            onChange={(e) => set({ eventTimeTo: e.currentTarget.value })}
          />
          <TextInput
            type="datetime-local"
            label={t("explorer.createdFrom")}
            value={filters.createdAtFrom}
            onChange={(e) => set({ createdAtFrom: e.currentTarget.value })}
          />
          <TextInput
            type="datetime-local"
            label={t("explorer.createdTo")}
            value={filters.createdAtTo}
            onChange={(e) => set({ createdAtTo: e.currentTarget.value })}
          />
        </SimpleGrid>
        <Group justify="flex-end" mt="xs">
          <Button variant="default" size="xs" onClick={() => setFilters(EMPTY)}>
            {t("feed.resetFilters")}
          </Button>
        </Group>
      </Fieldset>

      <Chip.Group multiple value={visible} onChange={setVisible}>
        <Group gap="xs" mb="sm">
          {candidates.map((c) => (
            <Chip key={c.id} value={c.id} size="xs">
              {c.source === "data" ? labelFor(c) : FIELD_LABEL[c.source]}
            </Chip>
          ))}
        </Group>
      </Chip.Group>

      {!events ? (
        <Center h={200}>
          <Loader size="sm" />
        </Center>
      ) : failed && events.length === 0 ? (
        <Box h={200}>
          <Placeholder
            title={t("widgets.feed.couldnTLoadEvents")}
            detail={t("widgets.feed.newOnesWillStillArrive")}
          />
        </Box>
      ) : (
        <Box style={{ overflowX: "auto" }}>
          {failed && <StaleNotice />}
          <FeedTable columns={columns} events={events} arrived={arrived} onRowClick={setSelected} />
        </Box>
      )}

      <Drawer
        opened={!!selected}
        onClose={() => setSelected(null)}
        position="right"
        size="md"
        title={selected?.header}
      >
        {selected && (
          <EventDetail
            event={selected}
            onUpdated={setSelected}
            onShowHistory={() => {
              setSelected(null);
              onClose();
              void navigate({
                to: "/events",
                search: { eventId: selected.eventId, includeHistory: true },
              });
            }}
          />
        )}
      </Drawer>
    </Modal>
  );
};

export default FeedFullscreen;
