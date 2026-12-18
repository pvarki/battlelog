import { expect, test } from "vitest";
import descriptor, { galleryDocument } from "./widget.ts";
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
