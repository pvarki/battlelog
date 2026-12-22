// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { TakItem } from "../cot.ts";
import type { Mission } from "./missions.ts";

const held = [
  { uid: "a", time: 1 },
  { uid: "b", time: 1 },
] as unknown as TakItem[];
const fetchMissionItem = vi.fn(async (uid: string) => ({ uid, time: 2 }) as unknown as TakItem);

vi.mock("./missions.ts", async (original) => ({
  ...(await original<typeof import("./missions.ts")>()),
  fetchMissions: async () => [
    { name: "UAV", version: "1", itemUids: ["a", "b"] } as unknown as Mission,
  ],
  fetchInvitedMissions: async () => [],
  fetchMissionItems: async () => held,
  fetchMissionItem: (uid: string) => fetchMissionItem(uid),
}));
vi.mock("../picture-cache.ts", () => ({
  loadSavedMission: async () => undefined,
  saveMission: async () => undefined,
}));
vi.mock("../session.ts", () => ({ addTakReceiver: () => undefined }));
const notices = vi.hoisted(() => ({
  list: [] as { mission: string; type: string; uid: string }[],
}));
vi.mock("./changes.ts", () => ({
  MISSION_CHANGE_TYPE: "t-x-m-c",
  parseMissionChanges: () => notices.list,
}));

const { receiveMissionChange, refreshFeedItem, useMissions, useMissionsSync } =
  await import("./store.ts");

let state: ReturnType<typeof useMissions> | undefined;
const Holder = () => {
  useMissionsSync(["UAV"]);
  state = useMissions();
  return null;
};
const items = () => {
  const found = state?.contents.get("UAV");
  return found?.kind === "loaded" ? found.items : undefined;
};

test("an item rewritten under a uid its feed already holds is read again from TAK", async () => {
  createRoot(document.createElement("div")).render(createElement(Holder));
  await vi.waitFor(() => expect(items()).toHaveLength(2));
  expect(fetchMissionItem).not.toHaveBeenCalled();

  await refreshFeedItem("UAV", "a");
  expect(fetchMissionItem).toHaveBeenCalledWith("a");
  expect(items()).toEqual([
    { uid: "b", time: 1 },
    { uid: "a", time: 2 },
  ]);

  // A feed not loaded here is not fetched for.
  await refreshFeedItem("FIRES", "x");
  expect(fetchMissionItem).toHaveBeenCalledTimes(1);
});

test("a removal that arrives while the item is read again wins", async () => {
  await vi.waitFor(() => expect(items()).toBeDefined());
  let land: (item: TakItem) => void = () => undefined;
  fetchMissionItem.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
  const refreshing = refreshFeedItem("UAV", "b");
  notices.list = [{ mission: "UAV", type: "REMOVE_CONTENT", uid: "b" }];
  receiveMissionChange({ type: "t-x-m-c" } as never);
  land({ uid: "b", time: 3 } as unknown as TakItem);
  await refreshing;
  expect(items()?.map((i) => i.uid)).toEqual(["a"]);
});
