/** Map brightness: one step per press of N, Day → Dim → Night → Day. */
export const BRIGHTNESS = { day: "Day", dim: "Dim", night: "Night" } as const;
export type Brightness = keyof typeof BRIGHTNESS;

export const isBrightness = (value: unknown): value is Brightness =>
  Object.keys(BRIGHTNESS).includes(value as Brightness);

const NEXT = { day: "dim", dim: "night", night: "day" } as const satisfies Record<
  Brightness,
  Brightness
>;

export const nextBrightness = (level: Brightness): Brightness => NEXT[level];

/**
 * Darkens the background and overlay maps only, under the items, as ATAK's
 * brightness tool does by default (at most half dark). Night also drains colour,
 * so a bright red road no longer reads as a hostile.
 */
export const RASTER_PAINT = {
  day: { "raster-brightness-max": 1, "raster-saturation": 0 },
  dim: { "raster-brightness-max": 0.55, "raster-saturation": 0 },
  night: { "raster-brightness-max": 0.4, "raster-saturation": -0.7 },
} as const satisfies Record<Brightness, object>;

/** Control size: compact for a mouse, touch (44 px, 52 px primary) for a finger. */
export const DENSITY = { auto: "Automatic", compact: "Compact", touch: "Touch" } as const;
export type Density = keyof typeof DENSITY;

export const isDensity = (value: unknown): value is Density =>
  Object.keys(DENSITY).includes(value as Density);

export const resolveDensity = (density: Density, coarsePointer: boolean) =>
  density === "auto" ? (coarsePointer ? "touch" : "compact") : density;
