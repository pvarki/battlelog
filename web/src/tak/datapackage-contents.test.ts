// @vitest-environment happy-dom
import { strFromU8, strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { dataPackageContents } from "./datapackage-contents.ts";

const LIMITS = { maxEntryBytes: 1024 * 1024, maxTotalBytes: 4 * 1024 * 1024 };

test("contents resolve against the folder holding MANIFEST/, as ATAK finds them", () => {
  const zip = zipSync({
    "pkg/MANIFEST/manifest.xml": strToU8(
      `<MissionPackageManifest version="2"><Contents>
        <Content ignore="false" zipEntry="a/set.zip"><Parameter name="contentType" value="User Icon Set"/></Content>
        <Content zipEntry="b/x.cot"/>
        <Content ignore="true" zipEntry="c/skip.txt"/>
        <Content zipEntry="gone.txt"/>
      </Contents></MissionPackageManifest>`,
    ),
    "pkg/a/set.zip": strToU8("set"),
    "pkg/b/x.cot": strToU8("cot"),
    "pkg/c/skip.txt": strToU8("skip"),
    "unlisted.txt": strToU8("unlisted"),
  });
  const contents = dataPackageContents(zip, LIMITS);
  expect(contents?.map((c) => [c.path, c.contentType, strFromU8(c.data)])).toEqual([
    ["pkg/a/set.zip", "User Icon Set", "set"],
    ["pkg/b/x.cot", undefined, "cot"],
  ]);
});

test("a zip without a manifest isn't a data package", () => {
  expect(dataPackageContents(zipSync({ "iconset.xml": strToU8("<iconset/>") }), LIMITS)).toBe(
    undefined,
  );
  expect(() => dataPackageContents(strToU8("nope"), LIMITS)).toThrow("Not a zip file");
  expect(() =>
    dataPackageContents(zipSync({ "MANIFEST/manifest.xml": strToU8("<html/>") }), LIMITS),
  ).toThrow("Invalid data package manifest");
});
