import { expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import { matchesEventFilter, queryFor } from "../../event-binding/filter.ts";
import descriptor, { galleryDocument, galleryFilter } from "./widget.ts";

test("old galleries keep their grid, and the same name and tag filters apply to live and initial photos", () => {
  expect(descriptor.configSchema.parse({ source: "events", types: "image" }).layout).toBe("grid");
  const config = descriptor.configSchema.parse({
    source: "events",
    layout: "carousel",
    types: "image",
    search: " Ferry ",
    tags: "travel",
  });
  const filter = galleryFilter(config)!;
  expect(queryFor(filter)).toEqual({ types: "image", search: "Ferry", tags: "travel" });
  const row = { type: "image", header: "New ferry", tags: ["travel"] } as EventResponse;
  expect(matchesEventFilter(row, filter)).toBe(true);
  expect(matchesEventFilter({ ...row, header: "Train" }, filter)).toBe(false);
  expect(matchesEventFilter({ ...row, tags: ["unrelated"] }, filter)).toBe(false);
});
test("gallery keeps valid image references and their captions in order", () => {
  const imageId = "12345678-1234-4123-a123-123456789abc";
  expect(descriptor.configSchema.parse({ showOnMobile: true }).source).toBe("curated");
  expect(
    galleryDocument
      .parse({
        images: [
          { kind: "battlelog-image", imageId, caption: "First" },
          null,
          { kind: "battlelog-image", imageId, caption: "Second" },
        ],
      })
      .images.map((i) => i.caption),
  ).toEqual(["First", "Second"]);
});
