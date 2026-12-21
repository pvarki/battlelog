import { Anchor, Box, Drawer, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconMenu2 } from "@tabler/icons-react";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { DashboardResponse, Widget } from "../api.ts";
import { dashboardsApi } from "../api.ts";
import { Placeholder } from "../components/Placeholder.tsx";
import { isTerminal, retryDelay } from "../save-retry.ts";
import { DashboardWidgetsContext } from "./DashboardWidgetsContext.ts";
import { mergeDocumentLinks, mobileWidgets, withWidgetConfig } from "./mobile.ts";
import { getWidget, type WidgetDescriptor } from "./registry.ts";
import { configTitle } from "./widget-base.ts";
import { WidgetActivity } from "./WidgetActivity.tsx";
import { WidgetWrapper } from "./WidgetWrapper.tsx";

const BAR_HEIGHT = 64;
const MAX_BAR_BUTTONS = 5;

const lastViewedKey = (dashboardId: string) => `battlelog.mobile.active.${dashboardId}`;

const widgetLabel = (w: Widget, descriptor: WidgetDescriptor) =>
  configTitle(w.config) ?? descriptor.name;

/**
 * Phone rendering of a dashboard: one widget fullscreen at a time, a bottom
 * bar to switch. No edit mode and no layout changes — but widget Views still
 * write config outside edit mode (useEventDocument captures the eventId on an
 * event-backed widget's first edit; dropping that write would orphan the
 * widget's chain), so config changes are persisted here too.
 */
export const MobileSwitcher = ({ dashboard }: { dashboard: DashboardResponse }) => {
  const router = useRouter();
  const [allWidgets, setAllWidgets] = useState(dashboard.widgets);
  const widgets = mobileWidgets(allWidgets);
  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(lastViewedKey(dashboard.id));
    } catch {
      return null;
    }
  });
  const [menuOpen, setMenuOpen] = useState(false);

  const widgetsRef = useRef(dashboard.widgets);
  const server = useRef(dashboard);
  const saving = useRef(false);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retries = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  // A new config replaces any queued retry. Only the latest widgets need saving.
  const queueSave = async () => {
    if (saving.current) return;
    clearTimeout(timer.current);
    saving.current = true;
    try {
      for (;;) {
        const sent = widgetsRef.current;
        const endpoint = dashboardsApi.dashboards[":dashboardId"];
        const param = { dashboardId: dashboard.id };
        const res = await endpoint.$patch({
          param,
          json: { version: server.current.version, widgets: sent },
        });
        if (res.status === 200) {
          server.current = await res.json();
          retries.current = 0;
          if (sent === widgetsRef.current) return;
        } else if (res.status === 404) {
          if (mounted.current) void router.invalidate();
          return;
        } else if (res.status === 409) {
          if (!mounted.current) return;
          const head = await endpoint.$get({ param });
          if (head.status === 404) return void router.invalidate();
          if (isTerminal(head.status)) {
            notifications.show({ color: "red", message: "Could not reload widget settings." });
            return;
          }
          if (head.status !== 200) throw new Error("Dashboard reload failed");
          const latest = await head.json();
          const { widgets, conflicts } = mergeDocumentLinks(
            server.current.widgets,
            widgetsRef.current,
            latest.widgets,
          );
          for (const eventId of conflicts)
            notifications.show({
              color: "warning",
              autoClose: false,
              title: "The widget changed before it could link your document",
              message: (
                <Anchor size="sm" href={`/events?eventId=${encodeURIComponent(eventId)}`}>
                  Open your saved document
                </Anchor>
              ),
            });
          // A route reload would unmount other widgets still saving their first edit.
          server.current = latest;
          widgetsRef.current = widgets;
          setAllWidgets(widgets);
          if (widgets === latest.widgets) return;
        } else if (isTerminal(res.status)) {
          retries.current = 0;
          notifications.show({ color: "red", message: "Could not save widget settings." });
          return;
        } else {
          throw new Error(`Save failed (${res.status})`);
        }
      }
    } catch {
      if (mounted.current) timer.current = setTimeout(queueSave, retryDelay(retries.current++));
    } finally {
      saving.current = false;
    }
  };

  const updateConfig = (id: string, config: unknown) => {
    widgetsRef.current = withWidgetConfig(widgetsRef.current, id, config);
    setAllWidgets(widgetsRef.current);
    void queueSave();
  };

  // Views render "configure me" CTAs for empty configs; there is no config UI
  // on mobile, so at least say where it lives instead of a dead button.
  const explainConfigure = () =>
    notifications.show({ message: "Widgets are configured on a desktop screen." });

  const active = widgets.find((w) => w.id === activeId) ?? widgets[0];

  const activate = (id: string) => {
    setActiveId(id);
    setMenuOpen(false);
    try {
      localStorage.setItem(lastViewedKey(dashboard.id), id);
    } catch {
      // per-viewer convenience only
    }
  };

  if (!active) {
    return (
      <Box h="calc(100dvh - 48px)">
        <Placeholder
          title="No widgets for mobile"
          detail="This view has no widgets enabled for mobile — configure widgets on a desktop."
        />
      </Box>
    );
  }

  const overflowing = widgets.length > MAX_BAR_BUTTONS;
  const barWidgets = overflowing ? widgets.slice(0, MAX_BAR_BUTTONS - 1) : widgets;
  // The active widget may live behind the More button — it still needs an
  // active indicator somewhere in the bar.
  const activeInOverflow = overflowing && !barWidgets.some((w) => w.id === active.id);

  return (
    <DashboardWidgetsContext value={allWidgets}>
      <Box h="calc(100dvh - 48px)" style={{ display: "flex", flexDirection: "column" }}>
        {widgets.map((widget) => (
          <WidgetActivity key={widget.id} active={widget.id === active.id}>
            <Box hidden={widget.id !== active.id} flex={1} mih={0} p="xs">
              <WidgetWrapper
                instance={widget}
                editMode={false}
                onConfigure={explainConfigure}
                onUpdateConfig={(config) => updateConfig(widget.id, config)}
              />
            </Box>
          </WidgetActivity>
        ))}
        <Group
          h={BAR_HEIGHT}
          gap={0}
          wrap="nowrap"
          style={{ borderTop: "1px solid var(--mantine-color-dark-4)", flexShrink: 0 }}
        >
          {barWidgets.map((w) => (
            <BarButton
              key={w.id}
              widget={w}
              active={w.id === active.id}
              onClick={() => activate(w.id)}
            />
          ))}
          {overflowing && (
            <UnstyledButton
              onClick={() => setMenuOpen(true)}
              aria-label="All widgets"
              aria-current={activeInOverflow || undefined}
              c={activeInOverflow ? "accent.4" : "dimmed"}
              style={{ flex: 1, height: "100%" }}
            >
              <Stack align="center" justify="center" gap={2} h="100%">
                <IconMenu2 size={22} stroke={1.5} />
                <Text fz={10}>More</Text>
              </Stack>
            </UnstyledButton>
          )}
        </Group>
        <Drawer
          opened={menuOpen}
          onClose={() => setMenuOpen(false)}
          position="bottom"
          title="Widgets"
          size="60%"
        >
          <Stack gap={4}>
            {widgets.map((w) => {
              const descriptor = getWidget(w.type);
              if (!descriptor) return null;
              const Icon = descriptor.Icon;
              const isActive = w.id === active.id;
              return (
                <UnstyledButton
                  key={w.id}
                  onClick={() => activate(w.id)}
                  p="sm"
                  style={{
                    borderRadius: "var(--mantine-radius-md)",
                    background: isActive ? "var(--mantine-color-dark-6)" : undefined,
                  }}
                >
                  <Group gap="sm" c={isActive ? "accent.4" : undefined}>
                    {Icon && <Icon size={20} stroke={1.5} />}
                    <Text fw={isActive ? 600 : 400}>{widgetLabel(w, descriptor)}</Text>
                  </Group>
                </UnstyledButton>
              );
            })}
          </Stack>
        </Drawer>
      </Box>
    </DashboardWidgetsContext>
  );
};

const BarButton = ({
  widget,
  active,
  onClick,
}: {
  widget: Widget;
  active: boolean;
  onClick: () => void;
}) => {
  const descriptor = getWidget(widget.type);
  if (!descriptor) return null;
  const Icon = descriptor.Icon;
  const label = widgetLabel(widget, descriptor);
  return (
    <UnstyledButton
      onClick={onClick}
      aria-label={label}
      aria-current={active || undefined}
      c={active ? "accent.4" : "dimmed"}
      style={{ flex: 1, height: "100%", minWidth: 0 }}
    >
      <Stack align="center" justify="center" gap={2} h="100%" px={4}>
        {Icon && <Icon size={22} stroke={1.5} />}
        <Text
          fz={10}
          maw="100%"
          style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {label}
        </Text>
      </Stack>
    </UnstyledButton>
  );
};
