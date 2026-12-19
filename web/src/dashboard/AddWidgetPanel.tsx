import {
  Box,
  Button,
  Checkbox,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useEffectEvent, useState } from "react";
import { SectionHeading } from "../components/SectionHeading.tsx";
import { registry, WIDGET_GROUPS, type WidgetDescriptor } from "./registry.ts";

// Reading order within a group. A widget not named here is listed after these.
const ORDER = [
  ["feed", "eventtable", "form", "note", "todo"],
  ["map", "streams", "gallery", "iframe"],
  ["chat", "status", "schedule"],
  ["clock", "drone-weather", "table", "tabs"],
].flat();

const rank = (d: WidgetDescriptor) => ORDER.indexOf(d.type) + 1 || ORDER.length + 1;

/** Tick one or more widgets and add them in one step. Unmounting clears the ticks. */
export const AddWidgetPanel = ({
  onAdd,
  onClose,
}: {
  onAdd: (types: string[]) => void;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    // Only our own Escape: a rename field or an open menu has its own.
    const target = e.target as HTMLElement;
    const ours = target === document.body || !!target.closest("[data-add-widget]");
    if (e.key === "Escape" && !e.defaultPrevented && ours) onClose();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const needle = query.trim().toLowerCase();
  const matches = [...registry.values()]
    .filter((d) => `${d.name} ${d.description ?? ""}`.toLowerCase().includes(needle))
    .sort((a, b) => rank(a) - rank(b));
  const count = ticked.length;

  return (
    <Paper
      component="aside"
      aria-label="Add widget"
      data-add-widget
      radius={0}
      w="24.4rem"
      pos="absolute"
      top={0}
      right={0}
      bottom={0}
      style={{
        // Above the corner help button, which would cover the add button.
        zIndex: 160,
        display: "flex",
        flexDirection: "column",
        borderLeft: "1px solid var(--mantine-color-dark-4)",
      }}
    >
      <Stack gap="xs" p="md" pb={0}>
        <Title order={3}>Add widget</Title>
        <Text fz="sm" c="dimmed">
          Tick the widgets you want to add.
        </Text>
        <TextInput
          autoFocus
          size="xs"
          aria-label="Search widgets"
          placeholder="Search widgets"
          leftSection={<IconSearch size={14} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </Stack>

      <ScrollArea flex={1} mih={0} px="md" type="auto">
        {Object.entries(WIDGET_GROUPS).map(([group, heading]) => {
          const items = matches.filter((d) => d.group === group);
          if (items.length === 0) return null;
          return (
            <Box key={group}>
              <SectionHeading>{heading}</SectionHeading>
              <Stack gap={4}>
                {items.map((d) => {
                  const checked = ticked.includes(d.type);
                  return (
                    <Checkbox.Card
                      key={d.type}
                      checked={checked}
                      onClick={() =>
                        setTicked(
                          checked ? ticked.filter((t) => t !== d.type) : [...ticked, d.type],
                        )
                      }
                      p="xs"
                      style={{
                        borderColor: checked ? "var(--mantine-color-accent-4)" : "transparent",
                        backgroundColor: checked ? "var(--mantine-color-dark-5)" : undefined,
                      }}
                    >
                      <Group wrap="nowrap" gap="sm">
                        <ThemeIcon
                          size="lg"
                          color={checked ? "dark.6" : "dark.5"}
                          c="accent.4"
                          aria-hidden
                        >
                          {d.Icon && <d.Icon size={16} />}
                        </ThemeIcon>
                        <Box flex={1} miw={0}>
                          <Text fz="sm" fw={600}>
                            {d.name}
                          </Text>
                          <Text fz="xs" c="dimmed">
                            {d.description}
                          </Text>
                        </Box>
                        <Checkbox.Indicator />
                      </Group>
                    </Checkbox.Card>
                  );
                })}
              </Stack>
            </Box>
          );
        })}
        {matches.length === 0 && (
          <Text fz="sm" c="dimmed" py="md">
            No widgets match
          </Text>
        )}
      </ScrollArea>

      <Group justify="space-between" p="md" wrap="nowrap">
        <Text fz="xs" c="dimmed" role="status">
          {count === 0 ? "Nothing selected" : `${count} selected`}
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button size="xs" disabled={count === 0} onClick={() => onAdd(ticked)}>
            {count === 0 ? "Add widgets" : count === 1 ? "Add widget" : `Add ${count} widgets`}
          </Button>
        </Group>
      </Group>
    </Paper>
  );
};
