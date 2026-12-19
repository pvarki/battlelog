import { expect, test } from "vitest";
import {
  type Mark,
  markerLook,
  markLabel,
  marksOf,
  MAX_RECENT,
  SEED_FAVOURITES,
  shortSymbolName,
  toggledFavourite,
  withRecent,
} from "./mark-palette.ts";

const infantry: Mark = { kind: "symbol", sidc: "10061000001211000000" };

test("favourites are seeded with the 20 quick symbols, fixed hostile ones kept hostile", () => {
  expect(SEED_FAVOURITES).toHaveLength(20);
  expect(SEED_FAVOURITES[0]).toEqual({
    kind: "symbol",
    sidc: "10031000001211000000",
    label: "Infantry",
  });
  const hostileInfantry = SEED_FAVOURITES.find((m) => markLabel(m) === "Hostile infantry");
  expect(hostileInfantry && markerLook(hostileInfantry).symbol?.type).toBe("a-h-G-U-C-I");
});

test("long 2525 names fit a tile", () => {
  expect(
    shortSymbolName(
      "Armor/Armored/Mechanized/Self-Propelled/Tracked – Reconnaissance/Cavalry/Scout",
    ),
  ).toBe("Armor – Reconnaissance");
  expect(shortSymbolName("Unmanned Aircraft (UA)/Unmanned Aerial Vehicle (UAV)")).toBe(
    "Unmanned Aircraft",
  );
  expect(shortSymbolName("Infantry")).toBe("Infantry");
});

test("labels say what is placed", () => {
  expect(markLabel(infantry)).toBe("Hostile infantry");
  expect(markLabel({ kind: "spot", color: "#ff0000" })).toBe("Red spot");
  expect(markLabel({ kind: "icon", path: "set-uid/Vehicles/truck.png" })).toBe("truck");
});

test("a mark becomes the look of a new marker as ATAK writes it", () => {
  expect(markerLook(infantry)).toEqual({
    kind: "symbol",
    color: "",
    symbol: { sidc: infantry.sidc, type: "a-h-G-U-C-I" },
  });
  expect(markerLook({ kind: "spot", color: "#00ff00" })).toEqual({
    kind: "spot",
    color: "#00ff00",
  });
  expect(markerLook({ kind: "icon", path: "a/b/c.png", type: "a-n-G" })).toEqual({
    kind: "icon",
    color: "",
    icon: { path: "a/b/c.png", type: "a-n-G" },
  });
});

test("recent puts the latest first, once, and keeps a few", () => {
  const spot: Mark = { kind: "spot", color: "#ffffff" };
  expect(withRecent([spot, infantry], infantry)).toEqual([infantry, spot]);
  const many = Array.from({ length: 20 }, (_, i): Mark => ({ kind: "icon", path: `s/g/${i}` }));
  expect(many.reduce(withRecent, [] as Mark[])).toHaveLength(MAX_RECENT);
});

test("starring toggles by look, not by label", () => {
  const favourites = toggledFavourite([], infantry);
  expect(favourites).toEqual([infantry]);
  expect(toggledFavourite(favourites, { ...infantry, label: "Enemy" })).toEqual([]);
});

test("stored marks that don't fit are dropped", () => {
  expect(
    marksOf([
      infantry,
      { kind: "spot", color: "red" },
      { kind: "symbol", sidc: "10069999999999999999" },
      { kind: "icon" },
      null,
      { kind: "icon", path: "s/g/f.png" },
    ]),
  ).toEqual([infantry, { kind: "icon", path: "s/g/f.png" }]);
});
