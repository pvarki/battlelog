import { Group, Select, Stack, Text, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useNow } from "../../use-now.ts";
import type { TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";
import {
  CORRIDOR_TYPES,
  type CorridorState,
  type CorridorType,
} from "../protocol/corridor-card.ts";
import { CORRIDOR_COLOR, CORRIDOR_TYPE_LABEL } from "./events.ts";
import { CORRIDOR_STATES, type CorridorFilter, type CorridorRow, corridorRows } from "./list.ts";
import { unitLabel, useUnits } from "./units.ts";
import { UnitsNote } from "./UnitsNote.tsx";

const STATE_HEADING: Record<CorridorState, string> = {
  open: "Open now",
  closed: "Closed now",
  upcoming: "Upcoming",
  ended: "Ended",
};

type Props = {
  /** The live picture, shown feeds and the feed last used for corridors; a uid may come twice. */
  items: TakItem[];
  selectedUid: string | undefined;
  /** Selects the corridor and centres the map on it. */
  onPick: (item: TakItem) => void;
};

const Row = ({
  row,
  unit,
  selected,
  onPick,
}: {
  row: CorridorRow;
  unit: string;
  selected: boolean;
  onPick: () => void;
}) => {
  const { item, corridor, state, note } = row;
  // The phones' line under the name: the unit, the type when it is not for the air, then where it stands.
  // BattleLog's height, which phones don't show, comes after the unit.
  const caption = [
    unit,
    ...(corridor.type === "air" ? [] : [CORRIDOR_TYPE_LABEL[corridor.type]]),
    ...(corridor.hgt === undefined ? [] : [`${corridor.hgt} m`]),
    note,
  ];
  return (
    <UnstyledButton
      className="tak-row"
      data-selected={selected || undefined}
      data-faded={state === "ended" || undefined}
      aria-current={selected || undefined}
      onClick={onPick}
    >
      <Group gap="xs" wrap="nowrap" align="flex-start">
        {/* Filled while open; the line under the name says it in words, so colour isn't the only sign. */}
        <span
          aria-hidden
          style={{
            width: 10,
            height: 10,
            marginTop: 5,
            flexShrink: 0,
            borderRadius: "50%",
            border: `2px solid ${CORRIDOR_COLOR[corridor.type]}`,
            background: state === "open" ? CORRIDOR_COLOR[corridor.type] : "transparent",
          }}
        />
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text fz="sm" fw={500} truncate>
            {labelOf(item)}
          </Text>
          <Text fz="xs" c="dimmed">
            {caption.join(", ")}
          </Text>
        </Stack>
      </Group>
    </UnstyledButton>
  );
};

/** The Drones drawer's Corridors tab: every corridor known, by whether it is open now. */
export const CorridorsDrawer = ({ items, selectedUid, onPick }: Props) => {
  const [filter, onFilter] = useState<CorridorFilter>({});
  // Corridors open and close by the clock, so the list moves on its own.
  const now = useNow(15_000);
  const { units, failed, areasOn, storedAt, builtIn, refused, damaged } = useUnits();
  // While the list loads there is nothing to call a unit by yet.
  const nameOf = (id: string) => (!units && !failed ? "…" : unitLabel(units, id));
  const rows = corridorRows(items, Math.floor(now / 1000), filter);
  const any = CORRIDOR_STATES.some((state) => rows[state].length > 0);
  // Every unit that has a corridor, whatever the filters, so a filter can always be undone.
  const unitIds = new Set([
    ...items.flatMap((i) => (i.corridor ? [i.corridor.unit] : [])),
    ...(filter.unit ? [filter.unit] : []),
  ]);
  const unitOptions = [...unitIds]
    .map((id) => ({ value: id, label: nameOf(id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filtered = !!(filter.type || filter.unit);

  // The phones hide every corridor too, so a list here would show what the units can't see.
  if (!areasOn)
    return (
      <Placeholder
        title="Corridors are off"
        detail="The unit list switches off Quotas and corridors, so the phones hide them too."
      />
    );

  return (
    <Stack gap="xs">
      <Group gap="xs" grow>
        <Select
          size="xs"
          aria-label="Type"
          data={[
            { value: "", label: "All types" },
            ...CORRIDOR_TYPES.map((t) => ({ value: t, label: CORRIDOR_TYPE_LABEL[t] })),
          ]}
          value={filter.type ?? ""}
          onChange={(type) => onFilter({ ...filter, type: (type || undefined) as CorridorType })}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
        <Select
          size="xs"
          aria-label="Unit"
          data={[{ value: "", label: "All units" }, ...unitOptions]}
          value={filter.unit ?? ""}
          onChange={(unit) => onFilter({ ...filter, unit: unit || undefined })}
          allowDeselect={false}
          searchable
          comboboxProps={{ withinPortal: true }}
        />
      </Group>
      <UnitsNote storedAt={storedAt} builtIn={builtIn} refused={refused} damaged={damaged} />
      {!any &&
        (filtered ? (
          <Placeholder
            title="No corridors match"
            detail="None of the corridors known here is of this type and unit."
            action={{ label: "Show all", onClick: () => onFilter({}) }}
          />
        ) : (
          <Placeholder
            title="No corridors"
            detail="None on TAK or in the feeds loaded here. Draw one with Drone tools > Corridor."
          />
        ))}
      {CORRIDOR_STATES.map(
        (state) =>
          rows[state].length > 0 && (
            <Stack key={state} gap={2} component="section" aria-label={STATE_HEADING[state]}>
              <SectionHeading>
                {STATE_HEADING[state]} ({rows[state].length})
              </SectionHeading>
              {rows[state].map((row) => (
                <Row
                  key={row.item.uid}
                  row={row}
                  unit={nameOf(row.corridor.unit)}
                  selected={row.item.uid === selectedUid}
                  onPick={() => onPick(row.item)}
                />
              ))}
            </Stack>
          ),
      )}
    </Stack>
  );
};
