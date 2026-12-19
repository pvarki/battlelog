// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { corridorDetail, corridorUid, nowS, stopClock } from "../corridors/test-corridor.ts";
import type { CotEvent } from "../cot.ts";
import {
  bindPlanAccount,
  createPlan,
  endsFirst,
  type PlanEntry,
  publishPlan,
  replacementProblem,
} from "./plans.ts";

const mocks = vi.hoisted(() => ({
  publish: vi.fn<(e: CotEvent) => Promise<boolean>>(),
}));
vi.mock("../commands.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../commands.ts")>()),
  publish: mocks.publish,
}));
vi.mock("../identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../identity.ts")>()),
  verifiedCallsign: async () => "Fixture",
}));

stopClock();
bindPlanAccount("Fixture");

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

const ended = (uid: string): PlanEntry => ({
  event: { ...draft(uid), detail: corridorDetail(nowS() - 50, nowS() - 1) },
  basedOn: Date.now() - 60_000,
});

test("a corridor's end goes first, and its replacement only once TAK confirmed the end", async () => {
  const order: string[] = [];
  mocks.publish.mockReset().mockImplementation(async (e) => {
    order.push(e.uid);
    return true;
  });
  const result = await publishPlan({
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1))],
  });
  expect(order).toEqual([corridorUid(1), corridorUid(2)]);
  expect(result).toMatchObject({ sent: 2, kept: 0 });
});

test("an end TAK doesn't confirm holds back every new corridor, and nothing else", async () => {
  mocks.publish.mockReset().mockImplementation(async (e) => e.uid !== corridorUid(1));
  const marker: CotEvent = { ...draft("marker-1"), type: "a-f-G", detail: "" };
  const changed: PlanEntry = { event: draft(corridorUid(3)), basedOn: Date.now() - 60_000 };
  const result = await publishPlan({
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1)), { event: marker }, changed],
  });
  const sent = mocks.publish.mock.calls.map(([e]) => e.uid);
  expect(sent).not.toContain(corridorUid(2));
  expect(sent).toEqual(expect.arrayContaining([corridorUid(1), "marker-1", corridorUid(3)]));
  expect(result).toMatchObject({ sent: 2, kept: 2 });
});

test("broadcasting only the new corridor holds it back while the plan still holds the end", async () => {
  mocks.publish.mockReset().mockResolvedValue(true);
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1))],
  };
  const result = await publishPlan(whole, new Set([corridorUid(2)]));
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(result).toMatchObject({ sent: 0, kept: 1 });
});

test("an end imported from a file, without its base, still goes first and gates the new one", async () => {
  mocks.publish.mockReset().mockImplementation(async (e) => e.uid !== corridorUid(1));
  const { event } = ended(corridorUid(1));
  const result = await publishPlan({
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, { event }],
  });
  expect(mocks.publish.mock.calls.map(([e]) => e.uid)).toEqual([corridorUid(1)]);
  expect(result).toMatchObject({ sent: 0, kept: 2 });
});

test("sending to people refuses a new corridor chosen without the end the plan holds", () => {
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1))],
  };
  expect(replacementProblem(whole, new Set([corridorUid(2)]))).toMatch(/corridor's end too/);
  expect(replacementProblem(whole, new Set([corridorUid(1), corridorUid(2)]))).toBeUndefined();
  expect(replacementProblem(whole)).toBeUndefined();
});

// Staged while this computer ran an hour fast, then broadcast once the clock was put right.
const endedAhead = (uid: string): PlanEntry => {
  const ahead = Date.now() + 3_600_000;
  return {
    event: {
      ...draft(uid),
      time: ahead,
      start: ahead,
      detail: corridorDetail(nowS(), nowS() + 3599),
    },
    basedOn: Date.now() - 60_000,
  };
};

test("an end stamped ahead of the clock is still an end: neither it nor the replacement goes out", async () => {
  mocks.publish.mockReset().mockResolvedValue(true);
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, endedAhead(corridorUid(1))],
  };
  expect(replacementProblem(whole)).toMatch(/clock ran ahead/);
  expect(replacementProblem(whole, new Set([corridorUid(2)]))).toMatch(/clock ran ahead|end too/);
  const result = await publishPlan(whole, new Set([corridorUid(2)]));
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(result).toMatchObject({ sent: 0, kept: 1 });
  await publishPlan(whole);
  expect(mocks.publish).not.toHaveBeenCalled();
});

test("a broadcast replacement names the corridor it replaced, for that one's feeds", async () => {
  mocks.publish.mockReset().mockResolvedValue(true);
  const result = await publishPlan({
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)), replaces: corridorUid(1) }, ended(corridorUid(1))],
  });
  expect(result.replaces).toEqual({ [corridorUid(2)]: corridorUid(1) });
});

test("a replacement whose old corridor is still open on TAK, with no end in the plan, never goes out", async () => {
  mocks.publish.mockReset().mockResolvedValue(true);
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)), replaces: corridorUid(1) }],
  };
  expect(replacementProblem(whole)).toMatch(/hasn't ended on TAK/);
  await publishPlan(whole);
  expect(mocks.publish).not.toHaveBeenCalled();
});

test("a package for people carries corridor ends before anything else", () => {
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1))],
  };
  expect(endsFirst(whole).entries.map((e) => e.event.uid)).toEqual([
    corridorUid(1),
    corridorUid(2),
  ]);
});

// Last: an account change locks plans for the rest of the page.
test("an account change while TAK confirms an end sends nothing more", async () => {
  const whole = {
    ...createPlan("K"),
    entries: [{ event: draft(corridorUid(2)) }, ended(corridorUid(1))],
  };
  mocks.publish.mockReset().mockImplementation(async () => {
    bindPlanAccount("Someone else");
    return true;
  });
  await publishPlan(whole);
  expect(mocks.publish.mock.calls.map(([e]) => e.uid)).toEqual([corridorUid(1)]);
});
