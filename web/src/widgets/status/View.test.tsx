import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import StatusView from "./View.tsx";
import { descriptor } from "./widget.ts";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));

test.each(["list", "sections"])("marks cached %s rows until the group refreshes", (layout) => {
  const config = descriptor.configSchema.parse({
    statuses: [
      {
        id: "group",
        label: "Reports",
        kind: "text",
        group: {
          types: "report",
          layout,
          field: "state",
          properties: [{ id: "state", field: "state", kind: "text" }],
        },
      },
    ],
  });
  const events = [
    { id: "a", eventId: "a", header: "Gate", data: { state: "open" } },
  ] as EventResponse[];
  const render = (failed: boolean) => {
    vi.mocked(useLiveEvents).mockReturnValue({ events, failed, arrived: new Set() });
    return renderToStaticMarkup(
      <MantineProvider>
        <StatusView
          instanceId="board"
          config={config}
          editMode={false}
          updateConfig={() => {}}
          onConfigure={() => {}}
        />
      </MantineProvider>,
    );
  };
  const stale = render(true);
  expect(stale).toContain("Gate");
  expect(stale).toContain("showing last known events");
  expect(render(false)).not.toContain("showing last known events");
});
