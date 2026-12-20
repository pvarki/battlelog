// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";
import { newMarkerEvent } from "../drawing/new-items.ts";

const identity = vi.hoisted(() => ({ cn: "Alice", endpoint: "https://first.invalid" }));
const publish = vi.hoisted(() => vi.fn());
vi.mock("../identity.ts", () => ({ verifiedCallsign: async () => identity.cn }));
vi.mock("../rest.ts", () => ({ takBaseUrl: () => identity.endpoint }));
vi.mock("../commands.ts", () => ({ publish }));

beforeEach(() => {
  vi.resetModules();
  publish.mockClear();
  identity.cn = "Alice";
  identity.endpoint = "https://first.invalid";
});

test.each(["account", "deployment"])(
  "a changed %s blocks stale plan sends and writes",
  async (change) => {
    const { bindPlanAccount, createPlan, addToPlan, publishPlan, renamePlan, setActivePlan } =
      await import("./plans.ts");
    expect(bindPlanAccount(null)).toBe(false);
    expect(() => createPlan("Unowned")).toThrow();
    expect(bindPlanAccount(identity.cn)).toBe(true);
    const plan = createPlan("Local");
    const event = newMarkerEvent(
      { name: "Synthetic", remarks: "", position: [1, 2], kind: "spot", color: "#ffffff" },
      { callsign: "Alice", uid: "fixture" },
    );
    addToPlan(plan, { event });
    setActivePlan(plan.id);
    if (change === "account") identity.cn = "Bob";
    else identity.endpoint = "https://second.invalid";
    await expect(publishPlan({ ...plan, entries: [{ event }] })).resolves.toEqual({
      sent: 0,
      kept: 1,
      published: [],
      replaces: {},
    });
    expect(publish).not.toHaveBeenCalled();
    expect(() => renamePlan(plan, "Stale edit")).toThrow();
    expect(() => setActivePlan(plan.id)).toThrow();
    expect(bindPlanAccount(identity.cn)).toBe(false);
  },
);

test("an account change while a broadcast is out hands back nothing for feeds to hear", async () => {
  const { bindPlanAccount, createPlan, publishPlan } = await import("./plans.ts");
  expect(bindPlanAccount(identity.cn)).toBe(true);
  const plan = createPlan("Local");
  const event = newMarkerEvent(
    { name: "Synthetic", remarks: "", position: [1, 2], kind: "spot", color: "#ffffff" },
    { callsign: "Alice", uid: "fixture" },
  );
  publish.mockImplementationOnce(async () => {
    bindPlanAccount("Bob");
    return true;
  });
  const result = await publishPlan({ ...plan, entries: [{ event }] });
  expect(result).toMatchObject({ sent: 1, published: [] });
});
