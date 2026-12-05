// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import type { TakItem } from "../core/cot.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import type { Mission } from "./missions.ts";

const itemsOf = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, i) => ({ uid: `${prefix}${i}` }) as TakItem);
const missionOf = (name: string, items: TakItem[]) =>
  ({ name, version: "1", itemUids: items.map((i) => i.uid) }) as unknown as Mission;

const full = itemsOf(20_000, "full-");
const saved = itemsOf(20_001, "saved-");
const small = itemsOf(2, "small-");
const edited = [{ uid: "edited-0", time: 1 } as TakItem];
let notices: { mission: string; type: string; uid?: string }[] = [];

vi.mock("./missions.ts", async (original) => ({
  ...(await original<typeof import("./missions.ts")>()),
  fetchMissions: async () => [
    missionOf("full", full),
    missionOf("saved", saved),
    missionOf("small", small),
    missionOf("edited", edited),
  ],
  // TAK's own say: "full" gained an item, "small" is unchanged whatever a notice claims.
  fetchMission: async (name: string) =>
    name === "full"
      ? { ...missionOf("full", [...full, { uid: "one-more" } as TakItem]), version: "2" }
      : name === "edited"
        ? { ...missionOf("edited", edited), version: "2" }
        : missionOf(name, small),
  fetchInvitedMissions: async () => [],
  fetchMissionItems: async (name: string) =>
    name === "small" ? small : name === "edited" ? edited : full,
  fetchMissionItem: async (uid: string) => ({ uid, time: 2 }) as TakItem,
}));
vi.mock("../core/picture-cache.ts", () => ({
  loadSavedMission: async (name: string) =>
    name === "saved" ? { version: "1", items: saved } : undefined,
  saveMission: async () => undefined,
}));
vi.mock("../core/session.ts", () => ({ addTakReceiver: () => undefined }));
vi.mock("./changes.ts", () => ({
  MISSION_CHANGE_TYPE: "t-x-m-c",
  parseMissionChanges: () => notices,
}));

const { getMissions, holdMissions, receiveMissionChange } = await import("./store.ts");

const contentsOf = (name: string) => getMissions().contents.get(name);

test("a mission over 20,000 items fails however its items arrive", async () => {
  holdMissions().want(["full", "saved", "small", "edited"]);
  await vi.waitFor(() => expect(contentsOf("full")?.kind).toBe("loaded"));
  await vi.waitFor(() => expect(contentsOf("saved")?.kind).toBe("failed"));

  notices = [{ mission: "full", type: "ADD_CONTENT", uid: "one-more" }];
  receiveMissionChange({ type: "t-x-m-c" } as CotEvent);
  await vi.waitFor(() => expect(contentsOf("full")?.kind).toBe("failed"), {
    timeout: 3_000,
  });
});

test("a notice only says where to look: TAK's mission decides what changed", async () => {
  await vi.waitFor(() => expect(contentsOf("small")?.kind).toBe("loaded"));
  notices = [{ mission: "small", type: "REMOVE_CONTENT", uid: "small-0" }];
  receiveMissionChange({ type: "t-x-m-c" } as CotEvent);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const contents = contentsOf("small");
  expect(contents?.kind === "loaded" && contents.items.map((i) => i.uid)).toEqual([
    "small-0",
    "small-1",
  ]);
});

test("a notice about an item already loaded fetches it again once TAK's mission changed", async () => {
  await vi.waitFor(() => expect(contentsOf("edited")?.kind).toBe("loaded"));
  notices = [{ mission: "edited", type: "ADD_CONTENT", uid: "edited-0" }];
  receiveMissionChange({ type: "t-x-m-c" } as CotEvent);
  await vi.waitFor(
    () => {
      const contents = contentsOf("edited");
      expect(contents?.kind === "loaded" && contents.items[0]?.time).toBe(2);
    },
    { timeout: 3_000 },
  );
});
