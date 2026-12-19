import { Alert, Button, Group, Text } from "@mantine/core";

/**
 * What the corridor form says when someone else changed a corridor while it was open, for an outline
 * being reshaped: load their version, or send the reshaped one over it.
 */
export const AreaConflict = ({
  by,
  onLoad,
  onKeep,
}: {
  /** Who wrote the copy on TAK now. */
  by: string;
  onLoad: () => void;
  onKeep: () => void;
}) => (
  <Alert color="warning" variant="light" p="xs" role="status">
    <Text fz="xs">
      Changed on TAK by {by} while you reshaped it. Sending yours would undo their change.
    </Text>
    <Group gap="xs" mt={6}>
      <Button size="compact-xs" variant="default" onClick={onLoad}>
        Load the new version
      </Button>
      <Button size="compact-xs" variant="default" onClick={onKeep}>
        Send mine anyway
      </Button>
    </Group>
  </Alert>
);
