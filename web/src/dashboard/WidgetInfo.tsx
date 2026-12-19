import { ActionIcon, List, Popover, Stack, Text, Tooltip } from "@mantine/core";
import { useWindowEvent } from "@mantine/hooks";
import { IconInfoCircle } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../i18n/index.ts";
import type { WidgetDescriptor } from "./registry.ts";

const Section = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <Text fz="xs" fw={600} c="dimmed" tt="uppercase" mb={4} style={{ letterSpacing: "0.05em" }}>
      {title}
    </Text>
    <List fz="sm" spacing={2} size="sm">
      {items.map((item) => (
        <List.Item key={item}>{item}</List.Item>
      ))}
    </List>
  </div>
);

/**
 * The (i) on a widget's edge: hovering gives the few-word summary, clicking
 * opens what the widget is for and what it does underneath.
 */
export const WidgetInfo = ({ descriptor }: { descriptor: WidgetDescriptor }) => {
  const [opened, setOpened] = useState(false);
  // The Tooltip wrapping the target swallows Popover's own Escape handling.
  // Capture phase: something on the way stops the event from bubbling to window.
  useWindowEvent(
    "keydown",
    (e) => {
      if (opened && e.key === "Escape") setOpened(false);
    },
    { capture: true },
  );
  const { help } = descriptor;
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      // Controlled: outside clicks arrive here, not via onChange.
      onDismiss={() => setOpened(false)}
      position="bottom-end"
      width={320}
      shadow="md"
      withArrow
    >
      <Popover.Target>
        <Tooltip label={help.summary} disabled={opened} openDelay={300} multiline maw={260}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`About ${descriptor.name}`}
            onClick={() => setOpened((v) => !v)}
          >
            <IconInfoCircle size={16} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <div>
            <Text fw={600}>{descriptor.name}</Text>
            <Text fz="sm" c="dimmed">
              {help.summary}
            </Text>
          </div>
          <Section title={t("dashboard.widgetInfo.whatYouCanDo")} items={help.uses} />
          <Section title={t("dashboard.widgetInfo.howItWorks")} items={help.technical} />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};
