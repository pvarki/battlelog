// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type EventResponse } from "../../api.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { useCallsign } from "../../tak/identity.ts";
import type { Read } from "../drone-desk/board/read.ts";
import { NO_SETUP } from "../drone-desk/board/setup.ts";
import type { UavopsMission } from "../drone-desk/wire/uavops.ts";
import { row } from "./fixtures.ts";
import { dataOf } from "./model.ts";
import { renderView } from "./testing.tsx";
import { copiedUid } from "./uavops-copy.ts";
import { type UavopsReading, useUavops } from "./useUavops.ts";
import { resetArchive, useUavopsArchive } from "./useUavopsArchive.ts";
import { WithUavops } from "./WithUavops.tsx";

vi.mock("../../api.ts", () => ({
  api: { events: { $get: vi.fn(), $post: vi.fn(), ":eventId": { $patch: vi.fn() } } },
}));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ useCallsign: vi.fn() }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("./useUavops.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useUavops.ts")>()),
  useUavops: vi.fn(),
}));

const response = (status: number, body: unknown) =>
  ({ ok: status < 300, status, json: async () => body }) as never;

const NOW = Date.parse("2026-12-18T14:00:00+02:00");
const done: UavopsMission = {
  k: "mis",
  uid: "uavops.00000000000000000000000000000001",
  points: [],
  number: 1,
  kind: "recon",
  state: "done",
  start: NOW / 1000 - 7200,
  end: NOW / 1000 - 3600,
  modified: NOW / 1000 - 600,
  priority: "normal",
  result: "full",
};
const readingOf = (missions: UavopsMission[]): UavopsReading => {
  const read: Read = {
    requests: [],
    answers: [],
    marks: [],
    missions: missions.map((item) => ({ item, time: NOW, type: "b-m-r" })),
    corridors: [],
    quotas: [],
    assignments: [],
    declines: [],
    picks: new Map(),
  };
  return { shown: { read, uav: [], fires: [] }, setup: NO_SETUP, now: NOW };
};

let reading: UavopsReading | null | undefined;
const Probe = () => {
  useUavopsArchive(reading);
  return null;
};

const cleanups: (() => void)[] = [];
beforeEach(() => {
  resetArchive();
  vi.mocked(useCallsign).mockReturnValue("TOC-1");
  vi.mocked(useLiveEvents).mockReturnValue({ events: [], failed: false, arrived: new Set() });
  // The server in memory: what was posted is read back.
  const rows: EventResponse[] = [];
  vi.mocked(api.events.$get).mockImplementation(async ({ query }) =>
    response(
      200,
      rows.filter((r) =>
        query.takUid ? copiedUid(r) === query.takUid : dataOf(r).lahde === "UAVOps",
      ),
    ),
  );
  vi.mocked(api.events.$post).mockImplementation(async ({ json }) => {
    rows.push(row({ ...json, createdBy: "TOC-1" } as Partial<EventResponse>));
    return response(201, {});
  });
});
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.clearAllMocks();
});

const settle = () => act(() => vi.waitFor(() => expect(api.events.$get).toHaveBeenCalled()));

test("an ended mission on the feeds gets its BattleLog record, once per tab", async () => {
  reading = readingOf([done]);
  const view = await renderView(
    <>
      <Probe />
      <Probe />
    </>,
  );
  cleanups.push(view.unmount);
  await settle();
  await act(() => vi.waitFor(() => expect(api.events.$post).toHaveBeenCalled()));
  // Whatever the two views would still do has run by now.
  await act(() => new Promise((r) => setTimeout(r, 20)));
  // The list of copies, then the mission's linked records before and after the copy is made.
  expect(vi.mocked(api.events.$get).mock.calls.map(([q]) => q.query)).toEqual([
    { types: "form-flight-task", limit: 500, data: '{"lahde":"UAVOps"}' },
    { types: "form-flight-task", limit: 500, takUid: done.uid },
    { types: "form-flight-task", limit: 500, takUid: done.uid },
  ]);
  expect(api.events.$post).toHaveBeenCalledTimes(1);
  expect(vi.mocked(api.events.$post).mock.calls[0]?.[0].json).toMatchObject({
    type: "form-flight-task",
    header: "Tiedustelu 1",
    data: { tila: "Raportoitu", tulos: "Tehty kokonaan", tak: { uid: done.uid } },
  });
});

test("nothing is read or written until the feeds, the callsign and the teams are in", async () => {
  reading = undefined;
  let view = await renderView(<Probe />);
  view.unmount();
  reading = null;
  view = await renderView(<Probe />);
  view.unmount();
  reading = readingOf([done]);
  vi.mocked(useCallsign).mockReturnValue(undefined);
  view = await renderView(<Probe />);
  view.unmount();
  vi.mocked(useCallsign).mockReturnValue("TOC-1");
  vi.mocked(useLiveEvents).mockReturnValue({ events: null, failed: false, arrived: new Set() });
  view = await renderView(<Probe />);
  view.unmount();
  await act(async () => {});
  expect(api.events.$get).not.toHaveBeenCalled();
  expect(api.events.$post).not.toHaveBeenCalled();
});

test("with the OpenDefence plugins support off the drone views neither read TAK nor copy anything", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  const view = await renderView(<WithUavops>{(items) => `items ${items?.length}`}</WithUavops>);
  cleanups.push(view.unmount);
  await act(async () => {});
  expect(view.text()).toContain("items 0");
  expect(useUavops).not.toHaveBeenCalled();
  expect(api.events.$get).not.toHaveBeenCalled();
  expect(api.events.$post).not.toHaveBeenCalled();
});
