import { SegmentedControl } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useEffect } from "react";
import { BRIGHTNESS, type Brightness, DENSITY, type Density, resolveDensity } from "./display.ts";

const options = (names: Record<string, string>) =>
  Object.entries(names).map(([value, label]) => ({ value, label }));

export const BrightnessControl = ({
  value,
  onChange,
}: {
  value: Brightness;
  onChange: (value: Brightness) => void;
}) => (
  <SegmentedControl
    size="xs"
    fullWidth
    aria-label="Map brightness"
    data={options(BRIGHTNESS)}
    value={value}
    onChange={(v) => onChange(v as Brightness)}
  />
);

export const DensityControl = ({
  value,
  onChange,
}: {
  value: Density;
  onChange: (value: Density) => void;
}) => (
  <SegmentedControl
    size="xs"
    aria-label="Control size"
    data={options(DENSITY)}
    value={value}
    onChange={(v) => onChange(v as Density)}
  />
);

/**
 * Sizes the TAK client's controls for the pointer in use. On the root, not the
 * workspace: menus, sheets and dialogs render in portals outside it.
 */
export const TouchDensity = ({ density }: { density: Density }) => {
  const coarse = useMediaQuery("(pointer: coarse)", false, { getInitialValueInEffect: false });
  const resolved = resolveDensity(density, coarse);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.takDensity = resolved;
    return () => {
      delete root.dataset.takDensity;
    };
  }, [resolved]);
  return null;
};
