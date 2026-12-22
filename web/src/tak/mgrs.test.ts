import { expect, test } from "vitest";
import { parseCoord } from "./coords.ts";
import { displayMgrs, mgrsAt, readMgrs } from "./mgrs.ts";

test("Kohde must be a real MGRS reference at 10 m precision or finer", () => {
  expect(readMgrs("35V LG 85432 72291")?.mgrs).toBe("35VLG 85432 72291");
  expect(readMgrs("35vlg8543272291")?.mgrs).toBe("35VLG 85432 72291");
  // The minimum: 4+4 digits, with or without spaces.
  expect(readMgrs("35VLH44443333")?.mgrs).toBe("35VLH 4444 3333");
  expect(readMgrs("35V LH 4444 3333")?.mgrs).toBe("35VLH 4444 3333");
  const [lng, lat] = parseCoord("35V LG 85432 72291") as [number, number];
  expect(readMgrs("35V LG 85432 72291")?.point).toEqual({ lat, lng });
  expect(lat).toBeCloseTo(60.2, 1); // Helsinki
  // A cell across a zone line (24°E) whose centre lies in the next zone.
  expect(readMgrs("35WLR74774898")?.mgrs).toBe("35WLR 7477 4898");
  // Coarser than 10 m.
  for (const text of ["35V LH 444 333", "35VLH4433", "35V LH 4 3", "35V LH"]) {
    expect(readMgrs(text), text).toBeUndefined();
  }
  // Zones outside 1–60, squares and bands that don't exist where they say.
  for (const text of [
    "0V LG 1234 5678",
    "00V LG 1234 5678",
    "61V LG 1234 5678",
    "35V AA 1234 5678",
    "35V LA 1234 5678",
  ]) {
    expect(readMgrs(text), text).toBeUndefined();
  }
  // Other formats parseCoord accepts are not MGRS.
  for (const text of ["60.17, 24.94", "35V 385700E 6672500N", "N 6675000 E 385000"]) {
    expect(readMgrs(text), text).toBeUndefined();
  }
  // No grid zone, odd digits, letters I/O, nonsense.
  for (const text of ["LG 85432 72291", "35V LG 8543 72291", "35V LO 85432 72291", "kohde", ""]) {
    expect(readMgrs(text), text).toBeUndefined();
  }
});

test("a valid reference is shown as zone, band and square, then easting and northing", () => {
  expect(readMgrs("35VLH44443333")?.mgrs).toBe("35VLH 4444 3333");
  expect(readMgrs("35v lh 4444 3333")?.mgrs).toBe("35VLH 4444 3333");
  expect(readMgrs("35VLH4444433333")?.mgrs).toBe("35VLH 44444 33333");
  expect(readMgrs("05VLH44443333")?.mgrs).toBe("5VLH 4444 3333"); // a leading zero is dropped
  // Stored text that isn't MGRS is shown as it is.
  expect(displayMgrs("35v lh 4444 3333")).toBe("35VLH 4444 3333");
  expect(displayMgrs("Silta")).toBe("Silta");
  expect(displayMgrs("")).toBe("");
});

test("a point is written as its 1 m reference, which reads back to within a metre", () => {
  const text = mgrsAt({ lat: 60.17, lng: 24.94 });
  expect(text).toMatch(/^35VLG \d{5} \d{5}$/);
  const back = readMgrs(text!)!.point;
  expect(back.lat).toBeCloseTo(60.17, 5);
  expect(back.lng).toBeCloseTo(24.94, 5);
  expect(mgrsAt({ lat: 89, lng: 0 })).toBeUndefined(); // UPS, not MGRS
});
