import { ActionIcon, Box, Group, Indicator, Loader, Menu, Paper, Stack, Text } from "@mantine/core";
import { IconArrowsMaximize, IconArrowsMinimize, IconDots } from "@tabler/icons-react";
import { Component, type ReactNode, Suspense, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Widget } from "../api.ts";
import { Placeholder } from "../components/Placeholder.tsx";
import { formatDateTime } from "../time.ts";
import { EditingContext } from "./editing-context.ts";
import { getWidget, validateWidgetConfig } from "./registry.ts";
import { configTitle } from "./widget-base.ts";
import { WidgetHeaderSlotContext } from "./WidgetHeaderSlot.tsx";
import { WidgetInfo } from "./WidgetInfo.tsx";

const noop = () => {};

// Callbacks are optional so read-only hosts can omit the edit-menu ones — but
// onConfigure and onUpdateConfig fire OUTSIDE edit mode too (empty-config CTAs;
// useEventDocument persisting a captured eventId). A host that renders live
// widgets must pass those two or edits can be silently dropped.
type Props = {
  instance: Widget;
  editMode: boolean;
  dashboardIsTemplate?: boolean;
  onConfigure?: () => void;
  onRemove?: () => void;
  onDuplicate?: () => void;
  onResetSize?: () => void;
  onResetConfig?: () => void;
  onUpdateConfig?: (config: unknown) => void;
  /** Just added to the canvas: plays the entrance animation once. */
  entering?: boolean;
  /** Placed by the last add: an accent border picks it out. */
  isNew?: boolean;
  /** The user has been to this widget's settings, so it no longer asks for setup. */
  settingsOpened?: boolean;
  /** Fills the host's widget area; the host owns the state and the layout. */
  maximized?: boolean;
  /** Without it (mobile, where every widget is already fullscreen) no toggle shows. */
  onToggleMaximize?: () => void;
};

class WidgetErrorBoundary extends Component<
  { children: ReactNode; type: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <Placeholder
          title="Widget crashed"
          detail={`${this.props.type}: ${this.state.error.message}`}
          action={{ label: "Retry", onClick: () => this.setState({ error: null }) }}
        />
      );
    }
    return this.props.children;
  }
}

const isSetupMissing = ({ type, config }: Pick<Widget, "type" | "config">): boolean => {
  const test = getWidget(type)?.needsSetup;
  const validation = validateWidgetConfig(type, config);
  return !!test && validation.ok && test(validation.value);
};

/**
 * Owns all widget chrome (header, menu, failure placeholders) — Views get no
 * "delete me" callbacks. Each widget is its own error boundary, so one crash
 * never takes the dashboard down; Views are lazy, so Suspense covers loading.
 */
export const WidgetWrapper = ({
  instance,
  editMode,
  dashboardIsTemplate,
  onConfigure = noop,
  onRemove = noop,
  onDuplicate = noop,
  onResetSize = noop,
  onResetConfig = noop,
  onUpdateConfig = noop,
  entering,
  isNew,
  settingsOpened,
  maximized = false,
  onToggleMaximize,
}: Props) => {
  const descriptor = getWidget(instance.type);

  // Convention: a `title` string in any widget's config renders bold in the
  // header. The type caption only helps while arranging, so outside edit mode
  // it's dropped, and an untitled widget gets no header at all.
  const title = configTitle(instance.config);

  const typeName = descriptor?.name ?? instance.type;
  const needsSetup = !settingsOpened && isSetupMissing(instance);
  const paperRef = useRef<HTMLDivElement>(null);
  const [printHeader, setPrintHeader] = useState({ at: "", kicker: "", title: "" });
  const [printScope, setPrintScope] = useState<PrintScope>({ activeChildId: null, pending: false });
  const readPrintScope = (): PrintScope => {
    const paper = paperRef.current;
    const activeChild = paper?.querySelector("[data-active-child]");
    return {
      activeChildId: activeChild?.getAttribute("data-active-child") ?? null,
      pending: !!(activeChild ?? paper)?.querySelector("[data-print-pending]"),
    };
  };
  /** Prints this widget; with `child`, titled as that child (a container shows only it). */
  const print = (child?: PrintableChild) => {
    const paper = paperRef.current;
    // Re-read: the tab on show or its loading state can change while the menu is open.
    const scope = readPrintScope();
    if (!paper || scope.pending || (child && child.id !== scope.activeChildId)) return;
    // Synchronous so the header is in the DOM before the print snapshot.
    flushSync(() =>
      setPrintHeader({
        at: formatDateTime(new Date().toISOString()),
        kicker: child?.typeName ?? typeName,
        title: child?.label ?? (title || typeName),
      }),
    );
    paper.classList.add("print-target");
    window.addEventListener("afterprint", () => paper.classList.remove("print-target"), {
      once: true,
    });
    window.print();
  };

  // A widget's own header buttons (`WidgetHeaderAction`) portal into this.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [headerActions, setHeaderActions] = useState(0);
  const hasHeader = editMode || !!title || headerActions > 0;
  const info = descriptor && <WidgetInfo descriptor={descriptor} />;
  // Arranging happens on the grid, so the toggle is off while editing.
  const maximize = onToggleMaximize && !editMode && (
    <MaximizeButton maximized={maximized} onToggle={onToggleMaximize} />
  );

  return (
    <Paper
      ref={paperRef}
      withBorder
      h="100%"
      className={[
        "widget-chrome",
        entering && "widget-enter",
        isNew && "widget-new",
        // Nothing left to do on it: the border fades instead of waiting for Done.
        isNew && !needsSetup && "widget-new-fades",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        // Edit mode must be visible from across the room: every widget
        // switches to a dashed accent border while the canvas is editable.
        ...(editMode && {
          borderStyle: "dashed",
          borderColor: "var(--mantine-color-accent-7)",
        }),
      }}
    >
      <div className="print-only print-doc-header">
        <div className="print-doc-kicker">
          <span>BattleLog</span>
          <span>{printHeader.kicker}</span>
        </div>
        <div className="print-doc-title">{printHeader.title}</div>
        <div className="print-doc-meta">Printed {printHeader.at}</div>
      </div>
      {/* An untitled widget has no header outside edit mode: its (i) floats in
          the corner and shows on hover, so a wall display stays clean. */}
      {!hasHeader && (info || maximize) && (
        <Group gap={2} wrap="nowrap" className="widget-info-float screen-only">
          {maximize}
          {info}
        </Group>
      )}
      {hasHeader && (
        <Group
          className="widget-drag-handle screen-only"
          justify="space-between"
          wrap="nowrap"
          gap="xs"
          px="xs"
          py={4}
          style={{
            cursor: editMode ? "grab" : "default",
            borderBottom: "1px solid var(--mantine-color-dark-4)",
          }}
        >
          <div style={{ minWidth: 0 }}>
            {editMode && (
              <Text fz="xs" c="dimmed" truncate>
                {typeName}
              </Text>
            )}
            {title && (
              <Text fw={600} fz="sm" lh={1.2} truncate title={title}>
                {title}
              </Text>
            )}
          </div>
          <Group gap={2} wrap="nowrap">
            <div ref={setHeaderSlot} style={{ display: "contents" }} />
            {maximize}
            {info}
            {editMode && (
              <Menu position="bottom-end" onOpen={() => setPrintScope(readPrintScope())}>
                <Menu.Target>
                  {/* Needing setup, the dots become a button that asks to be pressed. */}
                  <ActionIcon
                    variant={needsSetup ? "filled" : "subtle"}
                    color={needsSetup ? "accent.4" : "gray"}
                    radius={needsSetup ? "xl" : undefined}
                    size="sm"
                    aria-label={needsSetup ? "Widget menu, needs setup" : "Widget menu"}
                    title={needsSetup ? "Needs setup" : undefined}
                  >
                    <IconDots size={16} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  {descriptor?.ConfigForm && (
                    <Menu.Item
                      onClick={onConfigure}
                      rightSection={needsSetup && <Indicator color="accent.4" size={8} mr={4} />}
                    >
                      Settings
                    </Menu.Item>
                  )}
                  <Menu.Item onClick={onDuplicate}>Duplicate</Menu.Item>
                  <PrintItems instance={instance} scope={printScope} onPrint={print} />
                  <Menu.Item onClick={onResetSize} disabled={!descriptor}>
                    Reset size
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Item color="danger" onClick={onRemove}>
                    Delete
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Group>
      )}
      <Box flex={1} mih={0}>
        <WidgetHeaderSlotContext.Provider
          value={{ element: headerSlot, setActions: setHeaderActions }}
        >
          <WidgetBody
            instance={instance}
            editMode={editMode}
            dashboardIsTemplate={dashboardIsTemplate}
            onConfigure={onConfigure}
            onRemove={onRemove}
            onResetConfig={onResetConfig}
            onUpdateConfig={onUpdateConfig}
          />
        </WidgetHeaderSlotContext.Provider>
      </Box>
    </Paper>
  );
};

const MaximizeButton = ({ maximized, onToggle }: { maximized: boolean; onToggle: () => void }) => {
  const label = maximized ? "Restore widget" : "Maximize widget";
  return (
    <ActionIcon
      variant="subtle"
      color="gray"
      size="sm"
      aria-label={label}
      title={maximized ? `${label} (Esc)` : label}
      onClick={onToggle}
    >
      {maximized ? <IconArrowsMinimize size={16} /> : <IconArrowsMaximize size={16} />}
    </ActionIcon>
  );
};

type PrintableChild = { id: string; label: string; typeName: string };

/**
 * What the menu can print, read from the DOM when it opens: the child a
 * container has on show, and whether a document-backed print layout
 * (`data-print-pending`) is still loading — that would print empty.
 */
type PrintScope = { activeChildId: string | null; pending: boolean };

const printableChild = (
  instance: Pick<Widget, "type" | "config">,
  activeChildId: string | null,
): PrintableChild | undefined => {
  const childWidgets = getWidget(instance.type)?.childWidgets;
  if (!childWidgets || !activeChildId) return undefined;
  const validation = validateWidgetConfig(instance.type, instance.config);
  if (!validation.ok) return undefined;
  const child = childWidgets(validation.value).find((c) => c.id === activeChildId);
  const descriptor = child && getWidget(child.type);
  if (!child || !descriptor?.printable) return undefined;
  return {
    id: child.id,
    label: configTitle(child.config) ?? descriptor.name,
    typeName: descriptor.name,
  };
};

/** Rendered only while the menu is open, so the config validation stays off the render path. */
const PrintItems = ({
  instance,
  scope,
  onPrint,
}: {
  instance: Pick<Widget, "type" | "config">;
  scope: PrintScope;
  onPrint: (child?: PrintableChild) => void;
}) => {
  const printable = getWidget(instance.type)?.printable;
  const child = printable ? undefined : printableChild(instance, scope.activeChildId);
  if (!printable && !child) return null;
  const label = child ? `Print “${child.label}”` : "Print";
  return (
    <Menu.Item disabled={scope.pending} onClick={() => onPrint(child)}>
      {scope.pending ? `${label} — loading…` : label}
    </Menu.Item>
  );
};

type BodyProps = {
  instance: Pick<Widget, "id" | "type" | "config">;
  editMode: boolean;
  dashboardIsTemplate?: boolean;
  onConfigure: () => void;
  onRemove: () => void;
  onResetConfig: () => void;
  onUpdateConfig: (config: unknown) => void;
};

/** A widget's content without chrome — for hosts, like tabs, that draw their own header. */
export const WidgetBody = ({
  instance,
  editMode,
  dashboardIsTemplate,
  onConfigure,
  onRemove,
  onResetConfig,
  onUpdateConfig,
}: BodyProps) => {
  const descriptor = getWidget(instance.type);
  const validation = useMemo(
    () => validateWidgetConfig(instance.type, instance.config),
    [instance.type, instance.config],
  );
  if (!descriptor) {
    return (
      <Placeholder
        title="Unknown widget"
        detail={`No widget of type "${instance.type}" is registered`}
        action={editMode ? { label: "Remove", onClick: onRemove } : undefined}
      />
    );
  }
  if (!validation.ok) {
    return (
      <Placeholder
        title="Invalid configuration"
        detail={validation.details ?? "Stored config does not match the widget's schema"}
        action={editMode ? { label: "Reset to defaults", onClick: onResetConfig } : undefined}
      />
    );
  }
  return (
    <WidgetErrorBoundary type={instance.type}>
      <Suspense
        fallback={
          <Stack align="center" justify="center" h="100%" data-print-pending>
            <Loader size="sm" />
          </Stack>
        }
      >
        <EditingContext value={editMode}>
          <descriptor.View
            config={validation.value}
            instanceId={instance.id}
            editMode={editMode}
            dashboardIsTemplate={dashboardIsTemplate}
            updateConfig={onUpdateConfig}
            onConfigure={onConfigure}
          />
        </EditingContext>
      </Suspense>
    </WidgetErrorBoundary>
  );
};
