import { describe, expect, it } from "vitest";
import { hashtagsOf, remarksParts } from "./hashtags.ts";

describe("hashtagsOf", () => {
  it("reads tags as ATAK does: # to the next space, punctuation and newlines kept", () => {
    expect(hashtagsOf("Seen near #Bridge, moving #north\n#fast")).toEqual([
      "#Bridge,",
      "#north\n#fast",
    ]);
  });

  it("finds a tag inside a word and in a URL fragment", () => {
    expect(hashtagsOf("a#b https://x/y#frag ##c")).toEqual(["#b", "#frag", "##c"]);
  });

  it("keeps the first spelling of tags that differ only in case", () => {
    expect(hashtagsOf("#Alpha #alpha #ALPHA #beta")).toEqual(["#Alpha", "#beta"]);
  });

  it("ignores a lone #", () => {
    expect(hashtagsOf("# x #")).toEqual([]);
    expect(hashtagsOf(undefined)).toEqual([]);
  });
});

describe("remarksParts", () => {
  it("joins back to the remarks", () => {
    const remarks = "go  #north now a#b #";
    const parts = remarksParts(remarks);
    expect(parts.map((p) => p.text).join("")).toBe(remarks);
    expect(parts.filter((p) => p.tag).map((p) => p.text)).toEqual(["#north", "#b"]);
  });
});
