import { z } from "zod";
import {
  type Forecast,
  type ForecastHour,
  forecastUrl,
  surfaceParameters,
  upperParameters,
  windLevels,
} from "./model.ts";

// FMI sends UTC without an offset. Reject invalid dates instead of using the server timezone.
const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  .transform((value) => `${value.replace(" ", "T")}Z`)
  .refine((value) => {
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString() === value.replace("Z", ".000Z");
  });
const id = z.union([z.string().regex(/^-?\d+$/), z.number().int()]).transform(String);
const responseSchema = z.object({
  status: z.literal("ok"),
  metadata: z.object({ id, geoid: id, generated: timestamp, modified: timestamp.nullish() }),
  forecast: z
    .array(
      z.object({
        time: timestamp,
        level: z.string(),
        parameter: z.string(),
        original: z.union([z.string(), z.number()]).nullish(),
      }),
    )
    .max(10000),
});
const surface = new Set<string>(surfaceParameters);
const upper = new Set<string>(upperParameters);
const heights = new Set<string>(windLevels);

export function parseFmiForecast(input: unknown, geoid: string): Forecast {
  const { metadata, forecast } = responseSchema.parse(input);
  if (metadata.geoid !== geoid) throw new Error("FMI returned a different location");
  const byTime = new Map<string, ForecastHour>();
  for (const { time, level, parameter, original } of forecast) {
    const supported =
      level === "surface" ? surface.has(parameter) : heights.has(level) && upper.has(parameter);
    if (!supported || original == null || String(original).trim() === "") continue;
    // The source page renders 'original'. Weather is an aviation code such as BR.
    const value = parameter === "Weather" ? String(original).trim() : Number(original);
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    const hour: ForecastHour = byTime.get(time) ?? { time, levels: {} };
    hour.levels[level] ??= {};
    // FMI also sends "-0". JSONB stores it as 0, so normalize before comparing imports.
    hour.levels[level][parameter] = value === 0 ? 0 : value;
    const key = `${level}-${parameter}`;
    if (
      typeof value === "number" &&
      typeof original === "string" &&
      original.trim() !== String(value)
    ) {
      hour.sourceText ??= {};
      hour.sourceText[key] = original.trim();
    } else if (hour.sourceText) {
      delete hour.sourceText[key];
    }
    byTime.set(time, hour);
  }
  const ordered = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
  const hours = ordered.slice(0, 36);
  if (!hours.length) throw new Error("FMI forecast contained no usable measurements");
  const followingPressureHeight = ordered
    .slice(hours.length)
    .map((hour) => hour.levels.surface?.["1000hpaHeight"])
    .find((height): height is number => typeof height === "number");
  return {
    geoid,
    forecastId: metadata.id,
    generatedAt: metadata.generated,
    modifiedAt: metadata.modified ?? null,
    ...(followingPressureHeight !== undefined && { followingPressureHeight }),
    hours,
  };
}

export async function fetchFmiForecast(geoid: string, signal: AbortSignal): Promise<Forecast> {
  const response = await fetch(forecastUrl(geoid), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`FMI responded with HTTP ${response.status}`);
  return parseFmiForecast(await response.json(), geoid);
}
