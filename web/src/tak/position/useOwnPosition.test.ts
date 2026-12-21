// @vitest-environment happy-dom
import type { Map as MapLibreMap } from "maplibre-gl";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CotEvent } from "../cot.ts";
import { decodeTakMessages } from "../protocol/takproto.ts";
import { holdPositionSharing, setTakPresence, useTakSession } from "../session.ts";
import { MAX_FIX_AGE_MS } from "./self-sa.ts";
import { useOwnPosition } from "./useOwnPosition.ts";

vi.mock("../identity.ts", () => ({ loadCallsign: async () => null, takSender: () => self }));
vi.mock("../rest.ts", () => ({ takBaseUrl: () => "/tak", fetchArchive: async () => [] }));
vi.mock("maplibre-gl", () => ({
  Marker: class {
    constructor(private options: { element: HTMLElement }) {}
    setLngLat() {
      return this;
    }
    setRotation() {
      return this;
    }
    addTo() {
      document.body.append(this.options.element);
      return this;
    }
    remove() {
      this.options.element.remove();
    }
  },
}));

const self = { uid: "BattleLog-Test", callsign: "Test", team: "Cyan", role: "Team Member" };
const marker = () => document.querySelector<HTMLElement>(".tak-self-marker");

test("a lost GPS fix stays visible locally until recovery or permission revocation", async () => {
  const watch = vi.fn<Geolocation["watchPosition"]>().mockReturnValue(1);
  vi.stubGlobal("navigator", { geolocation: { watchPosition: watch, clearWatch: vi.fn() } });
  const map = {} as MapLibreMap;
  let state: ReturnType<typeof useOwnPosition>;
  const Holder = () => {
    state = useOwnPosition(map, undefined, { watch: true });
    return null;
  };
  const root = createRoot(document.createElement("div"));
  try {
    root.render(createElement(Holder));
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    const [success, fail] = watch.mock.calls[0]!;
    const gps = (longitude: number) =>
      success({
        coords: { longitude, latitude: 61, accuracy: 5 },
        timestamp: Date.now(),
      } as GeolocationPosition);
    const lose = (code: number) =>
      fail?.({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    state!.placeManually([23, 61]);
    await vi.waitFor(() => expect(marker()?.title).toBe("Manual position"));
    state!.placeManually(undefined);
    gps(24);
    await vi.waitFor(() => expect(marker()?.title).toBe(""));
    lose(2);
    await vi.waitFor(() => expect(marker()?.title).toBe("Last known position"));
    expect(state!.fix).toBeUndefined();
    gps(25);
    await vi.waitFor(() => expect(marker()?.title).toBe(""));
    expect(state!.fix?.position).toEqual([25, 61]);
    lose(1);
    await vi.waitFor(() => expect(marker()).toBeNull());
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

describe("position sharing", () => {
  const watch = vi.fn<Geolocation["watchPosition"]>();
  const sent: CotEvent[] = [];
  let state: ReturnType<typeof useOwnPosition>;
  let root: Root;
  class LocalSocket {
    static OPEN = 1;
    static latest: LocalSocket;
    readyState = 0;
    onopen!: () => void;
    onclose!: () => void;
    constructor() {
      LocalSocket.latest = this;
    }
    open() {
      this.readyState = LocalSocket.OPEN;
      this.onopen();
    }
    send(data: Uint8Array) {
      sent.push(...decodeTakMessages(data).events);
    }
    close() {
      this.readyState = 3;
      this.onclose();
    }
  }
  const map = {} as MapLibreMap;
  const Holder = () => {
    useTakSession();
    useEffect(() => {
      setTakPresence(self);
      return holdPositionSharing();
    }, []);
    state = useOwnPosition(map, self);
    return null;
  };
  beforeEach(async () => {
    vi.useFakeTimers({ now: 1_000 });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("WebSocket", LocalSocket);
    vi.stubGlobal("navigator", {
      platform: "test",
      geolocation: { watchPosition: watch, clearWatch: vi.fn() },
    });
    sent.length = 0;
    watch.mockClear();
    root = createRoot(document.createElement("div"));
    await act(() => root.render(createElement(Holder)));
    LocalSocket.latest.open();
  });
  afterEach(async () => {
    await act(() => root.unmount());
    setTakPresence(undefined);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const deliver = (longitude: number, timestamp = Date.now()) =>
    watch.mock.calls.at(-1)![0]({
      coords: { longitude, latitude: 61, accuracy: 5 },
      timestamp,
    } as GeolocationPosition);
  const gps = (longitude: number, timestamp?: number) => act(() => deliver(longitude, timestamp));
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const reconnect = async () => {
    LocalSocket.latest.close();
    await tick(5_000);
    LocalSocket.latest.open();
  };
  const presence = { uid: self.uid, lat: 0, lon: 0 };

  test("silent GPS expires at acquisition plus two minutes and recovers on a new fix", async () => {
    await gps(24);
    await tick(MAX_FIX_AGE_MS - 1);
    expect(state.gpsFix?.position).toEqual([24, 61]);
    await tick(1);
    expect(sent.at(-1)).toMatchObject(presence);
    expect(state.fix).toBeUndefined();
    expect(marker()?.title).toBe("Last known position");
    await tick(180_000);
    expect(sent.at(-1)).toMatchObject({ ...presence, time: 301_000 });
    const positions = sent.filter((event) => event.lon !== 0);
    expect(positions).toHaveLength(4);
    for (const event of positions) {
      expect(event).toMatchObject({ lon: 24, time: 1_000, start: 1_000, stale: 121_000 });
    }
    await gps(25);
    expect(sent.at(-1)).toMatchObject({ lon: 25, time: 301_000, stale: 421_000 });
    expect(marker()?.title).toBe("");
  });

  test("reconnect repeats the original fix only until its deadline, even with timers suspended", async () => {
    await tick(10_000);
    await gps(24, 1_000);
    await reconnect();
    expect(sent.at(-1)).toMatchObject({ lon: 24, time: 1_000, stale: 121_000 });
    vi.setSystemTime(116_000);
    await reconnect();
    expect(sent.at(-1)).toMatchObject({ ...presence, time: 121_000 });
  });

  test("a GPS error withdraws the cached position before reconnect and retry", async () => {
    await gps(24);
    await act(() =>
      watch.mock.calls[0]![1]?.({ code: 2, PERMISSION_DENIED: 1 } as GeolocationPositionError),
    );
    expect(marker()?.title).toBe("Last known position");
    expect(sent.at(-1)).toMatchObject(presence);
    await reconnect();
    expect(sent.at(-1)).toMatchObject(presence);
    await act(() => state.retryGps());
    vi.setSystemTime(301_000);
    await gps(24, 1_000);
    expect(state.fix).toBeUndefined();
    expect(sent.at(-1)).toMatchObject(presence);
    await gps(25);
    expect(sent.at(-1)).toMatchObject({ lon: 25, time: 301_000 });
  });

  test("a suspended tab resumes without sending an expired fix", async () => {
    await gps(24);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await tick(60_000);
    expect(sent.at(-1)).toMatchObject({ lon: 24, time: 1_000, stale: 121_000 });
    vi.setSystemTime(301_000);
    await tick(60_000);
    expect(sent.at(-1)).toMatchObject(presence);
    hidden.mockReturnValue(false);
    await act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(state.gpsFix).toBeUndefined();
    sent.length = 0;
    await tick(60_000);
    expect(sent.at(-1)).toMatchObject(presence);
    expect(sent.some((event) => event.lon !== 0)).toBe(false);
  });

  test("a fix can expire while a forced heartbeat waits for the battery", async () => {
    await gps(24);
    let finish!: (battery: { level: number }) => void;
    const battery = new Promise<{ level: number }>((resolve) => {
      finish = resolve;
    });
    Object.assign(navigator, { getBattery: () => battery });
    await tick(30_000);
    vi.setSystemTime(121_000);
    sent.length = 0;
    await act(() => finish({ level: 0.5 }));
    expect(sent).toMatchObject([presence]);
  });

  test("resuming with a new fix does not clear it along with the old one", async () => {
    await gps(24);
    vi.setSystemTime(301_000);
    await act(() => {
      deliver(25);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(state.gpsFix?.position).toEqual([25, 61]);
    expect(sent.at(-1)).toMatchObject({ lon: 25, time: 301_000 });
  });

  test("manual placement survives GPS expiry and reconnect until cleared", async () => {
    await act(() => state.placeManually([23, 61]));
    await tick(1_000);
    await gps(24);
    expect(sent.at(-1)).toMatchObject({ lon: 24, how: "m-g" });
    await tick(MAX_FIX_AGE_MS);
    expect(sent.at(-1)).toMatchObject({ lon: 23, how: "h-e", time: 122_000 });
    await tick(180_000);
    expect(sent.at(-1)).toMatchObject({ lon: 23, how: "h-e", time: 302_000 });
    vi.setSystemTime(600_000);
    await reconnect();
    expect(sent.at(-1)).toMatchObject({ lon: 23, how: "h-e", time: 605_000 });
    await act(() => state.placeManually(undefined));
    expect(sent.at(-1)).toMatchObject(presence);
    await reconnect();
    expect(sent.at(-1)).toMatchObject(presence);
  });
});
