import { Button, Group, Paper, Text } from "@mantine/core";
import { useEffect, useEffectEvent } from "react";

/** How long an Undo stays on offer. */
const SHOWN_MS = 10_000;

/** What was just done, with a way to take it back. Give it a new `key` per action. */
export const UndoNotice = ({
  message,
  onUndo,
  onExpire,
}: {
  message: string;
  onUndo: () => void;
  onExpire: () => void;
}) => {
  const expire = useEffectEvent(onExpire);
  useEffect(() => {
    const timer = setTimeout(() => expire(), SHOWN_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Paper withBorder shadow="md" px="sm" py={6} bg="dark.5" pos="sticky" bottom={8}>
      <Group justify="space-between" wrap="nowrap">
        <Text fz="sm" role="status" truncate>
          {message}
        </Text>
        <Button variant="subtle" color="accent" size="compact-sm" onClick={onUndo}>
          Undo
        </Button>
      </Group>
    </Paper>
  );
};
