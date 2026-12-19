import { Select } from "@mantine/core";
import { LOCATION_ERRORS, type LocationErrorCat } from "../location-error.ts";

const UNKNOWN = "unknown";
const OPTIONS = [
  { value: UNKNOWN, label: "Unknown" },
  ...LOCATION_ERRORS.map((e) => ({ value: e.cat, label: `${e.cat} · ${e.range}` })),
];

/** ATAK's location error picker: how accurate a marker's position is. */
export const LocationErrorSelect = ({
  value,
  onChange,
  description,
}: {
  value: LocationErrorCat | undefined;
  onChange: (cat: LocationErrorCat | undefined) => void;
  description?: string;
}) => (
  <Select
    size="xs"
    label="Location error"
    description={description}
    data={OPTIONS}
    value={value ?? UNKNOWN}
    onChange={(v) => onChange(v === UNKNOWN || !v ? undefined : (v as LocationErrorCat))}
    allowDeselect={false}
    comboboxProps={{ withinPortal: true }}
  />
);
