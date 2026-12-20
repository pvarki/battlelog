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

test("only BattleOps's settings travel, and come back as they were", () => {
  const from = memoryStorage({
    "battleops.tak.mgrsGrid": "true",
    "battleops.tak.keybindings": '{"laser":["p"]}',
    "battleops.matrix.session": '{"accessToken":"secret"}',
    "battleops.dashboards": '[{"url":"https://x/?token=cached"}]',
    "battleops.tak.activePlan": '"p1"',
    "battleops.tak.units": '{"tak":"https://tak.a.test:8443","units":[]}',
    "someone-else": "x",
  });
  const to = memoryStorage({ "battleops.tak.mgrsGrid": "false" });
  applySettings(to, readSettingsFile(settingsFile(from)));
  expect(to.getItem("battleops.tak.mgrsGrid")).toBe("true");
  expect(to.getItem("battleops.tak.keybindings")).toBe('{"laser":["p"]}');
  expect(to.getItem("someone-else")).toBeNull();
  expect(settingsFile(from)).not.toContain("secret");
  expect(settingsFile(from)).not.toContain("cached");
  expect(to.getItem("battleops.tak.activePlan")).toBeNull();
  // The unit list a browser kept stays with its own TAK: neither exported nor taken from a file.
  expect(settingsFile(from)).not.toContain("battleops.tak.units");
  expect(to.getItem("battleops.tak.units")).toBeNull();
  const planted = JSON.stringify({
    app: "battleops-settings",
    version: 1,
    settings: { "battleops.tak.units": "[]", "battleops.tak.mgrsGrid": "true" },
  });
  expect(readSettingsFile(planted)).toEqual({ "battleops.tak.mgrsGrid": "true" });
});

test("imports old settings under the new keys and still excludes credentials and local data", () => {
  const old = JSON.stringify({
    app: "battlelog-settings",
    version: 1,
    settings: {
      "battlelog.tak.mgrsGrid": "true",
      "battlelog.tak.units": "[]",
      "battlelog.matrix.session": "{}",
    },
  });
  expect(readSettingsFile(old)).toEqual({ "battleops.tak.mgrsGrid": "true" });
});

test("a file that isn't ours says so, and foreign keys inside one are dropped", () => {
  expect(() => readSettingsFile("nope")).toThrow("isn't JSON");
  expect(() => readSettingsFile('{"settings":{}}')).toThrow("isn't a BattleOps settings file");
  const read = readSettingsFile(
    JSON.stringify({
      app: "battleops-settings",
      version: 1,
      settings: {
        "battleops.tak.a": "1",
        other: "2",
        "battleops.tak.b": 3,
        "battleops.tak.c": "{broken",
        "battleops.matrix.session": "{}",
      },
    }),
  );
  expect(read).toEqual({ "battleops.tak.a": "1" });
});

test("a backup with the one overlay of earlier versions replaces the overlay list", () => {
  const to = memoryStorage({ "battleops.tak.overlays": "[]" });
  applySettings(to, { "battleops.tak.overlay": '"orthophoto"' });
  expect(to.getItem("battleops.tak.overlays")).toBeNull();
  const kept = memoryStorage({ "battleops.tak.overlays": "[]" });
  applySettings(kept, { "battleops.tak.overlay": '"osm"', "battleops.tak.overlays": "[]" });
  expect(kept.getItem("battleops.tak.overlays")).toBe("[]");
});
