import { expect, test } from "vitest";
import type { Forecast } from "../../../../server/src/services/drone-weather/model.ts";
import { forecastColor, forecastColumns, rows } from "./forecast-table.ts";

test("FMI applies the higher priority color at shared endpoints, before rounding", () => {
  for (const parameter of ["WindSpeedMS", "WindGustMS"] as const) {
    expect([0, 9.9, 10, 14.9, 15, 1000, 1001].map((n) => forecastColor(parameter, n))).toEqual([
      "green",
      "green",
      "yellow",
      "yellow",
      "red",
      "red",
      undefined,
    ]);
  }
  expect([0, 1000, 1001, 5000, 5001, 100001].map((n) => forecastColor("Visibility", n))).toEqual([
    "red",
    "red",
    "yellow",
    "yellow",
    "green",
    undefined,
  ]);
  expect([0, 50, 51, 150, 151].map((n) => forecastColor("CloudCeiling", n))).toEqual([
    "red",
    "red",
    "yellow",
    "yellow",
    "green",
  ]);
  for (const code of ["FZRA", "FZDZ", "SNRA", "RASN", "FG", "FZFG", "BR", "TS"]) {
    expect(forecastColor("Weather", code)).toBe("red");
  }
  expect(forecastColor("Weather", "RA")).toBe("green");
  expect(forecastColor("Weather", undefined)).toBeUndefined();
  expect(forecastColor("Temperature", -10)).toBeUndefined();
  expect([-6, -5, -2, 0, 2, 5, 6].map((n) => forecastColor("PressureHeightChange", n))).toEqual([
    undefined,
    "yellow",
    "yellow",
    "green",
    "yellow",
    "red",
    "red",
  ]);
});

test("formats the source measurements and includes every height in the hourly summary", () => {
  const forecast: Forecast = {
    geoid: "658225",
    forecastId: "7",
    generatedAt: "2026-12-05T00:00:00Z",
    modifiedAt: null,
    hours: [
      {
        time: "2026-12-05T01:00:00Z",
        levels: {
          surface: {
            "1000hpaHeight": 248,
            WindGustMS: 14.6,
            Visibility: 11000,
            CloudCeiling: 1001,
            PrecipitationRate: 0,
          },
        },
      },
      {
        time: "2026-12-05T02:00:00Z",
        levels: { surface: { "1000hpaHeight": 240 }, "1000m": { WindSpeedMS: 16 } },
      },
    ],
  };
  const [first, last] = forecastColumns(forecast);
  const index = (parameter: string) => rows.findIndex((r) => r.parameter === parameter);
  expect(first?.severity).toBe("yellow");
  expect(last?.severity).toBe("red");
  expect(first?.cells[index("WindGustMS")]).toEqual({ text: "15", color: "yellow" });
  expect(first?.cells[index("Visibility")]?.text).toBe("> 10 km");
  expect(first?.cells[index("CloudCeiling")]?.text).toBe("> 1000");
  expect(first?.cells[index("PrecipitationRate")]?.text).toBe("0.0");
  expect(first?.cells[index("PressureHeightChange")]).toEqual({ text: "2.0", color: "yellow" });
  expect(last?.cells[index("PressureHeightChange")]?.text).toBe("");
  expect(
    forecastColumns({ ...forecast, followingPressureHeight: 220 }).at(-1)?.cells[
      index("PressureHeightChange")
    ],
  ).toEqual({ text: "5.0", color: "red" });
});
