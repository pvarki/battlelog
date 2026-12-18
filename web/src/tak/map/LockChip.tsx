import { Button, Text } from "@mantine/core";
import { IconLock, IconLockOpen, IconX } from "@tabler/icons-react";

type Props = {
  /** What the map is locked on, or was until something else moved it. */
  name: string;
  locked: boolean;
  onUnlock: () => void;
  onRelock: () => void;
  onDismiss: () => void;
};

const label = (text: string) => (
  <Text span fz="sm" role="status" className="tak-lock-name">
    {text}
  </Text>
);

/** ATAK's lock indicator and its Relock widget, over the map. */
export const LockChip = ({ name, locked, onUnlock, onRelock, onDismiss }: Props) =>
  locked ? (
    <Button
      size="compact-sm"
      variant="default"
      leftSection={<IconLock size={14} color="var(--mantine-color-accent-4)" />}
      rightSection={<IconX size={14} />}
      title="Stop following"
      onClick={onUnlock}
    >
      {label(`Following ${name}`)}
    </Button>
  ) : (
    <Button.Group>
      <Button
        size="compact-sm"
        variant="default"
        leftSection={<IconLockOpen size={14} />}
        aria-label={`Relock to ${name}`}
        onClick={onRelock}
      >
        {label(`Relock to ${name}`)}
      </Button>
      <Button size="compact-sm" variant="default" aria-label="Dismiss" onClick={onDismiss}>
        <IconX size={14} />
      </Button>
    </Button.Group>
  );
