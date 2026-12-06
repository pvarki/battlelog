import { type Forecast, windLevels } from "../../../../server/src/services/drone-weather/model.ts";
import { t } from "../../i18n/index.ts";

type Height = (typeof windLevels)[number];
type Measurement = number | string | undefined;
type Color = "red" | "yellow" | "green";

// Short labels stay the standard weather abbreviations in every language.
const labels = {
  Temperature: [t("weather.temperature"), "T", "°C"],
  FeelsLike: [t("weather.feelsLike"), t("weather.feelsLikeShort"), "°C"],
  DewPoint: [t("weather.dewPoint"), "DP", "°C"],
  PrecipitationRate: [t("weather.rain"), "RR", "mm/h"],
  Weather: [t("weather.weather"), "WX"],
  Visibility: [t("weather.visibility"), "VIS"],
  CloudCeiling: [t("weather.ceiling"), t("weather.ceilingShort"), "m"],
  PressureHeightChange: [t("weather.heightChange"), t("weather.heightChangeShort"), "m/15min"],
  WindDirection: [t("weather.windDirection"), "WD"],
  WindSpeedMS: [t("weather.windSpeed"), "WS", "m/s"],
  WindGustMS: [t("weather.windGust"), "WG"],
} as const;
type Parameter = keyof typeof labels;
const row = (parameter: Parameter, level: Height | "surface", section?: Height) => {
  const [label, short, unit] = labels[parameter];
  return {
    key: `${level}-${parameter}`,
    parameter,
    level,
    section,
    label,
    short: level === "surface" ? short : `${short} ${level}`,
    unit,
  };
};

export const rows = [
  row("Temperature", "surface"),
  row("FeelsLike", "surface"),
  row("DewPoint", "surface"),
  row("PrecipitationRate", "surface"),
  row("Weather", "surface"),
  row("Visibility", "surface"),
  row("CloudCeiling", "surface"),
  row("PressureHeightChange", "surface"),
  ...windLevels.flatMap((height) => [
    row("WindDirection", height, height),
    row("WindSpeedMS", height),
    ...(height === "10m" ? [row("WindGustMS", "surface")] : []),
    row("Temperature", height),
  ]),
];

type Bands = readonly (readonly [Color, number, number])[];
const wind: Bands = [
  ["red", 15, 1000],
  ["yellow", 10, 15],
  ["green", 0, 10],
];
// The public renderer checks inclusive ranges in this order, before display rounding.
const bands: Partial<Record<Parameter, Bands>> = {
  WindSpeedMS: wind,
  WindGustMS: wind,
  Visibility: [
    ["red", 0, 1000],
    ["yellow", 1000, 5000],
    ["green", 5000, 100000],
  ],
  CloudCeiling: [
    ["red", 0, 50],
    ["yellow", 50, 150],
    ["green", 150, 100000],
  ],
  PressureHeightChange: [
    ["red", 5, 9999],
    ["yellow", 2, 5],
    ["green", 0, 2],
  ],
};
const redWeather = new Set(["FZRA", "FZDZ", "SNRA", "RASN", "FG", "FZFG", "BR", "TS"]);

export function forecastColor(parameter: Parameter, value: Measurement): Color | undefined {
  if (value === undefined || value === "") return;
  if (parameter === "Weather") return redWeather.has(String(value)) ? "red" : "green";
  if (typeof value !== "number") return;
  return bands[parameter]?.find(([color, min, max]) => {
    // FMI tests the signed pressure change for red, then its magnitude for yellow and green.
    const n = parameter === "PressureHeightChange" && color !== "red" ? Math.abs(value) : value;
    return n >= min && n <= max;
  })?.[0];
}

function displayValue(parameter: Parameter, value: Measurement, sourceText?: string): string {
  if (typeof value !== "number") return value ?? "";
  if (parameter === "PrecipitationRate" || parameter === "PressureHeightChange")
    return value.toFixed(1);
  if (parameter === "WindGustMS") return value.toFixed(0);
  if (parameter === "Visibility" && value > 10000) return "> 10 km";
  if (parameter === "CloudCeiling" && value > 1000) return "> 1000";
  return sourceText ?? String(value);
}

export function forecastColumns({ hours, followingPressureHeight }: Forecast) {
  let nextHeight = followingPressureHeight;
  return [...hours]
    .reverse()
    .map(({ time, levels, sourceText }) => {
      const height = levels.surface?.["1000hpaHeight"];
      const change =
        typeof height === "number" && nextHeight !== undefined
          ? (height - nextHeight) / 4
          : undefined;
      if (typeof height === "number") nextHeight = height;
      const cells = rows.map(({ parameter, level, key }) => {
        const value = parameter === "PressureHeightChange" ? change : levels[level]?.[parameter];
        return {
          text: displayValue(parameter, value, sourceText?.[key]),
          color: forecastColor(parameter, value),
        };
      });
      const severity: Color = cells.some((cell) => cell.color === "red")
        ? "red"
        : cells.some((cell) => cell.color === "yellow")
          ? "yellow"
          : "green";
      return { time, cells, severity };
    })
    .reverse();
}
