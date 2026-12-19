import { Button, Group, Menu, SegmentedControl } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import type { StrokeStyle } from "../cot.ts";
import { type LastStyle, useLastStyle } from "./last-style.ts";
import { Palette } from "./NewItemDialog.tsx";

const LINES: { value: StrokeStyle; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];
const WIDTHS = [1, 2, 3, 4, 5, 6, 8];
const FILLS = [0, 0.1, 0.25, 0.3, 0.5, 0.75];

const Choice = <T extends number>({
  label,
  value,
  options,
  format,
  onChange,
}: {
  label: string;
  value: T;
  options: T[];
  format: (value: T) => string;
  onChange: (value: T) => void;
}) => (
  <Menu position="bottom-start" withinPortal>
    <Menu.Target>
      <Button
        size="compact-xs"
        variant="subtle"
        color="gray"
        rightSection={<IconChevronDown size={14} />}
      >
        {label} {format(value)}
      </Button>
    </Menu.Target>
    <Menu.Dropdown>
      {options.map((option) => (
        <Menu.Item
          key={option}
          onClick={() => onChange(option)}
          fw={option === value ? 600 : undefined}
        >
          {format(option)}
        </Menu.Item>
      ))}
    </Menu.Dropdown>
  </Menu>
);

/**
 * The one drawing style, as ATAK keeps it: what's chosen here is how the shape
 * being drawn looks, and the next one starts from it.
 */
export const StyleBar = ({ filled }: { filled: boolean }) => {
  const [style, setStyle] = useLastStyle();
  const set = (change: Partial<LastStyle>) => setStyle({ ...style, ...change });
  return (
    <Group className="tak-style-bar" gap={8} wrap="wrap" px={6} pt={4}>
      <Palette value={style.stroke} onChange={(stroke) => set({ stroke })} />
      <SegmentedControl
        size="xs"
        data={LINES}
        value={LINES.some((l) => l.value === style.strokeStyle) ? style.strokeStyle : "solid"}
        onChange={(v) => set({ strokeStyle: v as StrokeStyle })}
        aria-label="Line"
      />
      <Choice
        label="Width"
        value={style.strokeWeight}
        options={WIDTHS}
        format={String}
        onChange={(strokeWeight) => set({ strokeWeight })}
      />
      {filled && (
        <Choice
          label="Fill"
          value={style.fillOpacity}
          options={FILLS}
          format={(f) => `${Math.round(f * 100)} %`}
          onChange={(fillOpacity) => set({ fillOpacity })}
        />
      )}
    </Group>
  );
};
