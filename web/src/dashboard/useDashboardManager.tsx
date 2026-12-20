import {
  ActionIcon,
  Anchor,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FileButton,
  Group,
  Menu,
  Modal,
  NativeSelect,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconClipboardCopy,
  IconCopy,
  IconDots,
  IconDownload,
  IconFileImport,
  IconPencil,
  IconPlus,
  IconSearch,
  IconStack2,
  IconTemplate,
  IconTrash,
} from "@tabler/icons-react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState, useTransition } from "react";
import type { DashboardResponse } from "../api.ts";
import { api, dashboardsApi } from "../api.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Placeholder } from "../components/Placeholder.tsx";
import { useStoredSetting } from "../stored-setting.ts";
import { formatDateTime } from "../time.ts";
import { LayoutThumbnail } from "./LayoutThumbnail.tsx";
import { FOLDERS_KEY } from "./nav-prefs.ts";
import {
  exportFilename,
  forkWidgets,
  parseDashboardImport,
  templateEventFor,
  toExportJson,
  widgetEventPointers,
} from "./transfer.ts";
import {
  buildTree,
  collectItemIds,
  folderOf,
  folderPaths,
  groupFromLabel,
  groupLabel,
  joinPath,
  nameProblem,
  splitPath,
  type TreeNode,
} from "./tree.ts";

/** Matches the server's cap, so the field can't compose a body the API rejects. */
const DESCRIPTION_MAX = 280;

const widgetCount = (n: number) => `${n} widget${n === 1 ? "" : "s"}`;

// Above this many templates, eyeballing the list stops working and it gets a
// search box. Below it, the box is one more thing to read for no gain.
const SEARCH_FROM = 6;

// Roughly six cards; past that the list scrolls instead of the dialog.
const TEMPLATE_LIST_MAX_H = 330;

const matchesQuery = (d: DashboardResponse, query: string): boolean => {
  const q = query.trim().toLowerCase();
  return (
    !q || d.name.toLowerCase().includes(q) || (d.description?.toLowerCase().includes(q) ?? false)
  );
};

/**
 * What the details modal is currently for. Every one of the four asks for a name
 * and a description; only the submit differs. `edit` and `saveTemplate` hold an
 * id rather than the row so submit reads the version the list currently has — a
 * retry after a 409 would otherwise resend the stale one forever.
 */
type DetailsTarget =
  | { kind: "new" }
  | { kind: "fromTemplate" }
  | { kind: "saveTemplate"; id: string }
  | { kind: "edit"; id: string }
  | null;

const DETAILS_TITLE: Record<NonNullable<DetailsTarget>["kind"], string> = {
  new: "New view",
  fromTemplate: "New view from template",
  saveTemplate: "Save as template",
  edit: "Edit name and description",
};

const DETAILS_NAME_HINT: Record<NonNullable<DetailsTarget>["kind"], string | undefined> = {
  new: undefined,
  fromTemplate: "Yours to choose — it does not have to match the template.",
  saveTemplate:
    "Template names must be unique; they are how a deployed template is matched on restart.",
  edit: undefined,
};

/** The create-request shape the batch endpoint accepts, one per dashboard. */
type NewDashboard = {
  name: string;
  description: string | null;
  isTemplate?: boolean;
  widgets: DashboardResponse["widgets"];
  templateEvents?: DashboardResponse["templateEvents"];
};

/**
 * Create, rename, duplicate, export, import and delete — everything that
 * manages the dashboard list, as pieces the side panel places: the New menu,
 * a per-row menu, and the dialogs those open (render `modals` once).
 */
export const useDashboardManager = (all: DashboardResponse[]) => {
  const navigate = useNavigate();
  const router = useRouter();
  const [creating, startCreate] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<DetailsTarget>(null);
  const [templateIds, setTemplateIds] = useState<string[]>([]);
  // Only meaningful for a single selected template: the name/description fields
  // stay folded until the user opts into renaming that one copy.
  const [renaming, setRenaming] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateQuery, setTemplateQuery] = useState("");
  // The group picked in the details dialog. For a template it is what was typed.
  const [group, setGroup] = useState("");
  const [emptyFolders] = useStoredSetting<string[]>({ key: FOLDERS_KEY, defaultValue: [] });
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DashboardResponse | null>(null);

  const templates = all.filter((d) => d.isTemplate);
  const shownTemplates = templates.filter((t) => matchesQuery(t, templateQuery));
  const searchable = templates.length > SEARCH_FROM;
  const templateFolders = folderPaths(templates.map((t) => t.name));
  const viewNames = all.filter((d) => !d.isTemplate).map((d) => d.name);
  const viewGroups = [...new Set([...folderPaths(viewNames), ...emptyFolders])].sort();

  // Navigation alone keeps the root loader's list: the side panel only refetches when invalidated.
  const openCreated = async (dashboardId: string) => {
    await router.invalidate();
    await navigate({ to: "/d/$dashboardId", params: { dashboardId } });
  };

  // One create path for the whole UI: the server's batch endpoint takes a list,
  // creates them in a single transaction, and returns the created rows. A
  // failure keeps the modal open with a fixable message (clearing any stale one
  // first) rather than throwing a name collision at the route error boundary,
  // which is not a fixable screen. Returns null once the error is shown.
  const postBatch = async (items: NewDashboard[]): Promise<DashboardResponse[] | null> => {
    setError(null);
    const res = await dashboardsApi.dashboards.batch.$post({ json: { items } });
    if (res.status === 409) {
      setError((await res.json()).error);
      return null;
    }
    if (!res.ok) {
      setError(`Couldn't create ${items.length === 1 ? "it" : "them"} (${res.status}) — try again`);
      return null;
    }
    return (await res.json()).created;
  };

  const create = (json: NewDashboard) =>
    startCreate(async () => {
      const created = await postBatch([json]);
      if (!created) return;
      setTarget(null);
      // A template is a shelf item, not somewhere to go: stay on the list.
      if (json.isTemplate) {
        await router.invalidate();
        return;
      }
      const row = created[0];
      if (row) await openCreated(row.id);
    });

  // One view opens straight into it, as single import always has; several belong
  // together in the list, so stay and announce the count.
  const createFromTemplates = (items: NewDashboard[]) =>
    startCreate(async () => {
      const created = await postBatch(items);
      if (!created) return;
      setTarget(null);
      const only = created.length === 1 ? created[0] : undefined;
      if (only) {
        await openCreated(only.id);
        return;
      }
      await router.invalidate();
      notifications.show({ color: "success", message: `Created ${created.length} views` });
    });

  // All list mutations funnel through here: surface failures (a silent no-op
  // delete reads as "the app is broken") and block double-clicks while one
  // is in flight. Reload the list either way — after a failure too, so a
  // retry works from the version the server actually holds.
  const mutate = async (label: string, fn: () => Promise<{ ok: boolean }>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) throw new Error(label);
      setError(null);
    } catch {
      setError(`${label} failed — try again`);
    } finally {
      await router.invalidate();
      setBusy(false);
    }
  };

  const open = (next: DetailsTarget, name: string, description: string | null) => {
    setForm({ name, description: description ?? "" });
    setError(null);
    setTarget(next);
  };

  const openNew = () => {
    setTemplateIds([]);
    setGroup("");
    open({ kind: "new" }, "", null);
  };

  // Opens with nothing ticked: the user picks templates or whole folders, and
  // the count on Create reflects exactly what they chose. Renaming stays folded.
  const openFromTemplate = () => {
    if (templates.length === 0) return;
    setTemplateQuery("");
    setTemplateIds([]);
    setRenaming(false);
    open({ kind: "fromTemplate" }, "", null);
  };

  // Naming the template here is the point: reusing the dashboard's name is what
  // made a second save collide with the first and report an unfixable failure.
  // The group gets its own field; the name field holds only the template's own name.
  const openSaveTemplate = (d: DashboardResponse) => {
    setGroup(groupLabel(folderOf(d.name)));
    open({ kind: "saveTemplate", id: d.id }, splitPath(d.name).leaf, d.description);
  };

  // The selection drives everything the template modal offers: a lone pick keeps
  // today's rename affordance, many at once each keep their own name and path.
  // `renameActive` is the one guard — renaming only ever applies to a lone pick.
  const selected = templates.filter((t) => templateIds.includes(t.id));
  const single = selected.length === 1 ? selected[0] : undefined;
  const renameActive = Boolean(single) && renaming;

  // Toggles leave `renaming` alone: a name typed for one pick survives an
  // accidental extra tick (it just folds away while many are selected) and
  // reappears if the selection drops back to one.
  const toggleTemplate = (id: string) =>
    setTemplateIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  // A folder's checkbox owns its whole subtree: tick to add every template under
  // it, untick to clear them, leaving picks outside the folder untouched.
  const toggleFolder = (ids: string[], checked: boolean) => {
    setTemplateIds((current) => {
      const without = current.filter((id) => !ids.includes(id));
      return checked ? [...without, ...ids] : without;
    });
  };

  // Renaming opens from the one selected template, so the folded fields appear
  // pre-filled with exactly what Create would otherwise use.
  const startRenaming = () => {
    if (!single) return;
    setGroup(folderOf(single.name));
    setForm({ name: splitPath(single.name).leaf, description: single.description ?? "" });
    setRenaming(true);
  };

  const openEdit = (d: DashboardResponse) => {
    setGroup(folderOf(d.name));
    open({ kind: "edit", id: d.id }, splitPath(d.name).leaf, d.description);
  };

  const named = target?.kind !== "fromTemplate" || renameActive;
  // A template's group can be typed, so it can be new; an old deeper one reads with "›".
  const templateGroup = groupFromLabel(group, [...templateFolders, ...viewGroups]);
  const nameError = named
    ? nameProblem(target?.kind === "saveTemplate" ? templateGroup : group, form.name.trim())
    : null;
  const groupError =
    target?.kind === "saveTemplate" && group.includes("/") ? "A group can't contain /." : null;
  const invalid = Boolean(nameError || groupError);

  const submitDetails = () => {
    if (!target || invalid) return;
    if (target.kind === "fromTemplate") {
      if (selected.length === 0) return;
      // Rename only applies to a lone selection; otherwise every copy keeps the
      // template's own name (full path), so copying a folder recreates it.
      const renamed = form.name.trim();
      if (renameActive && !renamed) return;
      createFromTemplates(
        selected.map((t) => ({
          name: renameActive ? joinPath(group, renamed) : t.name,
          description: renameActive ? form.description.trim() || null : t.description,
          // Documents come only from the snapshots; a pointer left in the
          // template's widgets would make the copy write into the template's.
          widgets: forkWidgets(t.widgets),
          templateEvents: t.templateEvents,
        })),
      );
      return;
    }
    const name = form.name.trim();
    if (!name) return;
    // One truth for "no description": null. An empty string would render the
    // same but make every reader test two cases.
    const description = form.description.trim() || null;
    if (target.kind === "new") {
      create({ name: joinPath(group, name), description, widgets: [] });
      return;
    }
    const current = all.find((d) => d.id === target.id);
    if (!current) return;
    if (target.kind === "saveTemplate") {
      create({
        name: joinPath(templateGroup, name),
        description,
        isTemplate: true,
        // Without this every dashboard made from the template would write into
        // the *source* board's notes and checklists, not its own.
        widgets: forkWidgets(current.widgets),
      });
      return;
    }
    void mutate("Save", async () => {
      const res = await dashboardsApi.dashboards[":dashboardId"].$patch({
        param: { dashboardId: current.id },
        json: { version: current.version, name: joinPath(group, name), description },
      });
      if (res.ok) setTarget(null);
      return res;
    });
  };

  const remove = (d: DashboardResponse) =>
    void mutate("Delete", () =>
      dashboardsApi.dashboards[":dashboardId"].$delete({ param: { dashboardId: d.id } }),
    );

  const duplicate = (source: DashboardResponse) =>
    mutate("Duplicate", () =>
      dashboardsApi.dashboards.$post({
        json: {
          name: `${source.name} (copy)`,
          description: source.description,
          widgets: source.widgets,
        },
      }),
    );

  const download = (d: DashboardResponse) => {
    const url = URL.createObjectURL(new Blob([toExportJson(d)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFilename(d.name);
    a.click();
    // Revoking in the same tick can cancel the download before it starts.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const exportJsonWithCurrentDocuments = async (d: DashboardResponse): Promise<string> => {
    const pointers = widgetEventPointers(d.widgets);
    if (pointers.length === 0) return toExportJson(d);

    const templateEvents = await Promise.all(
      pointers.map(async (pointer) => {
        const res = await api.events[":eventId"].$get({ param: { eventId: pointer.eventId } });
        if (!res.ok) throw new Error(`event ${pointer.eventId}`);
        return templateEventFor(pointer, await res.json());
      }),
    );
    return toExportJson({ ...d, templateEvents });
  };

  // navigator.clipboard rejects outside a secure context — say so rather than
  // letting the menu item look like it did nothing.
  const copy = async (d: DashboardResponse) => {
    let json: string;
    try {
      json = await exportJsonWithCurrentDocuments(d);
    } catch {
      notifications.show({
        color: "danger",
        message: "Couldn't copy JSON — one of the widget documents could not be loaded",
      });
      return;
    }

    navigator.clipboard.writeText(json).then(
      () =>
        notifications.show({
          color: "success",
          message: `Copied “${splitPath(d.name).leaf}” JSON to clipboard`,
        }),
      () =>
        notifications.show({
          color: "danger",
          message: "Clipboard unavailable — use Download JSON instead",
        }),
    );
  };

  // Own error state (not `mutate`'s): a rejected file is expected input here,
  // and the message belongs next to the textarea the user can fix.
  const runImport = () => {
    const parsed = parseDashboardImport(importText);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    setImportError(null);
    startCreate(async () => {
      const res = await dashboardsApi.dashboards.$post({ json: parsed.value });
      if (!res.ok) {
        setImportError(`Rejected by the server (${res.status}) — not a valid view export`);
        return;
      }
      const created = await res.json();
      setImportOpen(false);
      setImportText("");
      await openCreated(created.id);
    });
  };

  const rowMenu = (d: DashboardResponse, extra?: ReactNode) => (
    <Menu position="bottom-end" shadow="md">
      <Menu.Target>
        <ActionIcon
          className="nav-reveal"
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={`Actions for ${splitPath(d.name).leaf}`}
          title="Actions"
        >
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {extra}
        {!d.isTemplate && (
          <>
            {/* Templates are keyed by name for seeding, so renaming one would
                let the next boot re-seed it as a second template. */}
            <Menu.Item
              leftSection={<IconPencil size={14} />}
              disabled={busy}
              onClick={() => openEdit(d)}
            >
              Edit name and description
            </Menu.Item>
            <Menu.Item
              leftSection={<IconTemplate size={14} />}
              disabled={busy}
              onClick={() => openSaveTemplate(d)}
            >
              Save as template
            </Menu.Item>
            <Menu.Item
              leftSection={<IconCopy size={14} />}
              disabled={busy}
              onClick={() => duplicate(d)}
            >
              Duplicate
            </Menu.Item>
          </>
        )}
        {d.isTemplate && (
          <Menu.Item
            leftSection={<IconPencil size={14} />}
            onClick={() =>
              navigate({
                to: "/d/$dashboardId",
                params: { dashboardId: d.id },
              })
            }
          >
            Edit template
          </Menu.Item>
        )}
        <Menu.Item leftSection={<IconDownload size={14} />} onClick={() => download(d)}>
          Download JSON
        </Menu.Item>
        <Menu.Item leftSection={<IconClipboardCopy size={14} />} onClick={() => copy(d)}>
          Copy JSON
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          color="danger"
          leftSection={<IconTrash size={14} />}
          disabled={busy}
          onClick={() => setPendingDelete(d)}
        >
          Delete{d.isTemplate ? " template" : ""}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );

  const row = (d: DashboardResponse) => (
    <Paper key={d.id} withBorder p="sm">
      <Group wrap="nowrap" align="center" gap="sm">
        <LayoutThumbnail widgets={d.widgets} />
        <RowInfo dashboard={d} />
        {rowMenu(d)}
      </Group>
    </Paper>
  );

  // The panel's create actions. A template is a starting point, not a place
  // you can go — so it belongs with creating, not in a list beside the real views.
  const actions = [
    { label: "Add empty", Icon: IconPlus, run: openNew },
    // One action rather than the template list inline: the picker has room to
    // say what each template contains.
    ...(templates.length > 0
      ? [{ label: "Add from template", Icon: IconTemplate, run: openFromTemplate }]
      : []),
    { label: "Import", Icon: IconFileImport, run: () => setImportOpen(true) },
    ...(templates.length > 0
      ? [
          {
            label: "Manage templates",
            Icon: IconStack2,
            run: () => {
              setTemplateQuery("");
              setTemplatesOpen(true);
            },
          },
        ]
      : []),
  ];

  const errorText = error && !target && (
    <Text c="danger.4" fz="xs" role="status">
      {error}
    </Text>
  );

  // Templates group into folders by the "/" in their names, the same tree the
  // side panel draws for views. The tree is built from ALL templates so a
  // folder's checkbox owns its whole subtree even while a search hides some of
  // it — otherwise ticking a folder under a filter would quietly miss the
  // hidden members. The search only hides rows from view (`shownIds`).
  const templateById = new Map(templates.map((t) => [t.id, t] as const));
  const shownIds = new Set(shownTemplates.map((t) => t.id));
  const templateTree = buildTree(templates.map((t) => ({ id: t.id, name: t.name })));

  const renderTemplateNode = (node: TreeNode, depth = 0): ReactNode => {
    if (node.kind === "folder") {
      const ids = collectItemIds(node);
      // Hide a folder whose every member is filtered out, but keep its full id
      // set for the checkbox so select-all and tri-state count hidden members.
      if (!ids.some((id) => shownIds.has(id))) return null;
      const chosen = ids.filter((id) => templateIds.includes(id)).length;
      return (
        <Stack key={`folder:${node.path}`} gap="xs">
          <Checkbox
            pl={depth * 24}
            checked={chosen === ids.length}
            indeterminate={chosen > 0 && chosen < ids.length}
            onChange={(e) => toggleFolder(ids, e.currentTarget.checked)}
            label={
              <Text fz="sm" fw={600}>
                {node.name}{" "}
                <Text span c="dimmed" fw={400}>
                  ({ids.length})
                </Text>
              </Text>
            }
          />
          {node.children.map((child) => renderTemplateNode(child, depth + 1))}
        </Stack>
      );
    }
    const t = templateById.get(node.id);
    if (!t || !shownIds.has(t.id)) return null;
    return (
      <Checkbox
        key={node.id}
        pl={depth * 24}
        checked={templateIds.includes(t.id)}
        onChange={() => toggleTemplate(t.id)}
        style={{ width: "100%" }}
        styles={{ labelWrapper: { flex: 1, minWidth: 0 } }}
        label={
          <Group wrap="nowrap" align="center" gap="sm">
            <LayoutThumbnail widgets={t.widgets} />
            <Box mih={0} style={{ flex: 1 }}>
              <Text fz="sm" fw={500} truncate>
                {node.name}
              </Text>
              <Text fz="xs" c="dimmed" lineClamp={1}>
                {t.description
                  ? `${widgetCount(t.widgets.length)} · ${t.description}`
                  : widgetCount(t.widgets.length)}
              </Text>
            </Box>
          </Group>
        }
      />
    );
  };

  const modals = (
    <>
      <Modal
        opened={target !== null}
        onClose={() => setTarget(null)}
        title={target ? DETAILS_TITLE[target.kind] : ""}
        // The template picker holds a folder tree, so it gets the roomiest
        // preset; a bare name/description stays compact.
        size={target?.kind === "fromTemplate" ? "xl" : "md"}
      >
        {/* Enter submits from anywhere in the dialog (a checkbox, the search
            box, the name field) except inside the multi-line description. */}
        <Stack
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "TEXTAREA") {
              submitDetails();
            }
          }}
        >
          {target?.kind === "fromTemplate" && (
            <>
              <Box>
                <Text fz="sm" fw={500}>
                  Templates
                </Text>
                <Text fz="xs" c="dimmed">
                  Tick templates or a whole group. Each becomes a view copying its widgets and
                  layout — editing a copy never changes the template.
                </Text>
              </Box>
              {searchable && (
                <TextInput
                  placeholder="Search templates"
                  leftSection={<IconSearch size={16} />}
                  data-autofocus
                  value={templateQuery}
                  onChange={(e) => setTemplateQuery(e.currentTarget.value)}
                />
              )}
              {/* Bounded, so the rename link and Create button stay put however
                  many templates there are — the modal caps at the viewport. */}
              <Box mah={TEMPLATE_LIST_MAX_H} style={{ overflowY: "auto" }}>
                <Stack gap="xs">
                  {templateTree.map((node) => renderTemplateNode(node))}
                  {shownTemplates.length === 0 && (
                    <Placeholder
                      title="No matching template"
                      detail={`No template name or description contains “${templateQuery}”.`}
                    />
                  )}
                </Stack>
              </Box>
              {single && !renaming && (
                <Button variant="subtle" size="compact-xs" w="fit-content" onClick={startRenaming}>
                  Change name & description
                </Button>
              )}
            </>
          )}
          {target?.kind === "saveTemplate" && (
            <Autocomplete
              label="Group"
              description="Pick a group or type a new one; leave empty for none."
              placeholder="No group"
              data={templateFolders.map(groupLabel)}
              value={group}
              onChange={setGroup}
              error={groupError}
              maxLength={100}
            />
          )}
          {named && target?.kind !== "saveTemplate" && (
            <NativeSelect
              label="Group"
              data={[
                { value: "", label: "No group" },
                // A template's own group may be one no view is in yet.
                ...[...new Set([...viewGroups, ...(group ? [group] : [])])].map((g) => ({
                  value: g,
                  label: groupLabel(g),
                })),
              ]}
              value={group}
              onChange={(e) => setGroup(e.currentTarget.value)}
            />
          )}
          {named && (
            <>
              <TextInput
                label="Name"
                description={DETAILS_NAME_HINT[target?.kind ?? "new"]}
                data-autofocus
                value={form.name}
                error={nameError}
                onChange={(e) => setForm({ ...form, name: e.currentTarget.value })}
                maxLength={100}
              />
              <Textarea
                label="Description"
                description="Shown in the views list — what this view is for, so near-identical names stay apart."
                autosize
                minRows={2}
                maxRows={5}
                maxLength={DESCRIPTION_MAX}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.currentTarget.value })}
              />
            </>
          )}
          {error && (
            <Text c="danger.4" fz="sm" role="status">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button
              onClick={submitDetails}
              loading={creating || busy}
              disabled={
                invalid ||
                (target?.kind === "fromTemplate"
                  ? selected.length === 0 || (renameActive && !form.name.trim())
                  : !form.name.trim())
              }
            >
              {target?.kind === "edit"
                ? "Save"
                : target?.kind === "fromTemplate" && selected.length > 1
                  ? `Create ${selected.length} views`
                  : "Create"}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        title="Templates"
        size="lg"
      >
        <Stack gap="xs">
          <Text c="dimmed" fz="sm">
            A template is a starting point, not a view. Pick one under New to make a copy — editing
            that copy never changes the template. Templates deployed with the server are restored on
            restart.
          </Text>
          {searchable && (
            <TextInput
              placeholder="Search templates"
              leftSection={<IconSearch size={16} />}
              value={templateQuery}
              onChange={(e) => setTemplateQuery(e.currentTarget.value)}
            />
          )}
          {shownTemplates.map(row)}
          {shownTemplates.length === 0 && (
            <Placeholder
              title="No matching template"
              detail={`No template name or description contains “${templateQuery}”.`}
            />
          )}
        </Stack>
      </Modal>

      <Modal opened={importOpen} onClose={() => setImportOpen(false)} title="Import view" size="lg">
        <Stack>
          <Text c="dimmed" fz="sm">
            Layout and widget settings are restored. Contents that live in the event log don't
            travel with the file — those widgets arrive empty and start a fresh chain on first edit.
          </Text>
          <Group>
            <FileButton
              accept="application/json,.json"
              onChange={async (file) => {
                if (!file) return;
                setImportError(null);
                setImportText(await file.text());
              }}
            >
              {(props) => (
                <Button variant="default" {...props}>
                  Choose file…
                </Button>
              )}
            </FileButton>
          </Group>
          <Textarea
            label="or paste exported JSON"
            autosize
            minRows={6}
            maxRows={16}
            value={importText}
            onChange={(e) => setImportText(e.currentTarget.value)}
          />
          {importError && (
            <Text c="danger.4" fz="sm" role="status">
              {importError}
            </Text>
          )}
          <Group justify="flex-end">
            <Button onClick={runImport} loading={creating} disabled={!importText.trim()}>
              Import
            </Button>
          </Group>
        </Stack>
      </Modal>

      <ConfirmDialog
        opened={pendingDelete !== null}
        title={`Delete ${pendingDelete?.isTemplate ? "template" : "view"} "${splitPath(pendingDelete?.name ?? "").leaf}"?`}
        confirmLabel="Delete"
        onConfirm={() => pendingDelete && remove(pendingDelete)}
        onClose={() => setPendingDelete(null)}
      >
        {splitPath(pendingDelete?.name ?? "").folder &&
          `In group ${splitPath(pendingDelete?.name ?? "").folder}. `}
        This cannot be undone.
      </ConfirmDialog>
    </>
  );

  return { actions, creating, rowMenu, modals, errorText };
};

const RowInfo = ({ dashboard }: { dashboard: DashboardResponse }) => (
  <Box mih={0} style={{ flex: 1 }}>
    {dashboard.isTemplate ? (
      <Text>{splitPath(dashboard.name).leaf}</Text>
    ) : (
      <Anchor
        renderRoot={(props) => (
          <Link to="/d/$dashboardId" params={{ dashboardId: dashboard.id }} {...props} />
        )}
      >
        {splitPath(dashboard.name).leaf}
      </Anchor>
    )}
    {dashboard.description && (
      <Text fz="xs" lineClamp={2} title={dashboard.description}>
        {dashboard.description}
      </Text>
    )}
    <Text c="dimmed" fz="xs">
      {splitPath(dashboard.name).folder && `${splitPath(dashboard.name).folder} · `}
      {widgetCount(dashboard.widgets.length)} · updated {formatDateTime(dashboard.updatedAt)}
    </Text>
  </Box>
);
