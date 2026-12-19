import { Button, Combobox, ScrollArea, useCombobox } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useState } from "react";
import type { Choice } from "./model.ts";

type Props = {
  /** Accessible name; the sentence around the blank is what names it on screen. */
  name: string;
  placeholder: string;
  options: Choice[];
  /** The picked values; one unless `multiple`. */
  value: string[];
  onPick: (value: string[]) => void;
  disabled?: boolean;
  multiple?: boolean;
  /** Lets the user type a value: for what no form defines. */
  free?: boolean;
  /** An entry that empties the blank. */
  clearLabel?: string;
};

/** A blank of the rule sentence: a button that opens the list of what fits it. */
export function Blank({
  name,
  placeholder,
  options,
  value,
  onPick,
  disabled,
  multiple,
  free,
  clearLabel,
}: Props) {
  const [typed, setTyped] = useState("");
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setTyped("");
    },
    onDropdownOpen: () => {
      if (free) requestAnimationFrame(() => combobox.focusSearchInput());
    },
  });
  const label = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const text = value.map(label).join(", ");
  // A picked value the list no longer offers stays listed, so it can be kept or unticked.
  const listed = [
    ...options,
    ...value
      .filter((v) => !options.some((o) => o.value === v))
      .map((v) => ({ value: v, label: v })),
  ];
  const custom = typed.trim();
  const escape = combobox.dropdownOpened
    ? { "data-mantine-stop-propagation": "true" as const }
    : {};
  const submit = (picked: string) => {
    if (picked === "$clear") onPick([]);
    else {
      const next = picked === "$custom" ? custom : picked.slice(1);
      if (!multiple) onPick([next]);
      else onPick(value.includes(next) ? value.filter((v) => v !== next) : [...value, next]);
    }
    if (multiple && picked !== "$clear") setTyped("");
    else {
      combobox.closeDropdown();
      // Typing moved focus into the list; the next blank is a Tab away again.
      combobox.focusTarget();
    }
  };

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={submit}
      position="bottom-start"
      shadow="md"
      width="max-content"
      disabled={disabled}
    >
      <Combobox.Target targetType="button">
        <Button
          variant="default"
          disabled={disabled}
          aria-label={`${name}: ${text || placeholder}`}
          c={text ? undefined : "dimmed"}
          fw={400}
          maw="100%"
          onClick={() => combobox.toggleDropdown()}
          {...escape}
        >
          {text || placeholder}
        </Button>
      </Combobox.Target>
      <Combobox.Dropdown miw={200} maw={360}>
        {free && (
          <Combobox.Search
            aria-label={`Type a value for ${name}`}
            placeholder="Type a value"
            value={typed}
            onChange={(e) => {
              setTyped(e.currentTarget.value);
              // Enter takes what was typed, or the first match.
              requestAnimationFrame(() => combobox.selectFirstOption());
            }}
            {...escape}
          />
        )}
        <Combobox.Options>
          <ScrollArea.Autosize mah={260} type="scroll">
            {free && custom && !listed.some((o) => o.value === custom) && (
              <Combobox.Option value="$custom">Use “{custom}”</Combobox.Option>
            )}
            {listed.map((o) => (
              // Prefixed so no value can be read as one of the actions.
              <Combobox.Option
                key={o.value}
                value={`=${o.value}`}
                active={value.includes(o.value)}
                aria-selected={value.includes(o.value)}
              >
                {multiple && value.includes(o.value) && (
                  <IconCheck size={14} style={{ marginRight: 4 }} />
                )}
                {o.label}
              </Combobox.Option>
            ))}
            {clearLabel && value.length > 0 && (
              <Combobox.Option value="$clear" c="dimmed">
                {clearLabel}
              </Combobox.Option>
            )}
            {!free && !listed.length && <Combobox.Empty>Nothing to choose</Combobox.Empty>}
          </ScrollArea.Autosize>
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
