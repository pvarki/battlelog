import { ActionIcon, CloseButton, Group, Paper, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconGripVertical } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

/** `items` with the one at `from` moved to `to`. */
export const reorder = <T,>(items: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

export type SortableItem = {
  id: string;
  label: string;
  /** Shown after the label, e.g. the `*` of a required field. */
  mark?: string;
  /** A dimmed second line about the item. */
  note?: string;
  /** Replaces the row, e.g. the opened item. Not draggable itself. */
  content?: ReactNode;
};

/**
 * One-line rows in an order the user sets: drag a row, or focus its handle and
 * use the arrow keys. A row opens on click when `onOpen` is given.
 */
export const SortableList = ({
  items,
  onMove,
  onOpen,
  onRemove,
}: {
  items: SortableItem[];
  onMove: (from: number, to: number) => void;
  onOpen?: (id: string) => void;
  onRemove: (id: string) => void;
}) => {
  const [dragging, setDragging] = useState<number | null>(null);
  return (
    <Stack gap={8}>
      {items.map((item, index) => {
        const text = (
          <>
            <Text fz="sm" fw={600} truncate>
              {item.label}
              {item.mark}
            </Text>
            {item.note && (
              <Text fz="xs" c="dimmed">
                {item.note}
              </Text>
            )}
          </>
        );
        return (
          <div
            key={item.id}
            data-sortable={item.id}
            onDragOver={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              // Reordered while dragging, so the list shows where the row will land.
              if (dragging !== index) {
                onMove(dragging, index);
                setDragging(index);
              }
            }}
            onDrop={(e) => e.preventDefault()}
          >
            {item.content ?? (
              <Paper
                bg="dark.6"
                px={8}
                py={6}
                draggable
                onDragStart={(e: React.DragEvent) => {
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", item.label);
                  setDragging(index);
                }}
                onDragEnd={() => setDragging(null)}
                opacity={dragging === index ? 0.5 : 1}
              >
                <Group gap={6} wrap="nowrap">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    style={{ cursor: "grab" }}
                    aria-label={`Reorder ${item.label}. Use the up and down arrow keys.`}
                    onKeyDown={(e) => {
                      const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                      if (!by) return;
                      e.preventDefault();
                      onMove(index, index + by);
                    }}
                  >
                    <IconGripVertical size={16} />
                  </ActionIcon>
                  {onOpen ? (
                    <UnstyledButton
                      style={{ flex: 1, minWidth: 0 }}
                      aria-expanded={false}
                      onClick={() => onOpen(item.id)}
                    >
                      {text}
                    </UnstyledButton>
                  ) : (
                    <div style={{ flex: 1, minWidth: 0 }}>{text}</div>
                  )}
                  <CloseButton
                    size="sm"
                    aria-label={`Remove ${item.label}`}
                    onClick={() => onRemove(item.id)}
                  />
                </Group>
              </Paper>
            )}
          </div>
        );
      })}
    </Stack>
  );
};
