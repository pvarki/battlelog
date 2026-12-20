import { expect, test } from "vitest";
import { droneDrawerFeeds, droneFeed } from "./drone-feed.ts";

test("the feed named exactly UAV, even when case twins exist", () => {
  expect(droneFeed(["fires", "UAV"])).toBe("UAV");
  expect(droneFeed(["uav", "UAV", "Uav"])).toBe("UAV");
});

test("else the single feed that reads UAV in both case forms", () => {
  expect(droneFeed(["fires", "uav", "recon"])).toBe("uav");
  expect(droneFeed(["Uav"])).toBe("Uav");
});

test("else none: no feed, or two that could be it", () => {
  expect(droneFeed([])).toBeUndefined();
  expect(droneFeed(["fires", "recon"])).toBeUndefined();
  expect(droneFeed(["uav", "Uav"])).toBeUndefined();
});

test("a name that only looks like UAV in one case form is not the feed", () => {
  expect(droneFeed(["UAVs", "uav ", "u-a-v", "ǔav"])).toBeUndefined();
});

test("a name listed twice is still one feed", () => {
  expect(droneFeed(["uav", "uav"])).toBe("uav");
});

test("the Drones drawer reads the drone feed and the last feed used while it is open", () => {
  expect(droneDrawerFeeds(true, ["fires", "uav"], "Recon")).toEqual(["uav", "Recon"]);
  expect(droneDrawerFeeds(true, ["fires", "UAV"], "")).toEqual(["UAV"]);
  expect(droneDrawerFeeds(true, ["fires"], "Recon")).toEqual(["Recon"]);
  expect(droneDrawerFeeds(true, ["fires"], "")).toEqual([]);
});

test("a closed Drones drawer reads no feed of its own", () => {
  expect(droneDrawerFeeds(false, ["UAV"], "Recon")).toEqual([]);
});
