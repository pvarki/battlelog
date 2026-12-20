// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { toChange } from "../cot.ts";
import {
  aliasEvent,
  connectionEntryOf,
  mergeAlias,
  parseAliasEvent,
  receiveAlias,
  streamFormat,
  type VideoAlias,
} from "./aliases.ts";

const sender = { uid: "BattleOps-KETTU", callsign: "KETTU-BO" };
const alias: VideoAlias = {
  uid: "v1",
  alias: "Portti itä",
  url: "https://mtx.example:9888/portti/index.m3u8",
  time: 1000,
};

test("an address splits as ATAK's ConnectionEntry does, ports defaulting by protocol", () => {
  expect(connectionEntryOf(`rtsp://cam:${"pw"}@10.0.0.5/stream?tcp`)).toEqual({
    protocol: "rtsp",
    address: `cam:${"pw"}@10.0.0.5`,
    port: 554,
    path: "/stream?tcp",
  });
  expect(connectionEntryOf("https://mtx.example:9889/uas/whep")).toMatchObject({
    protocol: "https",
    port: 9889,
    path: "/uas/whep",
  });
  expect(connectionEntryOf("srt://10.0.0.5")).toMatchObject({ port: 1234, path: "" });
  expect(connectionEntryOf("not a url")).toEqual({
    protocol: "raw",
    address: "not a url",
    port: -1,
    path: "",
  });
});

test("a sent alias is ATAK's b-i-v, addressed, and reads back to the same stream", () => {
  const event = aliasEvent(alias, sender, ["SUSI-1"], 5000);
  expect(event).toMatchObject({ uid: "v1", type: "b-i-v", time: 5000, lat: 0, lon: 0 });
  expect(event.detail).toContain('<dest callsign="SUSI-1"/>');
  expect(event.detail).toContain('protocol="https"');
  expect(parseAliasEvent(event)).toEqual({ ...alias, from: "KETTU-BO", time: 5000 });
  expect(toChange(event)).toBeNull();
});

test("an ATAK alias without a name falls back to its callsign; other types are not aliases", () => {
  const detail =
    '<contact callsign="Gate"/><__video><ConnectionEntry protocol="rtsp" address="10.0.0.5" port="8554" path="cam1" uid="g"/></__video>';
  expect(parseAliasEvent({ ...aliasEvent(alias, sender, []), uid: "g", detail })).toMatchObject({
    alias: "Gate",
    url: "rtsp://10.0.0.5:8554/cam1",
  });
  expect(parseAliasEvent({ ...aliasEvent(alias, sender, []), type: "a-f-G" })).toBeUndefined();
  expect(
    parseAliasEvent({ ...aliasEvent(alias, sender, []), detail: "<__video/>" }),
  ).toBeUndefined();
});

test("the newest copy of an alias wins", () => {
  const renamed = { ...alias, alias: "Gate", time: 2000 };
  expect(mergeAlias([alias], renamed)).toEqual([renamed]);
  expect(mergeAlias([renamed], alias)).toEqual([renamed]);
  expect(mergeAlias([alias], { ...alias, uid: "v2" })).toHaveLength(2);
});

test("formats say what a browser can play", () => {
  expect(streamFormat("https://h:9889/uas/whep")).toEqual({ label: "WebRTC", playable: true });
  expect(streamFormat("https://h/x/index.m3u8")).toEqual({ label: "HLS", playable: true });
  expect(streamFormat("rtsp://h/x")).toEqual({ label: "RTSP", playable: false });
});

test("a received alias can't take over one added here or sent by someone else", () => {
  const received = { ...alias, url: "https://evil.example/x.m3u8", from: "X", time: 9000 };
  expect(receiveAlias([alias], received, 10_000)).toEqual([alias]);
  expect(receiveAlias([alias], { ...received, from: undefined }, 10_000)).toEqual([alias]);
  expect(receiveAlias([{ ...alias, from: "Y" }], received, 10_000)).toEqual([
    { ...alias, from: "Y" },
  ]);
  expect(receiveAlias([{ ...alias, from: "X" }], received, 10_000)).toEqual([received]);
  expect(receiveAlias([], { ...received, time: 99_999 }, 10_000)).toEqual([
    { ...received, time: 10_000 },
  ]);
});
