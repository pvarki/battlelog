import { expect, test } from "vitest";
import descriptor, { containsPassword, resolveType, streamUrl } from "./widget.ts";

test("defaultConfig validates against configSchema", () => {
  expect(descriptor.configSchema.safeParse(descriptor.defaultConfig).success).toBe(true);
});

test("the setup reminder accepts a selected MediaMTX camera or an external URL", () => {
  const { needsSetup } = descriptor;
  if (!needsSetup) throw new Error("Stream must check for a source");
  expect(needsSetup({ sourceType: "mediamtx", streamId: "" })).toBe(true);
  expect(needsSetup({ sourceType: "mediamtx", streamId: "live/camera" })).toBe(false);
  expect(needsSetup({ sourceType: "auto", url: "   " })).toBe(true);
  expect(needsSetup({ sourceType: "hls", url: "https://example.org/live.m3u8" })).toBe(false);
});

test("a full streams config validates; bad sourceType is rejected", () => {
  expect(
    descriptor.configSchema.safeParse({
      title: "Cam 1",
      url: "http://mtx:8889/cam1/whep",
      sourceType: "whep",
    }).success,
  ).toBe(true);
  expect(descriptor.configSchema.safeParse({ url: "x", sourceType: "rtsp" }).success).toBe(false);
});

test("resolveType honours an explicit override", () => {
  expect(resolveType({ url: "http://x/feed", sourceType: "auto" })).toBe("video");
  expect(resolveType({ url: "http://x/feed", sourceType: "hls" })).toBe("hls");
});

test("MediaMTX saves a stream ID and resolves it on the current origin", () => {
  const config = { sourceType: "mediamtx", streamId: "live/icu/CAM1/pixel-usb" } as const;
  expect(descriptor.configSchema.parse(config)).toEqual(config);
  expect(streamUrl(config)).toBe("/api/v1/playback/hls/live/icu/CAM1/pixel-usb/index.m3u8");
  expect(streamUrl({ ...config, protocol: "whep" })).toBe(
    "/api/v1/playback/whep/live/icu/CAM1/pixel-usb/whep",
  );
  expect(streamUrl({ ...config, streamId: "" })).toBe("");
  for (const extra of [
    { url: "https://example.org" },
    { password: crypto.randomUUID() },
    { session: "example" },
  ]) {
    expect(descriptor.configSchema.safeParse({ ...config, ...extra }).success).toBe(false);
  }
});

test("rejects URL syntax, dot segments and empty components in camera IDs", () => {
  for (const streamId of [
    "../camera",
    "live/./x",
    "live//x",
    "/live",
    "live/%2e%2e/x",
    "a?pass=x",
    "a#frag",
    "a@b",
    "x\\y",
    "x\ny",
  ]) {
    expect(descriptor.configSchema.safeParse({ sourceType: "mediamtx", streamId }).success).toBe(
      false,
    );
  }
});

test("legacy URL-only dashboards remain external", () => {
  const url = "https://example.org/stream/index.m3u8";
  const config = descriptor.configSchema.parse({ url, showOnMobile: false });
  expect(streamUrl(config)).toBe(url);
  expect(resolveType(config)).toBe("hls");
  expect(config.showOnMobile).toBe(false);
});

test("the external URL input rejects explicit passwords before autosave", () => {
  const secret = crypto.randomUUID();
  expect(containsPassword(`https://user:${secret}@cam.example.org/live/index.m3u8`)).toBe(true);
  expect(containsPassword(`rtmps://cam.example.org/live?user=u&pass=${secret}`)).toBe(true);
  expect(containsPassword(`https://cam.example.org/video?Password=${secret}`)).toBe(true);
  expect(containsPassword("https://cam.example.org/video?camera=2")).toBe(false);
  expect(containsPassword("https://cam.example.org:9889/camera/whep")).toBe(false);
});
