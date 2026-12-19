import { Button, Group, Text } from "@mantine/core";
import { IconFolders } from "@tabler/icons-react";

/** Says the map is filtered to one feed, so nothing else is missed unnoticed. */
export const OnlyFeedChip = ({ name, onShowAll }: { name: string; onShowAll: () => void }) => (
  <Group className="tak-map-prompt" gap="xs" wrap="nowrap">
    <IconFolders size={14} color="var(--mantine-color-accent-4)" />
    <Text fz="sm" role="status" className="tak-lock-name">
      Only {name} on the map
    </Text>
    <Button size="compact-sm" variant="default" onClick={onShowAll}>
      Show all
    </Button>
  </Group>
);
