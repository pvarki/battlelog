import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Drawer,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useElementSize, useMergedRef } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconArrowBackUp, IconArrowForwardUp } from "@tabler/icons-react";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { getCompactor, GridLayout, type Layout } from "react-grid-layout";
import { absoluteStrategy } from "react-grid-layout/core";
import type { DashboardResponse, EventResponse, Widget } from "../api.ts";
import { api, dashboardsApi } from "../api.ts";
import { Placeholder } from "../components/Placeholder.tsx";
import { AddWidgetPanel } from "../dashboard/AddWidgetPanel.tsx";
import { DashboardWidgetsContext } from "../dashboard/DashboardWidgetsContext.ts";
import { duplicateWidget, isPendingCopy } from "../dashboard/duplicate.ts";
import { canvasRows, GRID_COLS, GRID_MARGIN, GRID_ROWS } from "../dashboard/grid.ts";
import {
  canRedo as historyCanRedo,
  canUndo as historyCanUndo,
  newHistory,
  record,
  type Snapshot,
  step,
} from "../dashboard/history.ts";
import {
  escapeRestoresMaximized,
  type MaximizedSlot,
  maximizedWidgetId,
} from "../dashboard/maximize.ts";
import { MobileSwitcher } from "../dashboard/MobileSwitcher.tsx";
import { setEditMode, toggleEditMode, useDoneHint, useEditMode } from "../dashboard/panel-state.ts";
import { placeAll } from "../dashboard/placement.ts";
import { rememberOpened } from "../dashboard/recent.ts";
import { finalizedConfig, getWidget } from "../dashboard/registry.ts";
import { SettingsMenu } from "../dashboard/SettingsMenu.tsx";
import { SettingsHeaderSlot } from "../dashboard/SettingsSubview.tsx";
import {
  currentTemplateEvents,
  TEMPLATE_TAG,
  templateEventsForWidgets,
  widgetEventPointers,
} from "../dashboard/transfer.ts";
import { folderOf, joinPath, nameProblem, splitPath } from "../dashboard/tree.ts";
import {
  DOC_STATUS_LABEL,
  type DocStatus,
  TemplateDocuments,
} from "../dashboard/useEventDocument.ts";
import { WidgetConfigPanel } from "../dashboard/WidgetConfigPanel.tsx";
import { WidgetWrapper } from "../dashboard/WidgetWrapper.tsx";
import { HelpButton } from "../guides/GuideHost.tsx";
import { useAutoGuide } from "../guides/store.ts";
import { useStoredSetting } from "../stored-setting.ts";
import { useWakeLock } from "../use-wake-lock.ts";
import { useIsMobile } from "../viewport.ts";

const route = getRouteApi("/d/$dashboardId");

const SAVE_DEBOUNCE_MS = 800;

// Widgets keep their chosen positions and cannot overlap.
const fixedCanvasCompactor = getCompactor(null, false, true);

// Shortcut hints are the only place edit-mode keys are discoverable.
const MOD = navigator.platform.includes("Mac") ? "\u2318" : "Ctrl+";

type PendingPatch = {
  name?: string;
  widgets?: Widget[];
  templateEvents?: DashboardResponse["templateEvents"];
};

export const DashboardPage = () => {
  const dashboard = route.useLoaderData();
  useWakeLock();
  useEffect(() => rememberOpened(dashboard.id), [dashboard.id]);
  // Phones get the switcher — one widget fullscreen, bottom bar to change.
  // No edit machinery mounts at all, so mobile editing is disabled by
  // construction, not by flags.
  const isMobile = useIsMobile();
  // Bumped to start the grid over, when the view was changed somewhere else.
  const [generation, setGeneration] = useState(0);
  if (isMobile) {
    return <MobileSwitcher key={`${dashboard.id}:${dashboard.version}`} dashboard={dashboard} />;
  }
  return (
    <DashboardGrid
      key={`${dashboard.id}:${generation}`}
      dashboard={dashboard}
      onStale={() => setGeneration((g) => g + 1)}
    />
  );
};

const DashboardGrid = ({
  dashboard,
  onStale,
}: {
  dashboard: DashboardResponse;
  onStale: () => void;
}) => {
  const router = useRouter();
  const [widgets, setWidgets] = useState<Widget[]>(dashboard.widgets);
  const [templateEvents, setTemplateEvents] = useState(dashboard.templateEvents);
  const [name, setName] = useState(dashboard.name);
  const [renaming, setRenaming] = useState(false);
  // The group is context above the view's own name.
  const { leaf, folder } = splitPath(name);
  const heading = (
    <Stack gap={0}>
      {folder && (
        <Text fz="xs" fw={600} c="dimmed" tt="uppercase" style={{ letterSpacing: "0.06em" }}>
          {folder}
        </Text>
      )}
      <Title order={3}>{leaf}</Title>
    </Stack>
  );
  // Same vocabulary a widget document uses, so a dashboard save and a widget
  // save read identically. `loading`/`unavailable` never occur here — the
  // router loader owns loading.
  const [saveState, setSaveState] = useState<DocStatus>("idle");
  const editMode = useEditMode();
  const doneHint = useDoneHint();
  // The first time edit mode opens on this browser, its guide walks through it.
  useAutoGuide("edit", editMode);
  // Undo covers *composition* — layout, widget config, add/remove, the name.
  // Widget content (note text, todo ticks, table cells) lives in its own event
  // chain via useEventDocument and is deliberately not undone here: a stray
  // Cmd-Z must never un-tick someone's checklist.
  //
  // `cursor` indexes the current state; a new edit truncates the redo tail.
  // `key` marks which gesture produced the top entry, so a drag or a run of
  // keystrokes collapses into one entry instead of dozens.
  //
  // ponytail: session-scoped. History dies with this mount — which is also
  // correct on 409, since the key={id}:{version} remount discards snapshots
  // that describe a document the server has moved past. Dashboards are a
  // mutable row (version is an optimistic token, not a chain), so there is no
  // server history to restore from; add a revisions table if recovering across
  // reloads ever matters.
  const history = useRef(newHistory({ name: dashboard.name, widgets: dashboard.widgets }));
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [configuringId, setConfiguringId] = useState<string | null>(null);
  const [settingsHeader, setSettingsHeader] = useState<HTMLElement | null>(null);
  /** The widget as its settings opened. */
  const openedSettings = useRef<Widget>(undefined);
  // Widgets just added, so they can animate into the slots chosen for them.
  // Never cleared: the CSS animation is one-shot per mount.
  const [enteringIds, setEnteringIds] = useState<string[]>([]);
  // What the Add widget panel last placed, for the message that goes with
  // several and its Undo.
  const [added, setAdded] = useState<{ ids: string[]; below: number } | null>(null);
  const [notice, setNotice] = useState(false);
  // Widgets whose settings have been opened from this browser: they stop asking.
  const [opened, setOpened] = useStoredSetting<string[]>({
    key: `battlelog.widgets-opened.${dashboard.id}`,
    defaultValue: [],
    getInitialValueInEffect: false,
  });
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const { ref: sizeRef, width, height } = useElementSize();
  const gridEl = useRef<HTMLDivElement>(null);
  const gridRef = useMergedRef(sizeRef, gridEl);
  // The widget filling the grid area. A view-only state: it never touches
  // `widgets`, so maximizing saves nothing and leaves no undo entry. The
  // widget stays mounted in its slot (CSS stretches it), so a map or document
  // keeps its state across the toggle.
  // `top` is the grid's scroll offset when it was maximized: the slot covers
  // what was on screen, and the grid stays pinned there until it is restored.
  const [maximizedSlot, setMaximizedSlot] = useState<MaximizedSlot | null>(null);
  const maximized = maximizedWidgetId(maximizedSlot, editMode, widgets);
  const toggleMaximize = (id: string) =>
    setMaximizedSlot((slot) =>
      slot?.id === id ? null : { id, top: gridEl.current?.scrollTop ?? 0 },
    );
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const version = useRef(dashboard.version);
  const pending = useRef<PendingPatch | null>(null);
  const saving = useRef(false);
  // What the server holds, as last seen, and the versions written from here.
  const serverWidgets = useRef(dashboard.widgets);
  const ownVersions = useRef(new Set<string>());

  // A queued edit or a redo must reuse the saved chains instead of forking them again.
  const settleCopies = (saved: Widget[]) => {
    const resolve = (items: Widget[]) =>
      items.map((w) => {
        if (!isPendingCopy(w)) return w;
        const copy = saved.find((item) => item.id === w.id);
        return copy ? { ...copy, layout: w.layout } : w;
      });
    setWidgets(resolve);
    if (pending.current?.widgets) pending.current.widgets = resolve(pending.current.widgets);
    for (const entry of history.current.entries) entry.widgets = resolve(entry.widgets);
  };

  // A new version arrives when the panel renames or moves this view: take in the
  // name and keep the widgets mounted, with whatever is typed in them. Only a
  // change to the widgets themselves starts over, as does a save that lost.
  const takeIn = useEffectEvent(() => {
    const incoming = dashboard.version;
    if (incoming === version.current || ownVersions.current.has(incoming)) return;
    if (saving.current || pending.current) return;
    if (JSON.stringify(dashboard.widgets) !== JSON.stringify(serverWidgets.current)) {
      onStale();
      return;
    }
    version.current = incoming;
    setTemplateEvents(dashboard.templateEvents);
    setName(dashboard.name);
    // Undo must not bring back the old name.
    history.current.entries = history.current.entries.map((e) => ({ ...e, name: dashboard.name }));
  });
  useEffect(() => takeIn(), [dashboard.version]);

  // Unmount with an unsent edit: fire it keepalive so navigation (or tab
  // close) can't silently drop the last change. If a save is in flight, its
  // loop drains `pending` on its own.
  useEffect(
    () => () => {
      clearTimeout(saveTimer.current);
      clearTimeout(savedTimer.current);
      if (pending.current && !saving.current) {
        fetch(`/api/v1/dashboards/${dashboard.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            version: version.current,
            ...pending.current,
          }),
        }).catch(() => {});
      }
    },
    [dashboard.id],
  );

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === "e") {
      e.preventDefault();
      onToggleEdit();
      return;
    }
    // Composition only changes in edit mode, so undo only lives there.
    if (!editMode) return;
    // Inside a text field Cmd-Z belongs to the field, not the dashboard.
    const target = e.target as HTMLElement | null;
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? "")) {
      return;
    }
    if (key === "z" && !e.shiftKey) {
      e.preventDefault();
      jump(-1);
    } else if ((key === "z" && e.shiftKey) || key === "y") {
      e.preventDefault();
      jump(1);
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Esc restores a maximized widget, unless the Esc is someone else's.
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (maximized && escapeRestoresMaximized(e, document)) setMaximizedSlot(null);
  });

  useEffect(() => {
    window.addEventListener("keydown", onEscape, { capture: true });
    return () => window.removeEventListener("keydown", onEscape, { capture: true });
  }, []);

  const withCurrentTemplateEvents = async (payload: PendingPatch): Promise<PendingPatch> => {
    if (!dashboard.isTemplate || !payload.widgets) return payload;
    const templateEvents = await currentTemplateEvents(
      payload.widgets,
      payload.templateEvents ?? [],
    );
    return { ...payload, templateEvents };
  };

  const clearTemplateTags = async (payload: PendingPatch): Promise<void> => {
    if (dashboard.isTemplate) return;
    const nextWidgets = payload.widgets ?? widgets;
    const pointers = widgetEventPointers(nextWidgets);
    if (pointers.length === 0) return;

    await Promise.all(
      pointers.map(async ({ eventId }) => {
        const res = await api.events[":eventId"].$get({ param: { eventId } });
        if (!res.ok) throw new Error(`event ${eventId}`);
        const event = await res.json();
        if (!event.tags?.includes(TEMPLATE_TAG)) return;
        const tags = event.tags.filter((tag) => tag !== TEMPLATE_TAG);
        const patch = await api.events[":eventId"].$patch({
          param: { eventId },
          json: { tags: tags.length ? tags : null },
        });
        if (!patch.ok) throw new Error(`event ${eventId}`);
      }),
    );
  };

  // One save in flight at a time: overlapping PATCHes would read a stale
  // version ref and self-409, discarding the user's own newer edit. The loop
  // drains `pending`, so edits made mid-save coalesce into the next PATCH.
  const runSave = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      while (pending.current) {
        const payload = pending.current;
        pending.current = null;
        setSaveState("saving");
        try {
          await clearTemplateTags(payload);
          const json = await withCurrentTemplateEvents(payload);
          const res = await dashboardsApi.dashboards[":dashboardId"].$patch({
            param: { dashboardId: dashboard.id },
            json: { version: version.current, ...json },
          });
          if (res.status === 200) {
            const saved = await res.json();
            if (payload.widgets?.some(isPendingCopy)) settleCopies(saved.widgets);
            version.current = saved.version;
            serverWidgets.current = saved.widgets;
            if (dashboard.isTemplate && !pending.current) setTemplateEvents(saved.templateEvents);
            ownVersions.current.add(saved.version);
            // The panel renames and moves by version, so it needs this one.
            void router.invalidate();
            setSaveState("saved");
            // A permanent "Saved" is noise on an ops display: fade to idle.
            clearTimeout(savedTimer.current);
            savedTimer.current = setTimeout(
              () => setSaveState((s) => (s === "saved" ? "idle" : s)),
              2000,
            );
          } else if (res.status === 409) {
            // Edited elsewhere: reload server state and start over from it.
            setSaveState("stale");
            void router.invalidate().then(onStale);
            return;
          } else if (res.status === 404) {
            // Deleted while we were away — a cached offline copy can outlive
            // its dashboard. Reloading routes to the not-found screen instead
            // of retrying a save that can never land.
            router.invalidate();
            return;
          } else {
            // HTTP error: keep the payload and retry on a timer. Waiting for the
            // user's next keystroke instead would leave "Save failed — retrying"
            // telling the truth only by accident.
            // ponytail: retries forever, even on a permanent 4xx — same ceiling
            // as useEventDocument. Cap it if a bad payload ever hot-loops.
            pending.current = { ...payload, ...(pending.current ?? {}) };
            setSaveState("error");
            saveTimer.current = setTimeout(runSave, 3000);
            return;
          }
        } catch {
          // Network blip: keep the newest unsaved state and retry shortly.
          pending.current = { ...payload, ...(pending.current ?? {}) };
          setSaveState("error");
          saveTimer.current = setTimeout(runSave, 3000);
          return;
        }
      }
    } finally {
      saving.current = false;
    }
  };

  const schedule = (patch: PendingPatch, saved?: EventResponse) => {
    const next = { ...pending.current, ...patch };
    // The keepalive flush sends the pending patch as-is, before the debounce runs.
    if (dashboard.isTemplate && (next.widgets || saved)) {
      next.templateEvents = templateEventsForWidgets(
        next.widgets ?? widgets,
        next.templateEvents ?? templateEvents,
        widgets,
        saved,
      );
      setTemplateEvents(next.templateEvents);
    }
    pending.current = next;
    setSaveState("waiting");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(runSave, SAVE_DEBOUNCE_MS);
  };

  const onToggleEdit = () => {
    setAdding(false);
    setAdded(null);
    setMaximizedSlot(null);
    toggleEditMode();
  };

  const syncHistoryFlags = () => {
    setCanUndo(historyCanUndo(history.current));
    setCanRedo(historyCanRedo(history.current));
  };

  const remember = (next: Snapshot, coalesceKey: string | null) => {
    record(history.current, next, coalesceKey);
    syncHistoryFlags();
  };

  // Undo/redo replay a snapshot as an ordinary forward save: the stored
  // document only ever moves forward, matching how events themselves work.
  const jump = (delta: number) => {
    const snapshot = step(history.current, delta);
    if (!snapshot) return;
    setWidgets(snapshot.widgets);
    // Or a redo would bring the drawer back with its widget, unasked.
    if (!snapshot.widgets.some((w) => w.id === configuringId)) setConfiguringId(null);
    setName(snapshot.name);
    schedule({ name: snapshot.name, widgets: snapshot.widgets });
    syncHistoryFlags();
  };

  const persist = (next: Widget[], coalesceKey: string | null = null) => {
    setWidgets(next);
    remember({ name, widgets: next }, coalesceKey);
    schedule({ widgets: next });
  };

  const rename = (value: string) => {
    setRenaming(false);
    const trimmed = value.trim();
    if (!trimmed || trimmed === leaf) return;
    const problem = nameProblem(folderOf(name), trimmed);
    if (problem) {
      notifications.show({ color: "warning", message: problem });
      return;
    }
    // Only the name is typed here; the view stays in its group.
    const next = joinPath(folderOf(name), trimmed);
    setName(next);
    remember({ name: next, widgets }, null);
    schedule({ name: next });
  };

  const onLayoutChange = (layout: Layout) => {
    const next = widgets.map((w) => {
      const item = layout.find((l) => l.i === w.id);
      return item ? { ...w, layout: { x: item.x, y: item.y, w: item.w, h: item.h } } : w;
    });
    // Fires on mount, after compaction no-ops, and twice per drag (once from
    // the drag-stop handler, once from the post-commit effect) — only persist
    // real moves. That also means one drag yields one history entry with no
    // coalescing needed. Field-wise compare: jsonb alphabetizes keys, so
    // stringify always differs.
    const moved = next.some((w, i) => {
      const prev = widgets[i]?.layout;
      return (
        !prev ||
        prev.x !== w.layout.x ||
        prev.y !== w.layout.y ||
        prev.w !== w.layout.w ||
        prev.h !== w.layout.h
      );
    });
    if (moved) persist(next);
  };

  useEffect(() => {
    if (enteringIds.length === 0) return;
    // Later: the grid positions the slot after this render, then takes 200ms to
    // grow, and until it has there is no room to scroll clear of the message.
    const timer = setTimeout(() => {
      // Bottom to top, so as much of the batch as fits is on screen and the
      // first of it always is.
      const slots = enteringIds.flatMap((id) => document.getElementById(`widget-slot-${id}`) ?? []);
      for (const slot of slots.sort((a, b) => b.offsetTop - a.offsetTop)) {
        slot.scrollIntoView({ block: "nearest" });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [enteringIds]);

  // The "N widgets added" message leaves by itself; the border is separate.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(false), 10_000);
    return () => clearTimeout(timer);
  }, [notice, added]);

  // Cmd-Z or Delete can take new widgets away again.
  const newIds = added?.ids.filter((id) => widgets.some((w) => w.id === id)) ?? [];
  const showNotice = notice && !!added && added.ids.length > 1 && newIds.length > 0;

  const place = (sizes: { w: number; h: number }[]) => {
    if (widgets.length + sizes.length > 50) {
      notifications.show({ color: "orange", message: "A view can contain up to 50 widgets." });
      return null;
    }
    return placeAll(
      widgets.map((w) => w.layout),
      sizes,
      GRID_COLS,
      canvasRows(widgets),
    );
  };

  const closePanel = () => {
    setAdding(false);
    addButton.current?.focus();
  };

  const addWidgets = (types: string[]) => {
    const descriptors = types.flatMap((type) => getWidget(type) ?? []);
    const placed = place(descriptors.map((d) => d.defaultSize));
    if (!placed) return;
    const next = descriptors.map((d, i) => ({
      id: crypto.randomUUID(),
      type: d.type,
      config: d.defaultConfig,
      layout: placed.slots[i]!,
    }));
    const ids: string[] = next.map((w) => w.id);
    closePanel();
    setEnteringIds(ids);
    setAdded({ ids, below: placed.below });
    setNotice(ids.length > 1);
    // One widget goes straight to its settings, which counts as having opened them.
    if (next.length === 1 && descriptors[0]!.ConfigForm) {
      openSettings(next[0]!);
    }
    persist([...widgets, ...next]);
  };

  const undoAdded = () => {
    persist(widgets.filter((w) => !added?.ids.includes(w.id)));
    setAdded(null);
  };

  // A document can take a moment to copy. Place it against the latest layout, if still mounted.
  const addCopy = useRef<((copy: Widget) => void) | null>(null);
  useEffect(() => {
    addCopy.current = (copy) => {
      const layout = place([copy.layout])?.slots[0];
      if (!layout) return;
      setEnteringIds([copy.id]);
      persist([...widgets, { ...copy, layout }]);
    };
    return () => {
      addCopy.current = null;
    };
  });

  const duplicate = async (widget: Widget) => {
    if (!place([widget.layout])) return;
    try {
      const copy = await duplicateWidget(widget, dashboard.templateEvents);
      addCopy.current?.(copy);
    } catch {
      notifications.show({ color: "danger", message: "Couldn't duplicate widget — try again" });
    }
  };

  const resetWidgetSize = (id: string) => {
    persist(
      widgets.map((w) => {
        const descriptor = getWidget(w.type);
        return w.id === id && descriptor
          ? { ...w, layout: { ...w.layout, ...descriptor.defaultSize } }
          : w;
      }),
    );
  };

  const resetWidgetConfig = (id: string) => {
    persist(
      widgets.map((w) => {
        const descriptor = getWidget(w.type);
        return w.id === id && descriptor ? { ...w, config: descriptor.defaultConfig } : w;
      }),
    );
  };

  const updateWidgetConfig = (id: string, config: unknown) => {
    // Two document IDs can arrive before React renders the first config change.
    const current = pending.current?.widgets ?? widgets;
    // Config forms fire per keystroke — collapse them into one undo step.
    persist(
      current.map((w) => (w.id === id ? { ...w, config } : w)),
      `config:${id}`,
    );
  };

  const openSettings = (widget: Widget) => {
    setAdding(false);
    openedSettings.current = widget;
    setConfiguringId(widget.id);
    setOpened((v) => (v.includes(widget.id) ? v : [...v, widget.id]));
  };

  const closeSettings = () => {
    // Only after an edit: just looking must not save the view or drop redo.
    if (configuring && configuring !== openedSettings.current) {
      const config = finalizedConfig(configuring, openedSettings.current);
      if (config !== configuring.config) updateWidgetConfig(configuring.id, config);
    }
    setConfiguringId(null);
  };

  const removeWidget = (id: string) => {
    if (configuringId === id) setConfiguringId(null);
    persist(widgets.filter((w) => w.id !== id));
  };

  const configuring = widgets.find((w) => w.id === configuringId) ?? null;
  const configuringDescriptor = configuring ? getWidget(configuring.type) : undefined;

  const rowHeight = Math.max(8, (height - (GRID_ROWS - 1) * GRID_MARGIN) / GRID_ROWS);

  const grid = (
    <DashboardWidgetsContext value={widgets}>
      <Box
        px="xs"
        py={2}
        h="calc(100dvh - 48px)"
        className="view-page"
        data-editing={editMode || undefined}
        style={{ display: "flex", flexDirection: "column" }}
      >
        <Group
          justify="space-between"
          mb={2}
          className="view-bar"
          data-editing={editMode || undefined}
        >
          <Group gap="xs">
            {renaming ? (
              <TextInput
                size="xs"
                w={260}
                defaultValue={leaf}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") rename(e.currentTarget.value);
                  if (e.key === "Escape") setRenaming(false);
                }}
                onBlur={(e) => rename(e.currentTarget.value)}
              />
            ) : editMode ? (
              <UnstyledButton
                onClick={() => setRenaming(true)}
                title="Rename view"
                aria-label={`Rename view ${leaf}`}
                style={{ cursor: "text" }}
              >
                {heading}
              </UnstyledButton>
            ) : (
              heading
            )}
            {dashboard.isTemplate && (
              <Badge variant="light" color="accent">
                Template
              </Badge>
            )}
            <Text
              c={saveState === "error" ? "danger.4" : "dimmed"}
              fz="xs"
              role="status"
              data-error={saveState === "error" || undefined}
            >
              {DOC_STATUS_LABEL[saveState]}
            </Text>
          </Group>
          {editMode && (
            <Text fz="sm" fw={600}>
              Edit mode active · forms and messages are not sent
            </Text>
          )}
          <Group gap="xs" data-tour="edit-toolbar">
            <HelpButton guide={editMode ? "edit" : "basics"} movable editing={editMode} />
            {editMode && (
              <>
                <ActionIcon
                  variant="default"
                  size="input-sm"
                  aria-label="Undo"
                  title={`Undo (${MOD}Z)`}
                  disabled={!canUndo}
                  onClick={() => jump(-1)}
                >
                  <IconArrowBackUp size={18} stroke={1.5} />
                </ActionIcon>
                <ActionIcon
                  variant="default"
                  size="input-sm"
                  aria-label="Redo"
                  title={`Redo (${MOD}\u21E7Z)`}
                  disabled={!canRedo}
                  onClick={() => jump(1)}
                >
                  <IconArrowForwardUp size={18} stroke={1.5} />
                </ActionIcon>
              </>
            )}
            {editMode && (
              <Button
                ref={addButton}
                variant="default"
                aria-expanded={adding}
                data-add-widget
                onClick={() => setAdding((v) => !v)}
                styles={
                  adding
                    ? {
                        root: {
                          backgroundColor: "var(--mantine-color-dark-5)",
                          borderColor: "var(--mantine-color-accent-4)",
                        },
                      }
                    : undefined
                }
              >
                Add widget
              </Button>
            )}
            <Tooltip
              label="Press Done to save or send"
              opened={doneHint && editMode}
              position="bottom-end"
              withArrow
            >
              <Button
                className={doneHint ? "done-hint" : undefined}
                variant={editMode ? "white" : "default"}
                onClick={onToggleEdit}
                title={`Toggle edit mode (${MOD}E)`}
              >
                {editMode ? "Done" : "Edit"}
              </Button>
            </Tooltip>
            <SettingsMenu variant="default" guide={editMode ? "edit" : "basics"} />
          </Group>
        </Group>

        <Box flex={1} mih={0} pos="relative" style={{ display: "flex", flexDirection: "column" }}>
          <Box
            ref={gridRef}
            flex={1}
            mih={0}
            // A maximized widget fills exactly the visible grid area.
            style={{
              overflow: maximized ? "hidden" : "auto",
              "--grid-visible-h": `${height}px`,
              "--grid-scroll-top": `${maximizedSlot?.top ?? 0}px`,
            }}
            // overflow:hidden still scrolls from code (a widget's scrollIntoView),
            // which would slide the maximized slot out of view: pin it back.
            onScroll={(e) => {
              if (maximized && maximizedSlot) e.currentTarget.scrollTop = maximizedSlot.top;
            }}
          >
            {width > 0 && height > 0 && (
              <GridLayout
                width={width}
                autoSize
                layout={widgets.map((w) => ({
                  i: w.id,
                  ...w.layout,
                  minW: getWidget(w.type)?.minSize.w,
                  minH: getWidget(w.type)?.minSize.h,
                }))}
                gridConfig={{
                  cols: GRID_COLS,
                  rowHeight,
                  margin: [GRID_MARGIN, GRID_MARGIN],
                  containerPadding: [0, 0],
                }}
                compactor={fixedCanvasCompactor}
                // Place widgets with top/left, not a CSS transform. A transform
                // makes each widget the containing block of `position: fixed`,
                // so the spreadsheet's popups (positioned against the viewport)
                // landed offset by the widget's place on the canvas.
                positionStrategy={absoluteStrategy}
                dragConfig={{ enabled: editMode, handle: ".widget-drag-handle" }}
                resizeConfig={{ enabled: editMode }}
                onLayoutChange={onLayoutChange}
              >
                {widgets.map((w) => (
                  // The margin keeps a scrolled-to widget clear of the message.
                  <div
                    key={w.id}
                    id={`widget-slot-${w.id}`}
                    className={w.id === maximized ? "widget-slot-maximized" : undefined}
                    style={{ scrollMarginBottom: 72 }}
                  >
                    {isPendingCopy(w) ? (
                      <Text role="status" p="xs">
                        Copying widget…
                      </Text>
                    ) : (
                      <WidgetWrapper
                        instance={w}
                        editMode={editMode}
                        dashboardIsTemplate={dashboard.isTemplate}
                        onConfigure={() => openSettings(w)}
                        onRemove={() => removeWidget(w.id)}
                        onDuplicate={() => duplicate(w)}
                        onResetSize={() => resetWidgetSize(w.id)}
                        onResetConfig={() => resetWidgetConfig(w.id)}
                        onUpdateConfig={(config) => updateWidgetConfig(w.id, config)}
                        entering={enteringIds.includes(w.id)}
                        isNew={editMode && newIds.includes(w.id) && !opened.includes(w.id)}
                        settingsOpened={opened.includes(w.id)}
                        maximized={w.id === maximized}
                        onToggleMaximize={() => toggleMaximize(w.id)}
                      />
                    )}
                  </div>
                ))}
              </GridLayout>
            )}
            {widgets.length === 0 &&
              (editMode ? (
                <Placeholder
                  title="No widgets yet"
                  detail="Add widgets to build this screen."
                  action={
                    adding ? undefined : { label: "Add widget", onClick: () => setAdding(true) }
                  }
                />
              ) : (
                <Placeholder
                  title="Empty view"
                  detail="Widgets are placed in edit mode — clocks, event feeds, status boards, forms."
                  action={{ label: "Edit", onClick: () => setEditMode(true) }}
                />
              ))}
            {/* Room to scroll the lowest widgets above the message. */}
            {showNotice && added.below > 0 && <Box h={72} />}
          </Box>
          {editMode && adding && <AddWidgetPanel onAdd={addWidgets} onClose={closePanel} />}
          {showNotice && (
            <Paper
              withBorder
              shadow="md"
              p="sm"
              bg="dark.5"
              pos="absolute"
              bottom={8}
              left="50%"
              w="max-content"
              style={{ transform: "translateX(-50%)", zIndex: 90 }}
            >
              <Group gap="lg" wrap="nowrap">
                <Text fz="sm" role="status">
                  {newIds.length} widget{newIds.length === 1 ? "" : "s"} added
                  {added.below === 0
                    ? ""
                    : added.below < added.ids.length
                      ? ", some below"
                      : " below"}
                  . Drag to move, drag a corner to resize.
                </Text>
                <Button variant="subtle" color="accent" size="compact-sm" onClick={undoAdded}>
                  Undo
                </Button>
              </Group>
            </Paper>
          )}
        </Box>

        <Drawer
          opened={!!configuring}
          onClose={closeSettings}
          position="right"
          title={
            <>
              <span ref={setSettingsHeader} className="settings-header-slot" />
              <span className="settings-header-default">
                {configuring ? `${configuringDescriptor?.name ?? configuring.type} settings` : ""}
              </span>
            </>
          }
        >
          {configuring && configuringDescriptor && (
            <SettingsHeaderSlot value={settingsHeader}>
              <WidgetConfigPanel
                // Each widget's settings start at their first view.
                key={configuring.id}
                widget={configuring}
                descriptor={configuringDescriptor}
                onChange={(next) => updateWidgetConfig(configuring.id, next)}
              />
            </SettingsHeaderSlot>
          )}
        </Drawer>
      </Box>
    </DashboardWidgetsContext>
  );
  return dashboard.isTemplate ? (
    <TemplateDocuments value={{ events: templateEvents, onSaved: (row) => schedule({}, row) }}>
      {grid}
    </TemplateDocuments>
  ) : (
    grid
  );
};
