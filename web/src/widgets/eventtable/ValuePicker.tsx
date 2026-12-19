import { Checkbox, InputBase, Popover, Stack, Text } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useState } from "react";
import { MAX_CHOICES } from "./widget.ts";

/**
 * Which values of a choice column to show. All of them ticked is no filter at
 * all, so rows without a value stay; the last tick can't be removed.
 */
export const ValuePicker = ({
  label,
  values,
  selected,
  onChange,
}: {
  label: string;
  values: string[];
  /** The stored filter; undefined shows everything. */
  selected: string[] | undefined;
  onChange: (selected: string[] | undefined) => void;
}) => {
  const [opened, setOpened] = useState(false);
  const shown = selected?.length ? selected : values;
  const toggle = (value: string) => {
    const next = shown.includes(value)
      ? shown.filter((v) => v !== value)
      : values.filter((v) => v === value || shown.includes(v));
    onChange(values.every((v) => next.includes(v)) ? undefined : next);
  };
  return (
    <Popover opened={opened} onChange={setOpened} width="target" shadow="md" trapFocus>
      <Popover.Target>
        <InputBase
          component="button"
          type="button"
          size="xs"
          aria-label={`Values of ${label}`}
          pointer
          rightSection={<IconChevronDown size={14} />}
          rightSectionPointerEvents="none"
          onClick={() => setOpened(!opened)}
        >
          <Text inherit truncate>
            {selected?.length
              ? `Showing ${selected.length} of ${values.length}`
              : `All ${values.length}`}
          </Text>
        </InputBase>
      </Popover.Target>
      <Popover.Dropdown mah={240} style={{ overflowY: "auto" }}>
        <Stack gap={6}>
          {values.map((value) => {
            const checked = shown.includes(value);
            return (
              <Checkbox
                key={value}
                size="xs"
                label={value}
                checked={checked}
                // The last one stays; the filter also holds no more than the query takes.
                disabled={
                  checked
                    ? shown.length === 1
                    : shown.length >= MAX_CHOICES && shown.length + 1 < values.length
                }
                onChange={() => toggle(value)}
              />
            );
          })}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};
