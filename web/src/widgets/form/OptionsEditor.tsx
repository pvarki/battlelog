import { Button, Group, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { reorder, SortableList } from "../../dashboard/SortableList.tsx";
import { addOptions, MAX_OPTIONS } from "./options.ts";

/** The choices of one field: type or paste to add, drag to reorder. */
export const OptionsEditor = ({
  options,
  onChange,
}: {
  options: string[];
  onChange: (options: string[]) => void;
}) => {
  const [text, setText] = useState("");
  const [dropped, setDropped] = useState(0);
  const add = (input: string) => {
    const next = addOptions(options, input);
    setDropped(next.dropped);
    if (next.options.length !== options.length) onChange(next.options);
  };
  const submit = () => {
    add(text);
    setText("");
  };
  const full = options.length >= MAX_OPTIONS;

  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap">
        <TextInput
          aria-label="New option"
          placeholder="Type an option and press Enter"
          size="xs"
          style={{ flex: 1 }}
          autoFocus
          disabled={full}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit();
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text");
            if (!/[,\n]/.test(pasted)) return;
            e.preventDefault();
            add(pasted);
          }}
        />
        <Button size="xs" variant="default" disabled={full || !text.trim()} onClick={submit}>
          Add
        </Button>
      </Group>
      <SortableList
        // Options are unique in settings; an imported list may still repeat one.
        items={options.map((o, i) => ({
          id: options.indexOf(o) === i ? o : `${o} ${i}`,
          label: o,
        }))}
        onMove={(from, to) => onChange(reorder(options, from, to))}
        onRemove={(id) => {
          setDropped(0);
          onChange(options.filter((o, i) => (options.indexOf(o) === i ? o : `${o} ${i}`) !== id));
        }}
      />
      {(full || dropped > 0) && (
        <Text fz="xs" c="warning" role="status">
          A field holds {MAX_OPTIONS} options at most.
          {dropped > 0 && ` ${dropped} not added.`}
        </Text>
      )}
      <Text fz="xs" c="dimmed">
        Drag to change the order. Paste a comma separated list to add several at once.
      </Text>
    </Stack>
  );
};
