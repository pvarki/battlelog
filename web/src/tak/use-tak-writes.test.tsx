// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { publish } from "./commands.ts";
import { newMarkerEvent } from "./drawing/new-items.ts";
import { bindPlanAccount, createPlan, draftOf, type Plan, publishPlan } from "./plans/plans.ts";
import { useTakWrites } from "./use-tak-writes.ts";

vi.mock("./identity.ts", async (original) => ({
  ...(await original<typeof import("./identity.ts")>()),
  verifiedCallsign: async () => "Fixture",
}));

vi.mock("./commands.ts", async (original) => ({
  ...(await original<typeof import("./commands.ts")>()),
  publish: vi.fn(),
}));

bindPlanAccount("Fixture");

const marker = newMarkerEvent(
  { position: [1, 2], name: "Synthetic", remarks: "", kind: "spot", color: "#ffff00" },
  { uid: "fixture", callsign: "Fixture" },
);

const writes = (activePlan?: Plan, blockedReason?: string) => {
  let result!: ReturnType<typeof useTakWrites>;
  function Probe() {
    result = useTakWrites({
      activePlan,
      plans: activePlan ? [activePlan] : [],
      missionItem: () => undefined,
      blockedReason,
      callsign: "Fixture",
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return result;
};

test("live saves and batch edits cannot transmit, even when called past the UI guard", () => {
  const live = writes();
  expect(live.writeReason).toMatch(/plan/i);
  live.submit(marker);
  live.submitAll([marker, { ...marker, uid: "second" }]);
  live.undo();
  expect(publish).not.toHaveBeenCalled();
});

test("plan saves stay local and a blocked edit preserves the last draft", () => {
  const plan = createPlan("Fixture");
  writes(plan).submit(marker);
  expect(draftOf(plan, marker.uid)?.event).toEqual(marker);
  writes(plan, "Replaying history").submit({ ...marker, lat: 3 });
  expect(draftOf(plan, marker.uid)?.event).toEqual(marker);
  expect(publish).not.toHaveBeenCalled();
});

test("an unconfirmed explicit broadcast keeps the draft for recovery", async () => {
  const plan = createPlan("Unconfirmed");
  writes(plan).submit(marker);
  vi.mocked(publish).mockResolvedValueOnce(false);
  await expect(publishPlan({ ...plan, entries: [{ event: marker }] })).resolves.toEqual({
    sent: 0,
    kept: 1,
  });
  expect(publish).toHaveBeenCalledTimes(1);
  expect(draftOf(plan, marker.uid)?.event).toEqual(marker);
});
