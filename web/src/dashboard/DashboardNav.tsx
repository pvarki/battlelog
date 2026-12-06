import {
  ActionIcon,
  Box,
  CloseButton,
  Group,
  NavLink,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconFolder, IconSearch, IconStar, IconStarFilled } from "@tabler/icons-react";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { t } from "../i18n/index.ts";
import { buildTree, type TreeNode } from "./tree.ts";
import { useDashboardManager } from "./useDashboardManager.tsx";

type Filter = "all" | "favorites";

const contains = (node: TreeNode, id: string | undefined): boolean =>
  node.kind === "item" ? node.id === id : node.children.some((c) => contains(c, id));

const splitPath = (name: string) => {
  const segments = name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  return { leaf: segments.pop() ?? name, folder: segments.join(" / ") };
};

export const DashboardNav = ({ dashboards }: { dashboards: DashboardResponse[] }) => {
  const { dashboardId } = useParams({ strict: false });
  const [query, setQuery] = useState("");
  const { newMenu, rowMenu, modals, errorText } = useDashboardManager(dashboards);
  const [filter, setFilter] = useLocalStorage<Filter>({
    key: "battlelog.nav-filter",
    defaultValue: "all",
  });
  // Per device on purpose: the shared folder structure is the team's, stars are yours.
  const [favorites, setFavorites] = useLocalStorage<string[]>({
    key: "battlelog.favorites",
    defaultValue: [],
  });

  const toggleFavorite = (id: string) =>
    setFavorites((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  const q = query.trim().toLowerCase();
  const views = dashboards.filter(
    (d) =>
      !d.isTemplate &&
      (filter === "all" || favorites.includes(d.id)) &&
      (!q || d.name.toLowerCase().includes(q)),
  );

  const byId = new Map(views.map((d) => [d.id, d]));

  const renderItem = (d: DashboardResponse, label: string, description?: string) => {
    const { id } = d;
    const favorite = favorites.includes(id);
    return (
      <Box key={id} className="nav-row">
        <NavLink
          label={label}
          description={description}
          active={id === dashboardId}
          py={4}
          pr={56}
          renderRoot={(props) => (
            <Link to="/d/$dashboardId" params={{ dashboardId: id }} {...props} />
          )}
        />
        <Group className="nav-actions" gap={2} wrap="nowrap">
          {rowMenu(d)}
          <ActionIcon
            className="nav-reveal"
            data-favorite={favorite || undefined}
            variant="subtle"
            color={favorite ? "yellow" : "gray"}
            size="sm"
            aria-label={favorite ? t("nav.removeFavorite") : t("nav.addFavorite")}
            onClick={() => toggleFavorite(id)}
          >
            {favorite ? <IconStarFilled size={14} /> : <IconStar size={14} stroke={1.5} />}
          </ActionIcon>
        </Group>
      </Box>
    );
  };

  const renderNode = (node: TreeNode) =>
    node.kind === "folder" ? (
      <NavLink
        key={node.path}
        label={node.name}
        leftSection={<IconFolder size={16} stroke={1.5} />}
        defaultOpened={contains(node, dashboardId)}
        childrenOffset="sm"
        py={4}
        renderRoot={(props) => <UnstyledButton {...props} />}
      >
        {node.children.map(renderNode)}
      </NavLink>
    ) : (
      renderItem(byId.get(node.id) as DashboardResponse, node.name)
    );

  const emptyText = q
    ? t("nav.noMatches")
    : filter === "favorites"
      ? t("nav.noFavorites")
      : t("nav.noViews");

  return (
    <Stack gap="xs" h="100%" p="xs">
      <SegmentedControl
        size="xs"
        fullWidth
        value={filter}
        onChange={(v) => setFilter(v as Filter)}
        data={[
          { value: "all", label: t("nav.all") },
          { value: "favorites", label: t("nav.favorites") },
        ]}
      />
      <Group gap="xs" wrap="nowrap">
        {newMenu}
        <TextInput
          flex={1}
          size="xs"
          placeholder={t("nav.search")}
          aria-label={t("nav.searchViews")}
          leftSection={<IconSearch size={14} stroke={1.5} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          rightSection={
            query && (
              <CloseButton
                size="xs"
                aria-label={t("nav.clearSearch")}
                onClick={() => setQuery("")}
              />
            )
          }
        />
      </Group>
      {errorText}
      <ScrollArea flex={1}>
        {views.length === 0 ? (
          <Text fz="xs" c="dimmed" p="xs">
            {emptyText}
          </Text>
        ) : q || filter === "favorites" ? (
          // Flat, with the folder path as a subtitle: a search match deep in a
          // collapsed folder would be invisible, and favorites are a shortlist.
          views
            .map((d) => ({ d, ...splitPath(d.name) }))
            .sort((a, b) => a.leaf.localeCompare(b.leaf, undefined, { numeric: true }))
            .map((v) => renderItem(v.d, v.leaf, v.folder || undefined))
        ) : (
          buildTree(views).map(renderNode)
        )}
      </ScrollArea>
      {modals}
    </Stack>
  );
};
