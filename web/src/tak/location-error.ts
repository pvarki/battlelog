/** TAK's "unknown" for hae, ce and le. */
export const UNKNOWN_CE = 9_999_999;

/**
 * NATO target location error categories (ATAK's ErrorCategory, JP 3-09.3)
 * and the `ce` ATAK writes for each: the category's worst error, as ATAK's
 * picker does by default. CAT6 has no upper bound, so it is written as 306 m.
 */
export const LOCATION_ERRORS = [
  { cat: "CAT1", range: "0–6 m", ce: 6 },
  { cat: "CAT2", range: "7–15 m", ce: 15 },
  { cat: "CAT3", range: "16–30 m", ce: 30 },
  { cat: "CAT4", range: "31–91 m", ce: 91 },
  { cat: "CAT5", range: "92–305 m", ce: 305 },
  { cat: "CAT6", range: "305+ m", ce: 306 },
] as const;

export type LocationErrorCat = (typeof LOCATION_ERRORS)[number]["cat"];

/** The category of a circular error in metres; undefined when TAK says unknown. */
export const locationErrorCat = (ce: number): LocationErrorCat | undefined =>
  !Number.isFinite(ce) || ce >= UNKNOWN_CE
    ? undefined
    : (LOCATION_ERRORS.find((e) => ce <= e.ce)?.cat ?? "CAT6");

/** The `ce` to write for a category; unknown when none is chosen. */
export const ceOf = (cat: LocationErrorCat | undefined): number =>
  LOCATION_ERRORS.find((e) => e.cat === cat)?.ce ?? UNKNOWN_CE;
