import { useStoredSetting } from "../../stored-setting.ts";
import type { StrokeStyle } from "../cot.ts";

/**
 * The look every new shape starts from, one for all shape tools as ATAK's
 * DrawingPreferences keeps it; whenever the user restyles a shape it becomes
 * the next shape's look.
 */
export type LastStyle = {
  /** #rrggbb */
  stroke: string;
  /** 0–1 */
  fillOpacity: number;
  strokeWeight: number;
  strokeStyle: StrokeStyle;
};

export const DEFAULT_LAST_STYLE: LastStyle = {
  stroke: "#ffff00",
  fillOpacity: 0.25,
  strokeWeight: 3,
  strokeStyle: "solid",
};

const STROKE_STYLES: StrokeStyle[] = ["solid", "dashed", "dotted", "outlined"];

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && value >= min && value <= max;

/** A stored style with each field that doesn't fit (old version, edited settings file) back at its default. */
export const lastStyleOf = (stored: Partial<Record<keyof LastStyle, unknown>>): LastStyle => ({
  stroke:
    typeof stored.stroke === "string" && /^#[0-9a-f]{6}$/i.test(stored.stroke)
      ? stored.stroke
      : DEFAULT_LAST_STYLE.stroke,
  fillOpacity: inRange(stored.fillOpacity, 0, 1)
    ? stored.fillOpacity
    : DEFAULT_LAST_STYLE.fillOpacity,
  strokeWeight: inRange(stored.strokeWeight, 1, 8)
    ? stored.strokeWeight
    : DEFAULT_LAST_STYLE.strokeWeight,
  strokeStyle: STROKE_STYLES.includes(stored.strokeStyle as StrokeStyle)
    ? (stored.strokeStyle as StrokeStyle)
    : DEFAULT_LAST_STYLE.strokeStyle,
});

export const useLastStyle = () => {
  const [stored, setStored] = useStoredSetting<Partial<LastStyle>>({
    key: "battlelog.tak.lastStyle",
    defaultValue: DEFAULT_LAST_STYLE,
  });
  return [lastStyleOf(stored), setStored] as const;
};
