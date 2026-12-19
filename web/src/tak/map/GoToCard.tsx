import {
  Button,
  CloseButton,
  Group,
  Kbd,
  Paper,
  SegmentedControl,
  Text,
  TextInput,
} from "@mantine/core";
import { IconCurrentLocation, IconMapPin, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { type CoordFormat, formatCoord, parseCoord } from "../coords.ts";
import type { Position } from "../cot.ts";

/** ATAK's Go To tabs, MGRS first: that is what is read over the radio. */
const TABS = [
  { value: "mgrs", label: "MGRS" },
  { value: "dd", label: "Lat, Lon" },
  { value: "dms", label: "DMS" },
  { value: "utm", label: "UTM" },
] as const satisfies { value: CoordFormat; label: string }[];

type Tab = (typeof TABS)[number]["value"];

const tabOf = (format: CoordFormat): Tab =>
  format === "ddm" ? "dd" : format === "tm35fin" ? "mgrs" : format;

/**
 * ATAK's Go To: a coordinate typed or pasted in any format, then pan there,
 * mark it, or drop the Red X on it. `near` lends its grid zone to an MGRS
 * reference typed without one.
 */
export const GoToCard = ({
  initial,
  near,
  coordFormat,
  onGo,
  onMark,
  onRedX,
  onClose,
}: {
  /** Shown to start with, as when fine-adjusting the Red X. */
  initial?: Position;
  near: () => Position | undefined;
  coordFormat: CoordFormat;
  onGo: (position: Position) => void;
  onMark: (position: Position) => void;
  onRedX: (position: Position) => void;
  onClose: () => void;
}) => {
  const [tab, setTab] = useState<Tab>(tabOf(coordFormat));
  const [text, setText] = useState(initial ? formatCoord(initial, tab) : "");
  const position = parseCoord(text, near());
  const example = formatCoord(near() ?? [24.94, 60.17], tab);
  const error = text.trim() && !position ? "Not a coordinate in any format known here" : undefined;

  const choose = (next: Tab) => {
    setTab(next);
    if (position) setText(formatCoord(position, next));
  };
  const act = (run: (position: Position) => void) => () => {
    if (!position) return;
    run(position);
    onClose();
  };

  return (
    <Paper
      className="tak-goto"
      role="dialog"
      aria-label="Go to coordinates"
      shadow="md"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      <Group justify="space-between" mb="xs" wrap="nowrap">
        <Group gap={6} wrap="nowrap">
          <IconCurrentLocation size={16} color="var(--mantine-color-accent-4)" />
          <Text fw={600} fz="sm">
            Go to coordinates
          </Text>
        </Group>
        <CloseButton size="sm" aria-label="Close" onClick={onClose} />
      </Group>
      <SegmentedControl
        fullWidth
        size="xs"
        data={[...TABS]}
        value={tab}
        onChange={(value) => choose(value as Tab)}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act(onGo)();
        }}
      >
        <TextInput
          mt="xs"
          data-autofocus
          autoFocus
          aria-label="Coordinates"
          placeholder={example}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          error={error}
          spellCheck={false}
          autoComplete="off"
        />
        <Text fz="xs" c="dimmed" mt={4}>
          Any format is recognised. &lsquo;LH 607 693&rsquo; uses the grid zone of the map.
        </Text>
        <Group gap="xs" mt="sm">
          <Button
            type="submit"
            size="xs"
            leftSection={<IconCurrentLocation size={14} />}
            rightSection={<Kbd size="xs">Enter</Kbd>}
            disabled={!position}
          >
            Go
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<IconMapPin size={14} />}
            disabled={!position}
            onClick={act(onMark)}
          >
            Mark here
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<IconX size={14} />}
            disabled={!position}
            onClick={act(onRedX)}
          >
            Red X
          </Button>
        </Group>
      </form>
    </Paper>
  );
};
