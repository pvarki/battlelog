import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import type { Notice } from "./notices.ts";
import {
  concludedRemarks,
  CONCLUSION_PREFIX,
  isProcessable,
  nextToProcess,
  observerText,
  primaryLabel,
  processedName,
  reconPreset,
} from "./process.ts";

const notice = (id: string, over: Partial<Notice> = {}): Notice => ({
  id,
  source: "received",
  uid: id,
  name: id,
  time: 0,
  ...over,
});

test("the name is marked processed once", () => {
  expect(processedName("BTR-80")).toBe("_BTR-80");
  expect(processedName("_BTR-80")).toBe("_BTR-80");
});

test("the conclusion goes under the observer's text, and only when written", () => {
  expect(concludedRemarks("Two out", `${CONCLUSION_PREFIX}BTR-80`)).toBe(
    "Two out\n\nHQ CONCLUSION: BTR-80",
  );
  expect(concludedRemarks("Two out", CONCLUSION_PREFIX)).toBe("Two out");
  expect(concludedRemarks(undefined, "HQ CONCLUSION: x")).toBe("HQ CONCLUSION: x");
  expect(concludedRemarks(undefined, "  ")).toBe("");
});

test("only someone's marker from the map or a feed is processed", () => {
  const marker = { uid: "a" } as TakItem;
  expect(isProcessable(notice("a"), marker)).toBe(true);
  expect(isProcessable(notice("a", { source: "feed" }), marker)).toBe(true);
  expect(isProcessable(notice("a"), undefined)).toBe(false);
  expect(isProcessable(notice("a"), { ...marker, team: "Cyan" })).toBe(false);
  expect(isProcessable(notice("a", { source: "geofence" }), marker)).toBe(false);
});

test("next skips what can't be processed and wraps, never returning the current one", () => {
  const queue = [notice("a"), notice("p", { source: "package" }), notice("b"), notice("c")];
  const ok = (n: Notice) => n.source !== "package";
  expect(nextToProcess(queue, "a", ok)?.id).toBe("b");
  expect(nextToProcess(queue, "c", ok)?.id).toBe("a");
  expect(nextToProcess(queue, undefined, ok)?.id).toBe("a");
  expect(nextToProcess([notice("a")], "a", ok)).toBeUndefined();
});

test("RECON is preset only where items can be added", () => {
  expect(
    reconPreset([
      { name: "RECON 19.12.", state: "writable" },
      { name: "recon-old", state: "read-only" },
      { name: "KOMENTO", state: "writable" },
    ]),
  ).toEqual(["RECON 19.12."]);
});

test("the main button says what it does", () => {
  expect(primaryLabel(["feed:RECON"], true)).toBe("Add to RECON, next");
  expect(primaryLabel(["role:HQ"], false)).toBe("Send to HQ");
  expect(primaryLabel(["feed:RECON", "KETTU-1"], true)).toBe("Forward to 2, next");
  expect(primaryLabel([], false)).toBe("Save");
});

test("the observer's text leaves out the photo links", () => {
  expect(
    observerText(`Two out. https://tak:8443/Marti/sync/content?hash=${"c".repeat(64)}\nMoving`),
  ).toBe("Two out.\nMoving");
  expect(observerText(undefined)).toBe("");
});
