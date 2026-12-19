import { Chip, Group, Input } from "@mantine/core";
import { LOCATION_ERRORS, type LocationErrorCat } from "../location-error.ts";

const UNKNOWN = "unknown";
const OPTIONS = [
  ...LOCATION_ERRORS.map((e) => ({
    value: e.cat,
    label: `${e.cat.replace("CAT", "CAT ")} · ${e.range}`,
  })),
  { value: UNKNOWN, label: "Unknown" },
];

/** ATAK's location error picker, as one row of chips: how accurate a marker's position is. */
export const LocationErrorSelect = ({
  value,
  onChange,
  description,
}: {
  value: LocationErrorCat | undefined;
  onChange: (cat: LocationErrorCat | undefined) => void;
  description?: string;
}) => (
  <Input.Wrapper label="Location error" description={description} size="xs">
    <Chip.Group
      value={value ?? UNKNOWN}
      onChange={(v) => onChange(v === UNKNOWN ? undefined : (v as LocationErrorCat))}
    >
      <Group gap={4} mt={4} role="radiogroup" aria-label="Location error">
        {OPTIONS.map((o) => (
          <Chip key={o.value} value={o.value} size="xs" variant="outline">
            {o.label}
          </Chip>
        ))}
      </Group>
    </Chip.Group>
  </Input.Wrapper>
);
