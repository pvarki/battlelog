import { describe, expect, test } from "vitest";
import { parseFmiForecast } from "./fmi.ts";

const geoid = "-10015897";
const metadata = { id: "77", geoid, generated: "2026-03-29 01:55:03", modified: null };
const sample = (time: string, level: string, parameter: string, original: string | null) => ({
  time,
  level,
  parameter,
  original,
  corrected: null,
});
const first = "2026-03-29 02:00:00";
const next = "2026-03-29 03:00:00";

describe("FMI website feed", () => {
  test("normalizes UTC across a clock change, keeps zero and weather codes, and joins measurements by hour and level", () => {
    const data = parseFmiForecast(
      {
        status: "ok",
        metadata,
        forecast: [
          sample(next, "surface", "Temperature", "-2.4"),
          sample(first, "10m", "WindSpeedMS", "0"),
          sample(first, "40m", "WindSpeedMS", "6.2"),
          sample(first, "surface", "Weather", "BR"),
          sample(first, "surface", "Visibility", null),
          sample(first, "surface", "CloudCeiling", ""),
          sample(first, "surface", "FeelsLike", "-0"),
          sample(first, "surface", "DewPoint", "N/A"),
        ],
      },
      geoid,
    );
    expect(data.generatedAt).toBe("2026-03-29T01:55:03Z");
    expect(data.hours).toEqual([
      {
        time: "2026-03-29T02:00:00Z",
        levels: {
          "10m": { WindSpeedMS: 0 },
          "40m": { WindSpeedMS: 6.2 },
          surface: { Weather: "BR", FeelsLike: 0 },
        },
        sourceText: { "surface-FeelsLike": "-0" },
      },
      { time: "2026-03-29T03:00:00Z", levels: { surface: { Temperature: -2.4 } } },
    ]);
  });

  test("rejects upstream errors, crossed locations, impossible dates and empty data", () => {
    const valid = {
      status: "ok",
      metadata,
      forecast: [sample(first, "surface", "Temperature", "0")],
    };
    expect(() => parseFmiForecast({ ...valid, status: "error" }, geoid)).toThrow();
    expect(() => parseFmiForecast(valid, "658225")).toThrow();
    expect(() =>
      parseFmiForecast(
        { ...valid, metadata: { ...metadata, generated: "2026-02-31 13:00:00" } },
        geoid,
      ),
    ).toThrow();
    expect(() => parseFmiForecast({ ...valid, forecast: [] }, geoid)).toThrow();
  });

  test("limits the display horizon to the first 36 distinct hours in time order", () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      sample(
        new Date(Date.UTC(2026, 11, 5, i)).toISOString().slice(0, 19).replace("T", " "),
        "surface",
        "Temperature",
        String(i),
      ),
    ).reverse();
    const additionalPressure = sample("2026-12-06 13:00:00", "surface", "1000hpaHeight", "240");
    const forecast = parseFmiForecast(
      { status: "ok", metadata, forecast: [...rows, additionalPressure] },
      geoid,
    );
    expect(forecast.hours).toHaveLength(36);
    expect(forecast.hours.at(-1)?.time).toBe("2026-12-06T11:00:00Z");
    expect(forecast.followingPressureHeight).toBe(240);
  });
});
