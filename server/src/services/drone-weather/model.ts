import { z } from "zod";

export const DRONE_WEATHER = "drone-weather";
export const FMI_SOURCE = "fmi-drone-forecast";
export const windLevels = [
  "10m",
  "40m",
  "60m",
  "80m",
  "100m",
  "150m",
  "200m",
  "500m",
  "750m",
  "1000m",
] as const;
export const surfaceParameters = [
  "Temperature",
  "FeelsLike",
  "DewPoint",
  "PrecipitationRate",
  "Weather",
  "Visibility",
  "CloudCeiling",
  "WindGustMS",
  "1000hpaHeight",
] as const;
export const upperParameters = ["WindSpeedMS", "WindDirection", "Temperature"] as const;
export const stationTag = (geoid: string) => `fmi-geoid:${geoid}`;
export const forecastUrl = (geoid: string) =>
  `https://drone.weatherproof.fi/interfaces/forecast.php?geoid=${encodeURIComponent(geoid)}`;
export const sourcePage = (geoid: string) =>
  `https://drone.weatherproof.fi/#${encodeURIComponent(geoid)}`;

const hourSchema = z.object({
  time: z.string().datetime(),
  levels: z.record(z.record(z.union([z.number(), z.string()]))),
  // Only present where FMI displays a number differently from its stored numeric value.
  sourceText: z.record(z.string()).optional(),
});

export const forecastSchema = z.object({
  geoid: z.string(),
  forecastId: z.string(),
  generatedAt: z.string().datetime(),
  modifiedAt: z.string().datetime().nullable(),
  // The next raw pressure height lets the client calculate the last displayed interval.
  followingPressureHeight: z.number().optional(),
  hours: z.array(hourSchema).min(1).max(36),
});

export type Forecast = z.infer<typeof forecastSchema>;
export type ForecastHour = z.infer<typeof hourSchema>;
