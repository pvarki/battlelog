declare module "magvar" {
  /** WMM2025 declination in degrees, east positive; `altitude` in km above mean sea level. */
  export const magvar: (
    latitude: number,
    longitude: number,
    altitude?: number,
    when?: number | Date,
  ) => number;
}
