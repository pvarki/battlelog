import { Button, Group, Stack, Switch, Text } from "@mantine/core";
import { IconRotateClockwise2 } from "@tabler/icons-react";
import type { Position } from "../cot.ts";
import { frontFacing, withFront } from "./building-sides.ts";

type Props = {
  /** The rectangle's corners as they are now, before `front` is applied. */
  corners: Position[];
  on: boolean;
  onOn: (on: boolean) => void;
  /** Which of the corners' edges is the front, 0–3. */
  front: number;
  onFront: (front: number) => void;
};

/** ATAK's rectangle Tactical Overlay switch, with which side is the approach. */
export const BuildingSidesField = ({ corners, on, onOn, front, onFront }: Props) => (
  <Stack gap={6}>
    <Switch
      size="xs"
      label="Tactical overlay (building sides)"
      description="White front, black back, red left, green right, as ATAK shows buildings"
      checked={on}
      onChange={(e) => onOn(e.currentTarget.checked)}
    />
    {on && (
      <Group gap="xs" wrap="nowrap" pl={40}>
        <Text fz="xs" style={{ flex: 1 }}>
          Front (approach) faces {frontFacing(withFront(corners, front))}
        </Text>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconRotateClockwise2 size={14} />}
          onClick={() => onFront((front + 1) % 4)}
        >
          Next side
        </Button>
      </Group>
    )}
  </Stack>
);
