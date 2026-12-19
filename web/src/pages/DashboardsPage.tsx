import {
  Anchor,
  Box,
  Center,
  CloseButton,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronDown, IconSearch } from "@tabler/icons-react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { Placeholder } from "../components/Placeholder.tsx";
import { StaleNotice } from "../components/StaleNotice.tsx";
import { LayoutThumbnail } from "../dashboard/LayoutThumbnail.tsx";
import { FAVORITES_KEY, type Filter, NAV_FILTER_KEY } from "../dashboard/nav-prefs.ts";
import { RECENT_KEY } from "../dashboard/recent.ts";
import { splitPath } from "../dashboard/tree.ts";
import { useLiveEvents } from "../events/live-events.ts";
import { HelpButton } from "../guides/GuideHost.tsx";
import { t } from "../i18n/index.ts";
import { LanguagePicker } from "../i18n/LanguageMenu.tsx";
import { useStoredSetting } from "../stored-setting.ts";
import { useIsMobile } from "../viewport.ts";
import { FeedTable } from "../widgets/feed/View.tsx";
import type { FeedColumn } from "../widgets/feed/widget.ts";

const route = getRouteApi("__root__");

// The list column is the narrow half of the split; the log gets the rest.
const LIST_WIDTH = 400;

const ACTIVITY_ROWS = 40;

// Reuses the feed widget's table rather than a second one: an event arriving
// here then washes exactly as it does inside a dashboard.
const ACTIVITY_COLUMNS: FeedColumn[] = [
  { id: "time", label: "", source: "time", dataPath: "" },
  { id: "header", label: "", source: "header", dataPath: "" },
  { id: "type", label: "", source: "type", dataPath: "" },
  { id: "tags", label: "", source: "tags", dataPath: "" },
];

/**
 * The log, on the landing page. Picking a dashboard is a navigation choice, and
 * it used to be the only thing here — so the first screen of a
 * situational-awareness tool showed no situation. The stream is already open on
 * this route (the header's connection indicator holds it), so this costs a fetch.
 */
const LatestActivity = () => {
  const { events, failed, arrived } = useLiveEvents({ limit: ACTIVITY_ROWS });
  return (
    <Paper withBorder flex={1} mih={0} style={{ display: "flex", flexDirection: "column" }}>
      <Group justify="space-between" px="sm" py="xs" wrap="nowrap">
        <Text fw={600} fz="sm">
          {t("home.latestActivity")}
        </Text>
        <Anchor fz="xs" renderRoot={(props) => <Link to="/events" {...props} />}>
          {t("home.searchAll")}
        </Anchor>
      </Group>
      <Box flex={1} mih={0} px="sm" pb="sm" style={{ overflowY: "auto" }}>
        {!events ? (
          <Center h="100%">
            <Loader size="sm" />
          </Center>
        ) : events.length === 0 ? (
          <Placeholder
            title={failed ? t("home.logFailed") : t("home.logEmpty")}
            detail={failed ? t("home.logFailedDetail") : t("home.logEmptyDetail")}
          />
        ) : (
          <>
            {failed && <StaleNotice />}
            <FeedTable columns={ACTIVITY_COLUMNS} events={events} arrived={arrived} />
          </>
        )}
      </Box>
    </Paper>
  );
};

export const DashboardsPage = () => {
  // Phones get a plain picker: just the dashboards, whole row tappable. No
  // create/rename/delete/import/templates and no activity feed — managing
  // boards is desktop work, a phone is for getting to one.
  const isMobile = useIsMobile();
  return isMobile ? <MobileDashboards /> : <DesktopDashboards />;
};

const MobileCard = ({
  d,
  label,
  folder,
}: {
  d: DashboardResponse;
  label: string;
  folder?: string;
}) => (
  <Paper
    withBorder
    p="md"
    renderRoot={(props) => <Link to="/d/$dashboardId" params={{ dashboardId: d.id }} {...props} />}
    style={{ textDecoration: "none", color: "inherit" }}
  >
    <Group wrap="nowrap" align="center" gap="sm">
      <Box mih={0} style={{ flex: 1 }}>
        {folder && (
          <Text fz="xs" c="dimmed">
            {folder}
          </Text>
        )}
        <Text fw={600}>{label}</Text>
      </Box>
    </Group>
  </Paper>
);

const MobileDashboards = () => {
  const all = route.useLoaderData();
  const [query, setQuery] = useState("");
  // Same keys as the desktop panel: favorites follow the device, not the view.
  const [filter, setFilter] = useStoredSetting<Filter>({
    key: NAV_FILTER_KEY,
    defaultValue: "all",
  });
  const [favorites] = useStoredSetting<string[]>({ key: FAVORITES_KEY, defaultValue: [] });
  // Everything is open until the user folds a section; the choice is remembered.
  const [folded, setFolded] = useStoredSetting<string[]>({
    key: "battlelog.mobile.folded",
    defaultValue: [],
  });
  const q = query.trim().toLowerCase();
  const dashboards = all.filter(
    (d) =>
      !d.isTemplate &&
      (filter === "all" || favorites.includes(d.id)) &&
      (!q || d.name.toLowerCase().includes(q)),
  );
  const byName = (a: { leaf: string }, b: { leaf: string }) =>
    a.leaf.localeCompare(b.leaf, undefined, { numeric: true });
  const entries = dashboards.map((d) => ({ d, ...splitPath(d.name) })).sort(byName);
  // Nested folders share one header ("Ops / Medical"): indentation costs too
  // much of a phone's width. Folders first, loose views last, as in the panel.
  const sections = [...new Set(entries.map((e) => e.folder).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const loose = entries.filter((e) => !e.folder);
  const toggle = (folder: string) =>
    setFolded((f) => (f.includes(folder) ? f.filter((x) => x !== folder) : [...f, folder]));
  const searching = q || filter === "favorites";

  return (
    <Box p="md" h="calc(100dvh - 48px)" style={{ overflowY: "auto" }}>
      <Stack gap="xs" mb="md">
        <SegmentedControl
          fullWidth
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          data={[
            { value: "all", label: t("nav.all") },
            { value: "favorites", label: t("nav.favorites") },
          ]}
        />
        <TextInput
          placeholder={t("filter.search")}
          aria-label={t("nav.searchViews")}
          leftSection={<IconSearch size={16} stroke={1.5} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          rightSection={
            query && <CloseButton aria-label={t("nav.clearSearch")} onClick={() => setQuery("")} />
          }
        />
      </Stack>
      {dashboards.length === 0 ? (
        <Placeholder
          title={
            q
              ? t("pages.dashboardsPage.noMatches")
              : filter === "favorites"
                ? t("pages.dashboardsPage.noFavorites")
                : t("home.noViews")
          }
          detail={
            q
              ? t("pages.dashboardsPage.tryADifferentSearch")
              : filter === "favorites"
                ? t("pages.dashboardsPage.starAViewOnA")
                : t("home.noViewsMobile")
          }
        />
      ) : searching ? (
        // Flat with the folder as a subtitle: a match inside a folded section
        // would be invisible.
        <Stack gap="xs">
          {entries.map((e) => (
            <MobileCard key={e.d.id} d={e.d} label={e.leaf} folder={e.folder || undefined} />
          ))}
        </Stack>
      ) : (
        <Stack gap="lg">
          {sections.map((folder) => {
            const open = !folded.includes(folder);
            return (
              <Stack key={folder} gap="xs">
                <UnstyledButton
                  aria-expanded={open}
                  onClick={() => toggle(folder)}
                  mih={44}
                  px={4}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
                >
                  <Text
                    fz="xs"
                    fw={600}
                    c="dimmed"
                    tt="uppercase"
                    style={{ letterSpacing: "0.06em" }}
                  >
                    {folder}
                  </Text>
                  <IconChevronDown
                    size={16}
                    stroke={1.5}
                    style={{ transform: open ? undefined : "rotate(-90deg)" }}
                  />
                </UnstyledButton>
                {open &&
                  entries
                    .filter((e) => e.folder === folder)
                    .map((e) => <MobileCard key={e.d.id} d={e.d} label={e.leaf} />)}
              </Stack>
            );
          })}
          {loose.length > 0 && (
            <Stack gap="xs">
              {loose.map((e) => (
                <MobileCard key={e.d.id} d={e.d} label={e.leaf} />
              ))}
            </Stack>
          )}
        </Stack>
      )}
      <Box mt="xl">
        <LanguagePicker />
      </Box>
    </Box>
  );
};

// Recents are per device: whatever this screen opened last. Favorites and the
// full list live in the side panel.
const DesktopDashboards = () => {
  const all = route.useLoaderData();
  const [recentIds] = useStoredSetting<string[]>({ key: RECENT_KEY, defaultValue: [] });
  const views = all.filter((d) => !d.isTemplate);
  const recent = recentIds
    .map((id) => views.find((d) => d.id === id))
    .filter((d) => d !== undefined);

  return (
    <Box p="md" h="calc(100dvh - 48px)" style={{ display: "flex", flexDirection: "column" }}>
      <Group align="stretch" gap="md" wrap="nowrap" flex={1} mih={0}>
        <Stack w={LIST_WIDTH} gap="sm" mih={0} style={{ flexShrink: 0, overflowY: "auto" }}>
          <Title order={4}>{t("home.recent")}</Title>
          {recent.length === 0 ? (
            <Text fz="sm" c="dimmed">
              {t("home.recentEmpty")}
            </Text>
          ) : (
            <Stack gap="xs">{recent.map(card)}</Stack>
          )}
        </Stack>

        <LatestActivity />
      </Group>
      <HelpButton guide="basics" />
    </Box>
  );
};

const card = (d: DashboardResponse) => (
  <Paper
    key={d.id}
    withBorder
    p="sm"
    renderRoot={(props) => <Link to="/d/$dashboardId" params={{ dashboardId: d.id }} {...props} />}
    style={{ textDecoration: "none", color: "inherit" }}
  >
    <Group wrap="nowrap" align="center" gap="sm">
      <LayoutThumbnail widgets={d.widgets} />
      <Box mih={0} style={{ flex: 1 }}>
        <Text fw={600}>{d.name}</Text>
        {d.description && (
          <Text fz="xs" c="dimmed" lineClamp={2}>
            {d.description}
          </Text>
        )}
      </Box>
    </Group>
  </Paper>
);
