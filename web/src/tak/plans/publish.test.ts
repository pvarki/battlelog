// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { corridorDetail, corridorUid, stopClock } from "../corridors/test-corridor.ts";
import type { CotEvent } from "../cot.ts";
import { createPlan, publishPlan, publishPlanToMission } from "./plans.ts";

const mocks = vi.hoisted(() => ({
  publish: vi.fn<(e: CotEvent) => Promise<boolean>>(),
}));
vi.mock("../commands.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../commands.ts")>()),
  publish: mocks.publish,
}));
vi.mock("../missions/writes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../missions/writes.ts")>()),
  ensureSubscribed: async () => {},
  addItems: async () => [],
  removeItems: async () => [],
}));

stopClock();

const draft = (uid: string): CotEvent => ({
  uid,
  type: "u-d-f",
  how: "h-g-i-g-o",
  time: Date.now(),
  start: Date.now(),
  stale: Date.now() + 86_400_000,
  lat: 60,
  lon: 22,
  hae: 0,
  ce: 0,
  le: 0,
  detail: corridorDetail(),
});
const plan = () => ({
  ...createPlan("K"),
  entries: [{ event: draft(corridorUid(1)) }, { event: draft(corridorUid(2)) }],
});

test("publishing a plan hands back the drafts TAK confirmed, so the feeds that hold them can be told", async () => {
  mocks.publish.mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const result = await publishPlan(plan());
  expect(result).toMatchObject({ sent: 1, kept: 1 });
  expect(result.published.map((e) => e.uid)).toEqual([corridorUid(1)]);
});

test("so does publishing it into a feed", async () => {
  mocks.publish.mockReset().mockResolvedValue(true);
  const result = await publishPlanToMission(plan(), { name: "UAV", itemUids: [] }, "BattleLog-me");
  expect(result).toMatchObject({ sent: 2, kept: 0, notInMission: [] });
  expect(result.published.map((e) => e.uid)).toEqual([corridorUid(1), corridorUid(2)]);
});
