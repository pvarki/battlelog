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
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsMove,
  IconCategoryPlus,
  IconChevronRight,
  IconDots,
  IconEye,
  IconEyeOff,
  IconGripVertical,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { type DashboardResponse, dashboardsApi } from "../api.ts";
import { MOD } from "../platform.ts";
import { useStoredSetting } from "../stored-setting.ts";
import { FOLDERS_KEY, HIDDEN_KEY, ORDER_KEY, SEARCH_KEY } from "./nav-prefs.ts";
import { useEditMode } from "./panel-state.ts";
import { buildTree, folderOf, joinPath, nodeKey, splitPath, type TreeNode } from "./tree.ts";
import { useDashboardManager } from "./useDashboardManager.tsx";
import { folderKey, renameFolder, reorder, staysPut } from "./view-order.ts";

// A name edited in place: Enter or leaving the field keeps it, Escape drops it.
const RenameInput = ({ name, onDone }: { name: string; onDone: (next: string | null) => void }) => (
  <TextInput
    autoFocus
    size="xs"
    flex={1}
    aria-label={`Rename ${name}`}
    defaultValue={name}
    maxLength={100}
    onFocus={(e) => e.currentTarget.select()}
    onBlur={(e) => onDone(e.currentTarget.value.trim())}
    onKeyDown={(e) => {
      if (e.key === "Enter") e.currentTarget.blur();
      if (e.key === "Escape") onDone(null);
    }}
  />
);

// A section heading, not a file-manager folder: bold name, no icon (the names
// are user-defined), and the chevron and menu only appear on hover or focus.
function NavigationGroup({
  name,
  menu,
  editing,
  renaming,
  onStartRename,
  onRename,
  children,
}: {
  name: string;
  menu: ReactNode;
  editing: boolean;
  renaming: boolean;
  onStartRename: () => void;
  onRename: (next: string | null) => void;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(true);
  return (
    <>
      <Group
        className="nav-row"
        data-closed={!opened || undefined}
        gap={2}
        wrap="nowrap"
        pl={6}
        pr={4}
      >
        {editing && <IconGripVertical className="nav-grip" size={14} />}
        {renaming ? (
          <RenameInput name={name} onDone={onRename} />
        ) : (
          <UnstyledButton
            flex={1}
            py={4}
            aria-expanded={opened}
            onClick={() => setOpened(!opened)}
            // Its two clicks fold and unfold, so the group is left as it was.
            onDoubleClick={editing ? onStartRename : undefined}
          >
            <Text size="sm" fw={600} truncate>
              {name}
            </Text>
          </UnstyledButton>
        )}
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
/** `to`: the group path, "" at the top, null for a new subgroup. `before`: a sibling's key. */
type Target = { to: string | null; before: string | null };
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
  const { dashboardId } = useParams({ strict: false });
  // Edit mode: stars, row menus and dragging appear only here, so the list reads as plain
  // links otherwise. Only on a view: that is where the button that ends it is.
  const editing = useEditMode() && !!dashboardId;
  const [drag, setDrag] = useState<Source | null>(null);
  // Where the drag would land.
  const [over, setOver] = useState<Target>();
  const [order, setOrder] = useStoredSetting<string[]>({ key: ORDER_KEY, defaultValue: [] });
  const [moving, setMoving] = useState<Source | null>(null);
  const [destination, setDestination] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Folders come from view names, so one without a view can only be remembered here.
  const [emptyFolders, setEmptyFolders] = useStoredSetting<string[]>({
    key: FOLDERS_KEY,
    defaultValue: [],
  });
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const holdsViews = (path: string) =>
    dashboards.some((v) => !v.isTemplate && pathOf(v.name).startsWith(path + "/"));
  // Once it holds a view it exists for everyone, and needs no remembering.
  const filled = emptyFolders.filter(holdsViews);
  useEffect(() => {
    if (filled.length > 0) setEmptyFolders((all) => all.filter((p) => !filled.includes(p)));
  }, [filled, setEmptyFolders]);
  const addFolder = () => {
    const path = pathOf(newFolder ?? "");
    if (path && !holdsViews(path) && !emptyFolders.includes(path)) {
      setEmptyFolders((all) => [...all, path]);
    }
    setNewFolder(null);
  };
  // A folder that moves takes its place in the order and its empty subfolders along.
  const relocate = (from: string, to: string) => {
    setEmptyFolders((all) =>
      all.map((p) => (p === from || p.startsWith(from + "/") ? to + p.slice(from.length) : p)),
    );
    setOrder((current) => renameFolder(current, from, to));
  };
  const groups = [
    ...new Set(
      dashboards
        .filter((v) => !v.isTemplate)
        .flatMap((v) => {
          const parts = pathOf(v.name).split("/");
          return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
        })
        .concat(emptyFolders),
    ),
  ].sort();
  const openMove = (source: Source) => {
    setMoving(source);
    setDestination("");
    setError("");
  };
  // `before`: the sibling to land in front of (null: at the end); left out, after the ordered ones.
  // `name`: a new one for a group being renamed, which stays where it is.
  const move = async (source: Source, to: string, before?: string | null, name?: string) => {
    const entries = dashboards.filter(
      (v) =>
        !v.isTemplate &&
        (source.kind === "view"
          ? v.id === source.id
          : pathOf(v.name).startsWith(source.path + "/")),
    );
    const path =
      source.kind === "group" ? joinPath(to, name ?? splitPath(source.path).leaf) : undefined;
    const key = path === undefined ? keyOf(source) : folderKey(path);
    const siblings = childrenOf(to).map(nodeKey);
    const place = () =>
      !name &&
      setOrder((current) =>
        before === undefined
          ? current.filter((k) => k !== key)
          : reorder(current, siblings, key, before),
      );
    if (source.kind === "group" && (to === source.path || to.startsWith(source.path + "/"))) {
      setError("A group cannot be moved inside itself");
      return;
    }
    // Nothing on the server to move yet.
    if (source.kind === "group" && path !== undefined && !holdsViews(source.path)) {
      relocate(source.path, path);
      place();
      setMoving(null);
      return;
    }
    setBusy(true);
    setError("");
    setDrag(null);
    try {
      const res = await fetch("/api/v1/dashboard-moves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: name ? { ...source, name } : source,
          destination: to,
          versions: Object.fromEntries(entries.map((e) => [e.id, e.version])),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Move failed");
      if (source.kind === "group" && path !== undefined) relocate(source.path, path);
      place();
      setMoving(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Move failed");
    } finally {
      setBusy(false);
      await router.invalidate();
    }
  };
  // The key of the view or group whose name is being typed.
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const startRename = (key: string) => {
    setError("");
    setRenamingKey(key);
  };
  // What a typed name changes to: nothing if dropped, unchanged or not a single name.
  const accept = (next: string | null, current: string) => {
    setRenamingKey(null);
    if (!next || next === current) return undefined;
    if (!next.includes("/")) return next;
    setError("A name can't contain /. Use Move to group instead.");
    return undefined;
  };
  const renameView = async (d: DashboardResponse, next: string | null) => {
    const { leaf } = splitPath(d.name);
    const name = accept(next, leaf);
    if (!name) return;
    try {
      const res = await dashboardsApi.dashboards[":dashboardId"].$patch({
        param: { dashboardId: d.id },
        json: { version: d.version, name: joinPath(folderOf(d.name), name) },
      });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error);
    } catch (err) {
      setError((err instanceof Error && err.message) || "Rename failed");
    } finally {
      await router.invalidate();
    }
  };
  const renameGroup = (path: string, next: string | null) => {
    const name = accept(next, splitPath(path).leaf);
    if (!name) return;
    const parent = path.split("/").slice(0, -1).join("/");
    if (childrenOf(parent).some((n) => n.kind === "folder" && n.name === name)) {
      setError("A group with that name already exists");
      return;
    }
    void move({ kind: "group", path }, parent, undefined, name);
  };
  const endDrag = () => {
    setDrag(null);
    setOver(undefined);
  };
  const dragProps = (source: Source) => ({
    // Not while a name is typed: selecting text would drag the group around it.
    draggable: editing && !renamingKey,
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
  const keyOf = (source: Source) => (source.kind === "view" ? source.id : folderKey(source.path));
  const tree = buildTree(
    dashboards.filter((d) => !d.isTemplate),
    order,
    emptyFolders,
  );
  const childrenOf = (path: string) => {
    let level = tree;
    for (const segment of path.split("/").filter(Boolean)) {
      const folder = level.find((n) => n.kind === "folder" && n.name === segment);
      level = folder?.kind === "folder" ? folder.children : [];
    }
    return level;
  };
  // A drop where the thing already is — a drag that barely left its own row — changes
  // nothing, and a group can't go inside itself.
  const lands = (target: Target | undefined) => {
    if (!drag || !target) return false;
    const { to, before } = target;
    if (to === null) return true;
    if (drag.kind === "group" && (to === drag.path || to.startsWith(drag.path + "/"))) return false;
    return to !== parentOf(drag) || !staysPut(childrenOf(to).map(nodeKey), keyOf(drag), before);
  };
  const drop = (target: Target | undefined) => {
    if (!drag || !target || !lands(target)) return endDrag();
    const { to, before } = target;
    if (to === null) openMove(drag);
    else if (to !== parentOf(drag)) void move(drag, to, before);
    else setOrder(reorder(order, childrenOf(to).map(nodeKey), keyOf(drag), before));
    endDrag();
  };
  // `aim` reads the target from the pointer; undefined keeps the one already shown.
  const dropProps = (aim: (e: React.DragEvent) => Target | undefined) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      const next = aim(e);
      if (next && (next.to !== over?.to || next.before !== over.before)) setOver(next);
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      drop(aim(e) ?? over);
    },
  });
  // In front of a row from its upper half, behind it from its lower half.
  const beside = (e: React.DragEvent, path: string, key: string): Target => {
    const { top, height } = e.currentTarget.getBoundingClientRect();
    const siblings = childrenOf(path).map(nodeKey);
    const after = e.clientY > top + height / 2;
    return { to: path, before: after ? (siblings[siblings.indexOf(key) + 1] ?? null) : key };
  };
  // A folder's heading takes a drop inside it; its edges, one beside it.
  const onFolder = (e: React.DragEvent, path: string): Target | undefined => {
    const heading = e.currentTarget.firstElementChild;
    if (!heading) return undefined;
    const { top, bottom, height } = heading.getBoundingClientRect();
    // Between the rows inside, keep the line where it is.
    if (e.clientY > bottom) return undefined;
    const at = (e.clientY - top) / height;
    const edge = at < 0.3 ? "before" : at > 0.7 && heading.hasAttribute("data-closed") && "after";
    if (!edge) return { to: path, before: null };
    const parent = path.split("/").slice(0, -1).join("/");
    const siblings = childrenOf(parent).map(nodeKey);
    const key = folderKey(path);
    return {
      to: parent,
      before: edge === "before" ? key : (siblings[siblings.indexOf(key) + 1] ?? null),
    };
  };
  // Below the last row is the end of the top level; in the gaps between, keep the line.
  const belowList = (e: React.DragEvent): Target | undefined => {
    const last = e.currentTarget.querySelector(".nav-list")?.lastElementChild;
    return last && e.clientY < last.getBoundingClientRect().bottom
      ? undefined
      : { to: "", before: null };
  };
  const moveItem = (source: Source) => (
    <Menu.Item
      leftSection={<IconArrowsMove size={16} stroke={1.5} />}
      onClick={() => openMove(source)}
    >
      Move to group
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
      <Menu.Dropdown>
        {moveItem({ kind: "group", path })}
        {!holdsViews(path) && (
          <Menu.Item
            color="danger"
            leftSection={<IconTrash size={16} stroke={1.5} />}
            onClick={() =>
              setEmptyFolders((all) => all.filter((p) => p !== path && !p.startsWith(path + "/")))
            }
          >
            Delete group
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );

  const [query, setQuery] = useState("");
  const { actions, creating, rowMenu, modals, errorText } = useDashboardManager(dashboards);
  // Per device on purpose: the shared folder structure is the team's, what you hide is yours.
  const [hidden, setHidden] = useStoredSetting<string[]>({ key: HIDDEN_KEY, defaultValue: [] });
  const toggleHidden = (id: string) =>
    setHidden((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  // The list's tools come with edit mode, and also while there is nothing to edit yet:
  // without a view there is no Edit button to reach them by.
  const tools = editing || !dashboards.some((d) => !d.isTemplate);
  const [pinned, setPinned] = useStoredSetting<boolean>({ key: SEARCH_KEY, defaultValue: false });
  // Edit mode always has the search field; the eye beside it keeps it out afterwards too.
  const searching = pinned || tools;
  const pinLabel = pinned ? "Hide search outside edit mode" : "Keep search visible";
  const q = searching ? query.trim().toLowerCase() : "";
  const views = dashboards.filter(
    (d) =>
      !d.isTemplate &&
      // Editing shows every view, or a hidden one could never be brought back.
      (editing || !hidden.includes(d.id)) &&
      (!q || d.name.toLowerCase().includes(q)),
  );

  const byId = new Map(views.map((d) => [d.id, d]));

  // `path`: the folder the row sits in, when it can be dropped beside (not in search results).
  const renderItem = (d: DashboardResponse, label: string, description?: string, path?: string) => {
    const { id } = d;
    const isHidden = hidden.includes(id);
    const hideLabel = isHidden ? "Unhide view" : "Hide view";
    return (
      <Box
        key={id}
        className="nav-row"
        {...dragProps({ kind: "view", id })}
        {...(path === undefined ? {} : dropProps((e) => beside(e, path, id)))}
      >
        {renamingKey === id ? (
          <Box py={2} pr={56}>
            <RenameInput
              name={splitPath(d.name).leaf}
              onDone={(next) => void renameView(d, next)}
            />
          </Box>
        ) : (
          <NavLink
            onDoubleClick={editing ? () => startRename(id) : undefined}
            label={label}
            description={description}
            active={id === dashboardId}
            c={editing && isHidden ? "dimmed" : undefined}
            py={4}
            pr={editing ? 56 : undefined}
            leftSection={editing && <IconGripVertical className="nav-grip" size={14} />}
            renderRoot={(props) => (
              <Link
                draggable={false}
                to="/d/$dashboardId"
                params={{ dashboardId: id }}
                {...props}
              />
            )}
          />
        )}
        <Group className="nav-actions" gap={2} wrap="nowrap">
          {editing && rowMenu(d, moveItem({ kind: "view", id }))}
          {editing && (
            <Tooltip label={hideLabel}>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={hideLabel}
                onClick={() => toggleHidden(id)}
              >
                {isHidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      </Box>
    );
  };

  // While dragging, the list parts around a line where the drop will land.
  const renderLevel = (nodes: TreeNode[], path: string): ReactNode[] => {
    const rows = nodes.map((node) => renderNode(node, path));
    if (over?.to === path && lands(over)) {
      const index = nodes.findIndex((n) => nodeKey(n) === over.before);
      void rows.splice(
        index < 0 ? rows.length : index,
        0,
        // The line takes the drop itself: it sits under the pointer once the rows part.
        <Box key="drop-line" className="nav-drop-line" aria-hidden {...dropProps(() => over)} />,
      );
    }
    return rows;
  };

  const renderNode = (node: TreeNode, path: string): ReactNode =>
    node.kind === "folder" ? (
      <Box
        key={node.path}
        className="nav-section"
        data-drop-target={(over?.to === node.path && lands(over)) || undefined}
        {...dropProps((e) => onFolder(e, node.path))}
        {...dragProps({ kind: "group", path: node.path })}
      >
        <NavigationGroup
          name={node.name}
          menu={editing && groupMenu(node.path, node.name)}
          editing={editing}
          renaming={renamingKey === folderKey(node.path)}
          onStartRename={() => startRename(folderKey(node.path))}
          onRename={(next) => renameGroup(node.path, next)}
        >
          {renderLevel(node.children, node.path)}
        </NavigationGroup>
      </Box>
    ) : (
      renderItem(byId.get(node.id) as DashboardResponse, node.name, undefined, path)
    );

  const emptyText = q
    ? "No matches."
    : hidden.length > 0
      ? "All views are hidden. Choose Edit at the top right to unhide them."
      : "No views yet.";

  return (
    <Stack gap="xs" h="100%" p="xs" data-editing={editing || undefined}>
      {tools && (
        <Group gap={4} wrap="nowrap">
          {actions.map(({ label, Icon, run }) => (
            <Tooltip key={label} label={label}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={label}
                disabled={creating}
                onClick={run}
              >
                <Icon size={16} />
              </ActionIcon>
            </Tooltip>
          ))}
          <Tooltip label="Add group">
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Add group"
              onClick={() => setNewFolder("")}
            >
              <IconCategoryPlus size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      )}
      {searching && (
        <Group gap={4} wrap="nowrap">
          <TextInput
            flex={1}
            size="xs"
            placeholder="Search"
            aria-label="Search views"
            leftSection={<IconSearch size={14} />}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            rightSection={
              query && (
                <CloseButton size="xs" aria-label="Clear search" onClick={() => setQuery("")} />
              )
            }
          />
          {tools && (
            <Tooltip label={pinLabel}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={pinLabel}
                onClick={() => setPinned(!pinned)}
              >
                {pinned ? <IconEye size={16} /> : <IconEyeOff size={16} />}
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      )}
      {error && (
        <Text role="alert" c="red">
          {error}
        </Text>
      )}
      {errorText}
      {/* Dropping on the list itself, outside any group, moves to the top level. Not in a
          search: its flat list shows no groups, so every drop would land outside them. */}
      <ScrollArea flex={1} {...(q ? {} : dropProps(belowList))}>
        {views.length === 0 && !(tools && !q && emptyFolders.length > 0) ? (
          <Text fz="xs" c="dimmed" p="xs">
            {emptyText}
          </Text>
        ) : q ? (
          // Flat, with the folder path as a subtitle: a search match deep in a
          // collapsed folder would be invisible.
          views
            .map((d) => ({ d, ...splitPath(d.name) }))
            .sort((a, b) => a.leaf.localeCompare(b.leaf, undefined, { numeric: true }))
            .map((v) => renderItem(v.d, v.leaf, v.folder || undefined))
        ) : (
          <Box className="nav-list">
            {renderLevel(buildTree(views, order, tools && !q ? emptyFolders : []), "")}
          </Box>
        )}
      </ScrollArea>
      {drag && (
        <Group>
          <Button size="compact-xs" {...dropProps(() => ({ to: "", before: null }))}>
            Top level
          </Button>
          <Button size="compact-xs" {...dropProps(() => ({ to: null, before: null }))}>
            New subgroup…
          </Button>
        </Group>
      )}
      {editing && (
        <Text fz="xs" c="dimmed">
          Hide views with the eye. Drag views and groups to reorder them, or into another group.
        </Text>
      )}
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
      </Group>
      <Modal opened={newFolder !== null} onClose={() => setNewFolder(null)} title="Add group">
        <Stack
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            addFolder();
          }}
        >
          <TextInput
            label="Group name"
            description="Drag views into it. Others see it once it holds one. Use / for a group inside a group."
            data-autofocus
            value={newFolder ?? ""}
            onChange={(e) => setNewFolder(e.currentTarget.value)}
            maxLength={100}
          />
          <Button type="submit" disabled={!pathOf(newFolder ?? "")}>
            Create
          </Button>
        </Stack>
      </Modal>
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
const abbreviate = (name: string) => Array.from(name.trim()).slice(0, 2).join("");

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
  const [hidden] = useStoredSetting<string[]>({ key: HIDDEN_KEY, defaultValue: [] });
  const [order] = useStoredSetting<string[]>({ key: ORDER_KEY, defaultValue: [] });
  const views = dashboards.filter((d) => !d.isTemplate && !hidden.includes(d.id));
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
      <ScrollArea flex={1} w="100%" scrollbarSize={4}>
        <Stack gap={2} align="center">
          {buildTree(views, order).map(renderNode)}
        </Stack>
      </ScrollArea>
      <ActionIcon
        variant="subtle"
        color="gray"
        aria-label="Show views panel"
        title={`Show views panel (${MOD}+B)`}
        onClick={onExpand}
      >
        <IconLayoutSidebarLeftExpand size={16} />
      </ActionIcon>
    </Stack>
  );
};
