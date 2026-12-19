import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import { snapshotName } from "./FloatingPlayer.tsx";
import { isStreamAddress, nameFromUrl, videoEntries } from "./VideoList.tsx";

test("saved aliases list first by name, then streams on map items", () => {
  const item = {
    uid: "uas1",
    type: "a-f-A",
    callsign: "UAS-1",
    video: { url: "https://h/uas/whep" },
  } as TakItem;
  const plain = { uid: "p", type: "a-f-G", callsign: "P" } as TakItem;
  const entries = videoEntries(
    [
      { uid: "b", alias: "Masto", url: "rtsp://h/m", time: 1 },
      { uid: "a", alias: "Gate", url: "https://h/g.m3u8", time: 1 },
    ],
    [item, plain],
  );
  expect(entries.map((e) => [e.key, e.name])).toEqual([
    ["a", "Gate"],
    ["b", "Masto"],
    ["item:uas1", "UAS-1"],
  ]);
});

test("a pasted address names itself by its last path part", () => {
  expect(nameFromUrl("https://mtx:9889/uas/kilo15/whep")).toBe("kilo15");
  expect(nameFromUrl("https://mtx:9888/portti/index.m3u8?x=1")).toBe("portti");
  expect(isStreamAddress("rtsp://10.0.0.5/cam")).toBe(true);
  expect(isStreamAddress("10.0.0.5/cam")).toBe(false);
});

test("snapshot files are named by stream and time", () => {
  expect(snapshotName("UAS-1 kamera", new Date("2026-12-19T14:20:05Z"))).toBe(
    "UAS-1_kamera-20261219142005.png",
  );
});
