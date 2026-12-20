import { expect, test } from "vitest";
import { applySettings, readSettingsFile, settingsFile } from "./settings-file.ts";

const memoryStorage = (entries: Record<string, string> = {}): Storage => {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
};

test("only BattleLog's settings travel, and come back as they were", () => {
  const from = memoryStorage({
    "battlelog.tak.mgrsGrid": "true",
    "battlelog.tak.keybindings": '{"laser":["p"]}',
    "battlelog.matrix.session": '{"accessToken":"secret"}',
    "battlelog.dashboards": '[{"url":"https://x/?token=cached"}]',
    "battlelog.tak.activePlan": '"p1"',
    "battlelog.tak.units": '{"tak":"https://tak.a.test:8443","units":[]}',
    "someone-else": "x",
  });
  const to = memoryStorage({ "battlelog.tak.mgrsGrid": "false" });
  applySettings(to, readSettingsFile(settingsFile(from)));
  expect(to.getItem("battlelog.tak.mgrsGrid")).toBe("true");
  expect(to.getItem("battlelog.tak.keybindings")).toBe('{"laser":["p"]}');
  expect(to.getItem("someone-else")).toBeNull();
  expect(settingsFile(from)).not.toContain("secret");
  expect(settingsFile(from)).not.toContain("cached");
  expect(to.getItem("battlelog.tak.activePlan")).toBeNull();
  // The unit list a browser kept stays with its own TAK: neither exported nor taken from a file.
  expect(settingsFile(from)).not.toContain("battlelog.tak.units");
  expect(to.getItem("battlelog.tak.units")).toBeNull();
  const planted = JSON.stringify({
    app: "battlelog-settings",
    version: 1,
    settings: { "battlelog.tak.units": "[]", "battlelog.tak.mgrsGrid": "true" },
  });
  expect(readSettingsFile(planted)).toEqual({ "battlelog.tak.mgrsGrid": "true" });
});

test("a file that isn't ours says so, and foreign keys inside one are dropped", () => {
  expect(() => readSettingsFile("nope")).toThrow("isn't JSON");
  expect(() => readSettingsFile('{"settings":{}}')).toThrow("isn't a BattleLog settings file");
  const read = readSettingsFile(
    JSON.stringify({
      app: "battlelog-settings",
      version: 1,
      settings: {
        "battlelog.tak.a": "1",
        other: "2",
        "battlelog.tak.b": 3,
        "battlelog.tak.c": "{broken",
        "battlelog.matrix.session": "{}",
      },
    }),
  );
  expect(read).toEqual({ "battlelog.tak.a": "1" });
});

test("a backup with the one overlay of earlier versions replaces the overlay list", () => {
  const to = memoryStorage({ "battlelog.tak.overlays": "[]" });
  applySettings(to, { "battlelog.tak.overlay": '"orthophoto"' });
  expect(to.getItem("battlelog.tak.overlays")).toBeNull();
  const kept = memoryStorage({ "battlelog.tak.overlays": "[]" });
  applySettings(kept, { "battlelog.tak.overlay": '"osm"', "battlelog.tak.overlays": "[]" });
  expect(kept.getItem("battlelog.tak.overlays")).toBe("[]");
});
