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
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsMove,
  IconBolt,
  IconCheck,
  IconChevronRight,
  IconDots,
  IconGripVertical,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPencil,
  IconSearch,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { MOD } from "../platform.ts";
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
  editing,
  children,
}: {
  name: string;
  menu: ReactNode;
  editing: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(true);
  return (
    <>
      <Group className="nav-row" gap={2} wrap="nowrap" pl={6} pr={4}>
        {editing && <IconGripVertical className="nav-grip" size={14} />}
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
  // Edit mode: stars, row menus and dragging appear only here, so the list reads as plain links otherwise.
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<Source | null>(null);
  // The drop target under the pointer: a group path, "" for the top level, null for a new subgroup.
  const [over, setOver] = useState<string | null>();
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
  const endDrag = () => {
    setDrag(null);
    setOver(undefined);
  };
  const dragProps = (source: Source) => ({
    draggable: editing,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", source.kind === "view" ? source.id : source.path);
      setDrag(source);
    },
    onDragEnd: endDrag,
  });
  // The group a view or group sits in now ("" for the top level).
  const parentOf = (source: Source) =>
    (source.kind === "view"
      ? pathOf(dashboards.find((d) => d.id === source.id)?.name ?? "")
      : source.path
    )
      .split("/")
      .slice(0, -1)
      .join("/");
  // A drop where the thing already is — a drag that barely left its own row —
  // is no move: it must not rename anything or bump a version.
  const moves = (to: string | null) => !!drag && (to === null || to !== parentOf(drag));
  const dropProps = (to: string | null) => ({
    "data-drop-target": (moves(to) && over === to) || undefined,
    onDragOver: (e: React.DragEvent) => {
      if (drag) {
        e.preventDefault();
        e.stopPropagation();
        setOver(to);
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      if (to === null) openMove(drag);
      else if (moves(to)) void move(drag, to);
      endDrag();
    },
  });
  const moveItem = (source: Source) => (
    <Menu.Item
      leftSection={<IconArrowsMove size={16} stroke={1.5} />}
      onClick={() => openMove(source)}
    >
      Move to group…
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
          aria-label={`Actions for ${name}`}
          title="Actions"
        >
          <IconDots size={16} stroke={1.5} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>{moveItem({ kind: "group", path })}</Menu.Dropdown>
    </Menu>
  );

  const { dashboardId } = useParams({ strict: false });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const toggleEditing = () => {
    setEditing(!editing);
    endDrag();
  };
  const toggleFilter = () => setFilter(onlyFavorites ? "all" : "favorites");
  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };
  const { newItems, creating, rowMenu, modals, errorText } = useDashboardManager(dashboards);
  const [filter, setFilter] = useStoredSetting<Filter>({
    key: NAV_FILTER_KEY,
    defaultValue: "all",
  });
  // Per device on purpose: the shared folder structure is the team's, stars are yours.
  const [favorites, setFavorites] = useStoredSetting<string[]>({
    key: FAVORITES_KEY,
    defaultValue: [],
  });

  const onlyFavorites = filter === "favorites";
  const toggleFavorite = (id: string) =>
    setFavorites((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  const q = query.trim().toLowerCase();
  const views = dashboards.filter(
    (d) =>
      !d.isTemplate &&
      // Editing shows every view: a favorite can't be assigned from a list of favorites.
      (editing || filter === "all" || favorites.includes(d.id)) &&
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
          pr={editing ? 56 : undefined}
          leftSection={editing && <IconGripVertical className="nav-grip" size={14} />}
          renderRoot={(props) => (
            <Link draggable={false} to="/d/$dashboardId" params={{ dashboardId: id }} {...props} />
          )}
        />
        <Group className="nav-actions" gap={2} wrap="nowrap">
          {editing && rowMenu(d, moveItem({ kind: "view", id }))}
          {editing && (
            <ActionIcon
              variant="subtle"
              color="gray"
              c={favorite ? "white" : undefined}
              size="sm"
              aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
              aria-pressed={favorite}
              onClick={() => toggleFavorite(id)}
            >
              {favorite ? <IconStarFilled size={14} /> : <IconStar size={14} stroke={1.5} />}
            </ActionIcon>
          )}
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
        <NavigationGroup
          name={node.name}
          menu={editing && groupMenu(node.path, node.name)}
          editing={editing}
        >
          {node.children.map(renderNode)}
        </NavigationGroup>
      </Box>
    ) : (
      renderItem(byId.get(node.id) as DashboardResponse, node.name)
    );

  const emptyText = q
    ? "No matches."
    : onlyFavorites && !editing
      ? "No favorites yet. Choose the pencil above to star some."
      : "No views yet.";

  return (
    <Stack gap="xs" h="100%" p="xs" data-editing={editing || undefined}>
      <Group gap="xs" wrap="nowrap">
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label="Hide views panel"
          title={`Hide views panel (${MOD}+B)`}
          onClick={onCollapse}
        >
          <IconLayoutSidebarLeftCollapse size={16} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={editing ? "Done editing views" : "Edit views"}
          title={editing ? "Done editing views" : "Edit views"}
          aria-pressed={editing}
          onClick={toggleEditing}
        >
          {editing ? <IconCheck size={16} /> : <IconPencil size={16} />}
        </ActionIcon>
        <RuleManager>
          {(showRules) => (
            // Choosing Search puts focus in the search field; the menu must not take it back.
            <Menu position="bottom-start" shadow="md" returnFocus={!searching}>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label="Views menu"
                  title="Views menu"
                  loading={creating}
                >
                  <IconDots size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {newItems}
                <Menu.Divider />
                <Menu.Item
                  leftSection={<IconSearch size={14} />}
                  onClick={() => setSearching(true)}
                >
                  Search views
                </Menu.Item>
                <Menu.Item
                  leftSection={editing ? <IconCheck size={14} /> : <IconPencil size={14} />}
                  onClick={toggleEditing}
                >
                  {editing ? "Done editing" : "Edit views"}
                </Menu.Item>
                <Menu.Item
                  // Editing lists every view, so the filter has nothing to do there.
                  disabled={editing}
                  leftSection={
                    onlyFavorites ? <IconStarFilled size={14} /> : <IconStar size={14} />
                  }
                  onClick={toggleFilter}
                >
                  {onlyFavorites ? "Show all views" : "Show only favorites"}
                </Menu.Item>
                <Menu.Item leftSection={<IconBolt size={14} />} onClick={showRules}>
                  Event rules
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
        </RuleManager>
        {/* A mode the menu turned on stays visible, and one click away from off. */}
        {!editing && onlyFavorites && (
          <ActionIcon
            ml="auto"
            variant="subtle"
            color="gray"
            c="white"
            aria-label="Showing favorites — show all views"
            title="Showing favorites — show all views"
            onClick={toggleFilter}
          >
            <IconStarFilled size={16} />
          </ActionIcon>
        )}
      </Group>
      {searching && (
        <TextInput
          autoFocus
          size="xs"
          placeholder="Search"
          aria-label="Search views"
          leftSection={<IconSearch size={14} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Escape" && closeSearch()}
          rightSection={<CloseButton size="xs" aria-label="Close search" onClick={closeSearch} />}
        />
      )}
      {error && (
        <Text role="alert" c="red">
          {error}
        </Text>
      )}
      {errorText}
      {/* Dropping on the list itself, outside any group, moves to the top level. Not in a
          search: its flat list shows no groups, so every drop would land outside them. */}
      <ScrollArea flex={1} {...(q ? {} : dropProps(""))}>
        {views.length === 0 ? (
          <Text fz="xs" c="dimmed" p="xs">
            {emptyText}
          </Text>
        ) : q ? (
          // Flat, with the folder path as a subtitle: a search match deep in a
          // collapsed folder would be invisible. Favorites keep their folders.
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
            Top level
          </Button>
          <Button size="compact-xs" {...dropProps(null)}>
            New subgroup…
          </Button>
        </Group>
      )}
      {editing && (
        <Text fz="xs" c="dimmed">
          Star your favorites. Drag a view or group onto a group, or onto the list to move it out.
        </Text>
      )}
      <Modal opened={!!moving} onClose={() => setMoving(null)} title="Move to group">
        <Stack>
          <Autocomplete
            label="Destination group"
            description="Choose a group or enter a new nested path. Leave empty for the top level."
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
            Move
          </Button>
        </Stack>
      </Modal>
      {modals}
    </Stack>
  );
};

// "Tehtävät" → "Te". By code point, so a name that starts with an emoji isn't cut in half.
const abbreviate = (name: string) => [...name.trim()].slice(0, 2).join("");

/**
 * The panel hidden: the same list, each name cut to two letters. Views are
 * links, a group's letters are a bold heading over its views, and the icon in
 * the corner — where the hide arrow was — brings the panel back.
 */
export const DashboardRail = ({
  dashboards,
  onExpand,
}: {
  dashboards: DashboardResponse[];
  onExpand: () => void;
}) => {
  const { dashboardId } = useParams({ strict: false });
  const [filter] = useStoredSetting<Filter>({ key: NAV_FILTER_KEY, defaultValue: "all" });
  const [favorites] = useStoredSetting<string[]>({ key: FAVORITES_KEY, defaultValue: [] });
  const views = dashboards.filter(
    (d) => !d.isTemplate && (filter === "all" || favorites.includes(d.id)),
  );
  const renderNode = (node: TreeNode): ReactNode =>
    node.kind === "folder" ? (
      <Stack key={node.path} className="nav-rail-group" gap={2} align="center">
        <Text fz="xs" fw={700} title={node.name}>
          {abbreviate(node.name)}
        </Text>
        {node.children.map(renderNode)}
      </Stack>
    ) : (
      <UnstyledButton
        key={node.id}
        className="nav-rail-view"
        data-active={node.id === dashboardId || undefined}
        aria-label={node.name}
        title={node.name}
        renderRoot={(props) => (
          <Link to="/d/$dashboardId" params={{ dashboardId: node.id }} {...props} />
        )}
      >
        {abbreviate(node.name)}
      </UnstyledButton>
    );
  return (
    <Stack h="100%" gap="xs" py="xs" align="center">
      <ActionIcon
        variant="subtle"
        color="gray"
        aria-label="Show views panel"
        title={`Show views panel (${MOD}+B)`}
        onClick={onExpand}
      >
        <IconLayoutSidebarLeftExpand size={16} />
      </ActionIcon>
      <ScrollArea flex={1} w="100%" scrollbarSize={4}>
        <Stack gap={2} align="center">
          {buildTree(views).map(renderNode)}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
