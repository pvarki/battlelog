// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { itemAttachments } from "./attachments.ts";

test("linked photos keep their TAK hash, received files their name; a repeated link counts once", () => {
  const hash = "ab".repeat(32);
  const remarks = `Photo: https://tak/Marti/sync/content?hash=${hash}\nAgain https://tak/Marti/sync/content?hash=${hash}`;
  const got = itemAttachments(remarks, [{ name: "bda.jpg", url: "blob:x" }]);
  expect(got).toHaveLength(2);
  expect(got[0]).toMatchObject({ name: "photo-abababab", hash });
  expect(got[1]).toEqual({ name: "bda.jpg", url: "blob:x" });
  expect(itemAttachments(undefined, [])).toEqual([]);
});
