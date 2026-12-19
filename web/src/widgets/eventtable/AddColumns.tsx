import { Button, Checkbox, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { type Candidate, type ColumnChoice, columnKey } from "./forms.ts";

const EMPTY: Pick<ColumnChoice, "source" | "options"> = { source: "data", options: [] };

/** Columns typed by hand, for what no form lists. */
const BLANK: { name: string; column: ColumnChoice }[] = [
  { name: "Data field", column: { ...EMPTY, label: "", field: "", kind: "text" } },
  { name: "Image column", column: { ...EMPTY, label: "Image", field: "images", kind: "images" } },
];

/** Tick fields to add as columns. */
export const AddColumns = ({
  candidates,
  room,
  onAdd,
}: {
  candidates: Candidate[];
  /** How many more columns the table takes. */
  room: number;
  onAdd: (columns: ColumnChoice[]) => void;
}) => {
  const [search, setSearch] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const shown = candidates.filter((c) =>
    c.label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const chosen = candidates.filter((c) => ticked.includes(columnKey(c)));

  return (
    <Stack gap="sm">
      <TextInput
        aria-label="Search fields"
        placeholder="Search fields"
        size="xs"
        autoFocus
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
      />
      {shown.map((c) => {
        const key = columnKey(c);
        const checked = ticked.includes(key);
        return (
          <Checkbox
            key={key}
            label={
              <>
                <Text fz="sm" fw={600}>
                  {c.label}
                </Text>
                <Text fz="xs" c="dimmed">
                  {c.typeName}
                </Text>
              </>
            }
            checked={checked}
            disabled={!checked && chosen.length >= room}
            onChange={() => setTicked(checked ? ticked.filter((k) => k !== key) : [...ticked, key])}
          />
        );
      })}
      {shown.length === 0 && (
        <Text fz="xs" c="dimmed">
          No fields to add.
        </Text>
      )}
      <Button
        size="xs"
        style={{ alignSelf: "flex-start" }}
        disabled={chosen.length === 0}
        onClick={() =>
          onAdd(
            chosen.map(({ label, source, field, kind, options }) => ({
              label,
              source,
              field,
              kind,
              options,
            })),
          )
        }
      >
        {chosen.length > 1 ? `Add ${chosen.length} columns` : "Add column"}
      </Button>
      <SectionHeading>By hand</SectionHeading>
      {BLANK.map(({ name, column }) => (
        <Button
          key={name}
          size="xs"
          variant="default"
          style={{ alignSelf: "flex-start" }}
          disabled={room <= 0}
          onClick={() => onAdd([column])}
        >
          {name}
        </Button>
      ))}
    </Stack>
  );
};
