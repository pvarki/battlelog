import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import DroneWeatherView from "./View.tsx";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));

const view = (events: EventResponse[], failed = false) => {
  vi.mocked(useLiveEvents).mockReturnValue({ events, failed, arrived: new Set() });
  return renderToStaticMarkup(
    <MantineProvider>
      <DroneWeatherView
        instanceId="weather"
        config={{ geoid: "658225", windLevel: "10m" }}
        editMode={false}
        onConfigure={() => {}}
        updateConfig={() => {}}
      />
    </MantineProvider>,
  );
};

test("expired cached forecasts stay readable with explicit status and distinct zero and missing cells", () => {
  const data = {
    geoid: "658225",
    forecastId: "7",
    generatedAt: "2020-03-01T10:00:00Z",
    modifiedAt: null,
    hours: [{ time: "2020-03-01T11:00:00Z", levels: { "10m": { WindSpeedMS: 0 } } }],
  };
  const html = view([{ data } as EventResponse], true);
  expect(html).toContain("Forecast expired");
  expect(html).toContain("showing last known events");
  expect(html).toContain("Generated at 01.03.2020 10:00:00 UTC");
  expect(html).toContain(">11</time>");
  expect(html).toContain(">0</td>");
  expect(html).toContain('aria-label="No forecast value"');
  // The saved single-height configuration also renders all ten levels.
  expect(html).toContain('data-metric="1000m-WindSpeedMS"');
  expect(html.match(/data-metric=/g)).toHaveLength(39);
  expect(html.match(/class="drone-weather-level"/g)).toHaveLength(10);
});

test("distinguishes an empty event history, a failed request and an unreadable event", () => {
  expect(view([])).toContain("Waiting for the first forecast");
  expect(view([], true)).toContain("Could not load forecast events");
  expect(view([{ data: {} } as EventResponse])).toContain("The latest forecast could not be read");
});
