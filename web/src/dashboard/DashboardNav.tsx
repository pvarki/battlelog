import {
  ActionIcon,
  Autocomplete,
  Box,
  Button,
  CloseButton,
  Group,
  Menu,
  Modal,
  NavLink,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsMove,
  IconChevronRight,
  IconDots,
  IconLayoutSidebarLeftCollapse,
  IconSearch,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { t } from "../i18n/index.ts";
import { useStoredSetting } from "../stored-setting.ts";
import { FAVORITES_KEY, type Filter, NAV_FILTER_KEY } from "./nav-prefs.ts";
import { RuleManager } from "./RuleManager.tsx";
import { buildTree, splitPath, type TreeNode } from "./tree.ts";
import { useDashboardManager } from "./useDashboardManager.tsx";

// A section heading, not a file-manager folder: bold name, no icon (the names
// are user-defined), and the chevron and menu only appear on hover or focus.
function NavigationGroup({
  name,
  menu,
  children,
}: {
  name: string;
  menu: ReactNode;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(true);
  return (
    <>
      <Group className="nav-row" gap={2} wrap="nowrap" pl={6} pr={4}>
        <UnstyledButton flex={1} py={4} aria-expanded={opened} onClick={() => setOpened(!opened)}>
          <Text size="sm" fw={600} truncate>
            {name}
          </Text>
        </UnstyledButton>
        {menu}
        <ActionIcon
          className="nav-reveal"
          variant="subtle"
          color="gray"
          size="sm"
          // The heading button above is the accessible control; this is its hover affordance.
          tabIndex={-1}
          aria-hidden
          onClick={() => setOpened(!opened)}
        >
          <IconChevronRight
            size={14}
            stroke={1.5}
            style={{ transform: opened ? "rotate(90deg)" : undefined }}
          />
        </ActionIcon>
      </Group>
      {opened && <Box pl="sm">{children}</Box>}
    </>
  );
}
type Source = { kind: "view"; id: string } | { kind: "group"; path: string };
const pathOf = (name: string) =>
  name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .join("/");
export const DashboardNav = ({
  dashboards,
  onCollapse,
}: {
  dashboards: DashboardResponse[];
  onCollapse: () => void;
}) => {
  const router = useRouter();
  const [drag, setDrag] = useState<Source | null>(null);
  const [moving, setMoving] = useState<Source | null>(null);
  const [destination, setDestination] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const groups = [
    ...new Set(
      dashboards
        .filter((v) => !v.isTemplate)
        .flatMap((v) => {
          const parts = pathOf(v.name).split("/");
          return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
        }),
    ),
  ].sort();
  const openMove = (source: Source) => {
    setMoving(source);
    setDestination("");
    setError("");
  };
  const move = async (source: Source, to: string) => {
    const entries = dashboards.filter(
      (v) =>
        !v.isTemplate &&
        (source.kind === "view"
          ? v.id === source.id
          : pathOf(v.name).startsWith(source.path + "/")),
    );
    setBusy(true);
    setError("");
    setDrag(null);
    try {
      const res = await fetch("/api/v1/dashboard-moves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          destination: to,
          versions: Object.fromEntries(entries.map((e) => [e.id, e.version])),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Move failed");
      setMoving(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Move failed");
    } finally {
      setBusy(false);
      await router.invalidate();
    }
  };
  const dragProps = (source: Source) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", source.kind === "view" ? source.id : source.path);
      setDrag(source);
    },
    onDragEnd: () => setDrag(null),
  });
  const dropProps = (to: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (drag) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      if (to === null) openMove(drag);
      else void move(drag, to);
      setDrag(null);
    },
  });
  const moveItem = (source: Source) => (
    <Menu.Item
      leftSection={<IconArrowsMove size={16} stroke={1.5} />}
      onClick={() => openMove(source)}
    >
      {t("dashboard.dashboardNav.moveToGroup")}
    </Menu.Item>
  );
  const groupMenu = (path: string, name: string) => (
    <Menu position="bottom-end" shadow="md">
      <Menu.Target>
        <ActionIcon
          className="nav-reveal"
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("manager.actionsFor", { name })}
          title={t("manager.actions")}
        >
          <IconDots size={16} stroke={1.5} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>{moveItem({ kind: "group", path })}</Menu.Dropdown>
    </Menu>
  );

  const { dashboardId } = useParams({ strict: false });
  const [query, setQuery] = useState("");
  const { newMenu, rowMenu, modals, errorText } = useDashboardManager(dashboards);
  const [filter, setFilter] = useStoredSetting<Filter>({
    key: NAV_FILTER_KEY,
    defaultValue: "all",
  });
  // Per device on purpose: the shared folder structure is the team's, stars are yours.
  const [favorites, setFavorites] = useStoredSetting<string[]>({
    key: FAVORITES_KEY,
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
      <Box key={id} className="nav-row" {...dragProps({ kind: "view", id })}>
        <NavLink
          label={label}
          description={description}
          active={id === dashboardId}
          py={4}
          pr={56}
          renderRoot={(props) => (
            <Link draggable={false} to="/d/$dashboardId" params={{ dashboardId: id }} {...props} />
          )}
        />
        <Group className="nav-actions" gap={2} wrap="nowrap">
          {rowMenu(d, moveItem({ kind: "view", id }))}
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
      <Box
        key={node.path}
        className="nav-section"
        {...dropProps(node.path)}
        {...dragProps({ kind: "group", path: node.path })}
      >
        <NavigationGroup name={node.name} menu={groupMenu(node.path, node.name)}>
          {node.children.map(renderNode)}
        </NavigationGroup>
      </Box>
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
      <Group justify="space-between" wrap="nowrap" pl={6}>
        <Text size="xs" fw={600} c="dimmed" tt="uppercase">
          {t("dashboard.dashboardNav.views")}
        </Text>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("nav.hidePanel")}
          onClick={onCollapse}
        >
          <IconLayoutSidebarLeftCollapse size={16} stroke={1.5} />
        </ActionIcon>
      </Group>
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
      {error && (
        <Text role="alert" c="red">
          {error}
        </Text>
      )}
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
      {drag && (
        <Group>
          <Button size="compact-xs" {...dropProps("")}>
            {t("dashboard.dashboardNav.topLevel")}
          </Button>
          <Button size="compact-xs" {...dropProps(null)}>
            {t("dashboard.dashboardNav.newSubgroup")}
          </Button>
        </Group>
      )}
      <RuleManager />
      <Modal
        opened={!!moving}
        onClose={() => setMoving(null)}
        title={t("dashboard.dashboardNav.moveToGroup2")}
      >
        <Stack>
          <Autocomplete
            label={t("dashboard.dashboardNav.destinationGroup")}
            description={t("dashboard.dashboardNav.chooseAGroupOrEnter")}
            data={groups}
            value={destination}
            onChange={setDestination}
          />
          {error && (
            <Text role="alert" c="red">
              {error}
            </Text>
          )}
          <Button loading={busy} onClick={() => moving && void move(moving, destination)}>
            {t("dashboard.dashboardNav.move")}
          </Button>
        </Stack>
      </Modal>
      {modals}
    </Stack>
  );
};
