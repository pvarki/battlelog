// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { EventLayerFeeds, StaleLayersBanner } from "./EventLayerFeeds.tsx";
import { LAYER_EVENT_TYPE } from "./layers.ts";
import { useShownEventLayers } from "./useShownEventLayers.ts";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));

test("warns while a shown layer or its events are stale, keeping its markers visible", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const layers = [
    {
      id: "v1",
      eventId: "layer",
      type: LAYER_EVENT_TYPE,
      data: { query: { types: "report" } },
    },
  ] as EventResponse[];
  const reports = [
    {
      id: "v2",
      eventId: "report",
      createdAt: new Date(0).toISOString(),
      header: "Gate",
      locationPoint: { lat: 60, lng: 24 },
    },
  ] as EventResponse[];
  const Host = () => {
    const { shownLayers, onLayerEvents, staleLayers, eventFeatures } = useShownEventLayers({
      shownLayerIds: new Set(["layer"]),
      replayAt: undefined,
      selectedEventId: undefined,
    });
    return (
      <MantineProvider env="test">
        <EventLayerFeeds layers={shownLayers} replayWindowMs={0} onEvents={onLayerEvents} />
        {staleLayers && <StaleLayersBanner />}
        {eventFeatures.features[0]?.properties.label}
      </MantineProvider>
    );
  };
  const body = document.createElement("div");
  const root = createRoot(body);
  const render = (failedType?: string) => {
    vi.mocked(useLiveEvents).mockImplementation((options) => ({
      events: options?.query?.types === LAYER_EVENT_TYPE ? layers : reports,
      failed: options?.query?.types === failedType,
      arrived: new Set(),
    }));
    act(() => root.render(<Host />));
    expect(body.textContent).toContain("Gate");
    return body.textContent;
  };
  try {
    expect(render("report")).toContain("out of date");
    expect(render()).not.toContain("out of date");
    expect(render(LAYER_EVENT_TYPE)).toContain("out of date");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
