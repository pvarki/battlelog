import {
  ActionIcon,
  Box,
  CloseButton,
  Drawer,
  Group,
  Menu,
  Paper,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronDown,
  IconDots,
  IconSearch,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { Placeholder } from "../components/Placeholder.tsx";
import { useStoredSetting } from "../stored-setting.ts";
import { FAVORITES_KEY, type Filter, NAV_FILTER_KEY } from "./nav-prefs.ts";
import { splitPath } from "./tree.ts";

const byName = (a: { leaf: string }, b: { leaf: string }) =>
  a.leaf.localeCompare(b.leaf, undefined, { numeric: true });

/**
 * The phone's views panel: the desktop side panel as a slide-in sheet, opened
 * from Views in the top bar. A plain picker — whole row tappable, no
 * create/rename/delete/import/templates and no starring: managing views is
 * desktop work, a phone is for getting to one.
 */
export const MobileViews = ({
  dashboards,
  opened,
  onClose,
}: {
  dashboards: DashboardResponse[];
  opened: boolean;
  onClose: () => void;
}) => {
  const { dashboardId } = useParams({ strict: false });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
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
  const onlyFavorites = filter === "favorites";
  const toggleFilter = () => setFilter(onlyFavorites ? "all" : "favorites");
  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };
  const close = () => {
    closeSearch();
    onClose();
  };

  const q = query.trim().toLowerCase();
  const entries = dashboards
    .filter(
      (d) =>
        !d.isTemplate &&
        (!onlyFavorites || favorites.includes(d.id)) &&
        (!q || d.name.toLowerCase().includes(q)),
    )
    .map((d) => ({ d, ...splitPath(d.name) }))
    .sort(byName);
  // Nested folders share one header ("Ops / Medical"): indentation costs too
  // much of a phone's width. Folders first, loose views last, as in the panel.
  const sections = [...new Set(entries.map((e) => e.folder).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const loose = entries.filter((e) => !e.folder);
  const toggle = (folder: string) =>
    setFolded((f) => (f.includes(folder) ? f.filter((x) => x !== folder) : [...f, folder]));

  const card = (e: (typeof entries)[number], folder?: string) => (
    <Paper
      key={e.d.id}
      withBorder
      p="md"
      data-active={e.d.id === dashboardId || undefined}
      className="mobile-view-card"
      renderRoot={(props) => (
        <Link to="/d/$dashboardId" params={{ dashboardId: e.d.id }} onClick={close} {...props} />
      )}
      style={{ textDecoration: "none", color: "inherit" }}
    >
      {folder && (
        <Text fz="xs" c="dimmed">
          {folder}
        </Text>
      )}
      <Text fw={600}>{e.leaf}</Text>
    </Paper>
  );

  return (
    <Drawer
      opened={opened}
      onClose={close}
      title="Views"
      position="left"
      size="85%"
      styles={{
        content: { display: "flex", flexDirection: "column" },
        body: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
      }}
    >
      {/* At the top, unlike the desktop panel: the keyboard covers the bottom of a phone. */}
      {searching && (
        <TextInput
          autoFocus
          mb="md"
          placeholder="Search"
          aria-label="Search views"
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          rightSection={<CloseButton aria-label="Close search" onClick={closeSearch} />}
        />
      )}
      <Box flex={1} mih={0} style={{ overflowY: "auto" }}>
        {entries.length === 0 ? (
          <Placeholder
            title={q ? "No matches" : onlyFavorites ? "No favorites" : "No views yet"}
            detail={
              q
                ? "Try a different search."
                : onlyFavorites
                  ? "Star a view on a desktop screen to see it here."
                  : "Views are created and managed on a desktop screen."
            }
          />
        ) : q ? (
          // Flat with the folder as a subtitle: a match inside a folded section
          // would be invisible. Favorites keep their folders.
          <Stack gap="xs">{entries.map((e) => card(e, e.folder || undefined))}</Stack>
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
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text fw={600}>{folder}</Text>
                    <IconChevronDown
                      size={16}
                      style={{ transform: open ? undefined : "rotate(-90deg)" }}
                    />
                  </UnstyledButton>
                  {open && entries.filter((e) => e.folder === folder).map((e) => card(e))}
                </Stack>
              );
            })}
            {loose.length > 0 && <Stack gap="xs">{loose.map((e) => card(e))}</Stack>}
          </Stack>
        )}
      </Box>
      <Group pt="md" wrap="nowrap">
        {/* Choosing Search puts focus in the search field; the menu must not take it back. */}
        <Menu position="top-start" shadow="md" returnFocus={!searching}>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="xl"
              aria-label="Views menu"
              title="Views menu"
            >
              <IconDots size={20} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconSearch size={16} />} onClick={() => setSearching(true)}>
              Search views
            </Menu.Item>
            <Menu.Item
              leftSection={onlyFavorites ? <IconStarFilled size={16} /> : <IconStar size={16} />}
              onClick={toggleFilter}
            >
              {onlyFavorites ? "Show all views" : "Show only favorites"}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
        {/* The filter the menu turned on stays visible, and one tap away from off. */}
        {onlyFavorites && (
          <ActionIcon
            ml="auto"
            variant="subtle"
            color="gray"
            c="white"
            size="xl"
            aria-label="Showing favorites — show all views"
            onClick={toggleFilter}
          >
            <IconStarFilled size={20} />
          </ActionIcon>
        )}
      </Group>
    </Drawer>
  );
};
