import {
  ActionIcon,
  Autocomplete,
  Box,
  Button,
  CloseButton,
  Group,
  Modal,
  NavLink,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconArrowsMove,
  IconChevronRight,
  IconSearch,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { DashboardResponse } from "../api.ts";
import { RuleManager } from "./RuleManager.tsx";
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

function NavigationGroup({
  name,
  initiallyOpen,
  move,
  children,
}: {
  name: string;
  initiallyOpen: boolean;
  move: ReactNode;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(initiallyOpen);
  return (
    <>
      <Group gap={2} wrap="nowrap">
        <UnstyledButton flex={1} py={4} aria-expanded={opened} onClick={() => setOpened(!opened)}>
          <Group gap={4} wrap="nowrap">
            <IconChevronRight
              size={14}
              style={{ transform: opened ? "rotate(90deg)" : undefined }}
            />
            <Text size="sm" truncate>
              {name}
            </Text>
          </Group>
        </UnstyledButton>
        {move}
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
  onOpenView,
}: {
  dashboards: DashboardResponse[];
  onOpenView: () => void;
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
  const moveButton = (source: Source) => (
    <ActionIcon
      size="xs"
      variant="subtle"
      aria-label="Move to group"
      onClick={() => openMove(source)}
    >
      <IconArrowsMove size={13} />
    </ActionIcon>
  );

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
      <Box key={id} className="nav-row" {...dragProps({ kind: "view", id })}>
        <NavLink
          label={label}
          description={description}
          active={id === dashboardId}
          py={4}
          pr={75}
          renderRoot={(props) => (
            <Link
              draggable={false}
              to="/d/$dashboardId"
              params={{ dashboardId: id }}
              {...props}
              onClick={onOpenView}
            />
          )}
        />
        <Group className="nav-actions" gap={2} wrap="nowrap">
          {moveButton({ kind: "view", id })}
          {rowMenu(d)}
          <ActionIcon
            className="nav-reveal"
            data-favorite={favorite || undefined}
            variant="subtle"
            color={favorite ? "yellow" : "gray"}
            size="sm"
            aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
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
        {...dropProps(node.path)}
        {...dragProps({ kind: "group", path: node.path })}
      >
        <NavigationGroup
          name={node.name}
          initiallyOpen={contains(node, dashboardId)}
          move={moveButton({ kind: "group", path: node.path })}
        >
          {node.children.map(renderNode)}
        </NavigationGroup>
      </Box>
    ) : (
      renderItem(byId.get(node.id) as DashboardResponse, node.name)
    );

  const emptyText = q
    ? "No matches."
    : filter === "favorites"
      ? "Star a view to pin it here."
      : "No views yet.";

  return (
    <Stack gap="xs" h="100%" p="xs">
      <SegmentedControl
        size="xs"
        fullWidth
        value={filter}
        onChange={(v) => setFilter(v as Filter)}
        data={[
          { value: "all", label: "All" },
          { value: "favorites", label: "Favorites" },
        ]}
      />
      <Group gap="xs" wrap="nowrap">
        {newMenu}
        <TextInput
          flex={1}
          size="xs"
          placeholder="Search"
          aria-label="Search views"
          leftSection={<IconSearch size={14} stroke={1.5} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          rightSection={
            query && (
              <CloseButton size="xs" aria-label="Clear search" onClick={() => setQuery("")} />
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
            Top level
          </Button>
          <Button size="compact-xs" {...dropProps(null)}>
            New subgroup…
          </Button>
        </Group>
      )}
      <RuleManager />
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
