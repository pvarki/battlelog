import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import { iconFor, imageArgs, imageId, labelImage } from "./symbols.ts";

test("an image id gives back exactly what it was made from, whatever the text", () => {
  const text = 'Alpha | "2" \\ ]';
  expect(imageArgs(imageId("label", "marker", text))).toEqual(["label", "marker", text]);
  expect(imageArgs("tak-tactical-image-0")).toBeUndefined();
});

test("a label's id changes with its text and style, so a new look is a new image", () => {
  const ids = new Set([
    labelImage("A").id,
    labelImage("B").id,
    labelImage("A", "emphasis").id,
    labelImage("A", "graphic").id,
  ]);
  expect(ids.size).toBe(4);
  expect(labelImage("A").id).toBe(labelImage("A", "marker").id);
});

test("an emergency draws the alert icon; a geofence breach doesn't", () => {
  const alert = (type: string) =>
    ({ uid: "a", type, emergency: { kind: "911 Alert", from: "A" } }) as TakItem;
  expect(imageArgs(iconFor(alert("b-a-o-tbl"), false).id)?.[0]).toBe("emergency");
  expect(imageArgs(iconFor(alert("b-a-g"), false).id)?.[0]).not.toBe("emergency");
});
